/**
 * Two-Lane Zero-Stall WebRTC Binary File Transfer Engine.
 *
 * Architecture:
 *   - `control` DataChannel (ordered: true): JSON metadata, chat, pause/resume/cancel, done.
 *   - `file` DataChannel (ordered: false, reliable): Raw 64 KB binary frames only.
 *     Relies on WebRTC's native DTLS transport encryption with zero JS re-encryption overhead.
 *
 * Binary Frame Format (16-byte DataView header + <= 65,520 byte payload):
 *   Bytes  0..3  -> transferId    (uint32 big-endian)
 *   Bytes  4..11 -> byteOffset    (BigUint64 big-endian)
 *   Bytes 12..15 -> payloadLength (uint32 big-endian)
 *   Bytes 16+    -> raw slice bytes
 *
 * Sender Backpressure (Deadlock-Proof):
 *   - HIGH_WATER_MARK = 512 KB, bufferedAmountLowThreshold = 128 KB.
 *   - Re-checks bufferedAmount before awaiting and races bufferedamountlow against a 30ms
 *     safety timeout so a missed browser event can never hang the send loop.
 *   - Never auto-pauses on backpressure, buffer depth, or tab visibility.
 *
 * Receiver Storage:
 *   - <= 50 MB (or Zero-Trace): Pre-allocated Uint8Array(fileSize), direct offset writes,
 *     single Blob constructed at 100%.
 *   - > 50 MB: Zero-copy ArrayBuffer transfer to Dedicated OPFS Worker (`opfsReceiver.worker.ts`)
 *     using synchronous `FileSystemSyncAccessHandle.write(payload, { at: byteOffset })`.
 */

import { computeSHA256 } from '../crypto';
import { Sha256Stream, computeBlobSHA256Streaming } from '../sha256Stream';
import {
  HASH_ALGO_TREE_1M,
  TREE_BLOCK_SIZE,
  computeTreeRootFromBlob,
  computeTreeRootFromBytes,
  computeTreeRootFromDigests,
  digestBlockSha256,
  isWebCryptoDigestAvailable,
  type HashAlgo,
} from '../hashTree';
import { sanitizeFileName, type IntegrityMode } from '../safety';
import { wakeLock } from '../wakeLock';
import {
  FAST_CHUNK_SIZE,
  BINARY_HEADER_SIZE,
  createChunkFrame,
  parseChunkFrame,
  computeNumericFileIdHash,
  RollingSpeedEstimator,
} from './fastChunker';
import { TransferController } from './transferController';
import { inferMimeType } from './virtualDrive';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Length of the binary header prepended to each chunk (16 bytes). */
export const HEADER_SIZE = BINARY_HEADER_SIZE;

/** Default chunk payload size (65,520 bytes so header + payload = 65,536 bytes). */
export const CHUNK_SIZE = FAST_CHUNK_SIZE;

/** Backpressure watermarks: tuned to avoid bufferbloat/packet-loss collapse on phone hotspots while staying fast on Wi-Fi. */
export const HIGH_WATER_MARK = 512 * 1024; // 512 KB (default / public WS relay-safe)
export const BUFFERED_AMOUNT_LOW = 128 * 1024; // 128 KB (default / public WS relay-safe)
export const TURN_HIGH_WATER_MARK = 1536 * 1024; // 1.5 MB for custom TURN relays
export const TURN_BUFFERED_AMOUNT_LOW = 384 * 1024; // 384 KB low threshold for custom TURN
export const TURN_MAX_HIGH_WATER_MARK = 4 * 1024 * 1024; // 4 MB RTT-scaled cap for custom TURN
export const DIRECT_HIGH_WATER_MARK = 2 * 1024 * 1024; // 2 MB hotspot-safe direct WebRTC baseline
export const DIRECT_BUFFERED_AMOUNT_LOW = 512 * 1024; // 512 KB low threshold for direct links
export const DIRECT_MAX_HIGH_WATER_MARK = 4 * 1024 * 1024; // 4 MB RTT-scaled cap (avoids mobile UDP drops)
export const BUFFERED_AMOUNT_HIGH = HIGH_WATER_MARK;
export const BUFFERED_AMOUNT_THRESHOLD = HIGH_WATER_MARK;

/** Read 16 frames (~1 MB) per file.slice().arrayBuffer() IPC call (exact match to TREE_BLOCK_SIZE). */
const SUPER_CHUNK_SIZE = TREE_BLOCK_SIZE; // 1,048,320 bytes
const MAX_INFLIGHT_BLOCK_HASHES = 4;

/** Files <= 256 KB compute upfront SHA-256; larger files stream-hash on the fly for instant start. */
const UPFRONT_HASH_THRESHOLD = 256 * 1024;

/** Safety race timeout so a missed bufferedamountlow event never deadlocks or spins CPU on mobile. */
const BACKPRESSURE_SAFETY_MS = 20;

/** Maximum allowed chunk payload (1 MB) and bitset chunk count (~130 GB at 64 KB chunks). */
const MAX_CHUNK_SIZE = 1_048_576;
const MAX_TOTAL_CHUNKS = 2_000_000;
const MAX_CONCURRENT_RECEIVE_SESSIONS = 16;
const MAX_PRE_INIT_FRAMES = 2048;
const MAX_PRE_INIT_BYTES = 64 * 1024 * 1024;
const MAX_MEMORY_FALLBACK_BYTES = 512 * 1024 * 1024;
const MAX_MOBILE_MEMORY_FALLBACK_BYTES = 192 * 1024 * 1024;
export const MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_DESKTOP = 128 * 1024 * 1024; // 128 MB combined non-OPFS RAM cap
export const MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_MOBILE = 64 * 1024 * 1024; // 64 MB combined non-OPFS RAM cap

function isLowMemoryOrMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '');
  return isMobileUa || (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4);
}

function getMaxMemoryFallbackBytes(): number {
  return isLowMemoryOrMobileDevice() ? MAX_MOBILE_MEMORY_FALLBACK_BYTES : MAX_MEMORY_FALLBACK_BYTES;
}

export function getMaxGlobalInMemoryReceiveBytes(): number {
  return isLowMemoryOrMobileDevice()
    ? MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_MOBILE
    : MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_DESKTOP;
}

let activeInMemoryReceiveBytes = 0;

export function getActiveInMemoryReceiveBytes(): number {
  return activeInMemoryReceiveBytes;
}

const activeOpfsFlushers = new Set<() => void>();

/**
 * Best-effort synchronous flush trigger for all active OPFS receive workers.
 * Call on `visibilitychange === 'hidden'` / `pagehide` so staged RAM blocks survive OS tab kills.
 */
export function flushActiveOpfsTransfers(): void {
  for (const flushFn of activeOpfsFlushers) {
    try {
      flushFn();
    } catch {
      // Ignore individual worker flush failures
    }
  }
}

const MAX_PENDING_FRAME_TRANSFERS = 16;
const MAX_PENDING_FRAMES_PER_TRANSFER = 512;
const MAX_GLOBAL_PRE_META_BYTES = 16 * 1024 * 1024;
const META_ACK_WAIT_MS = 450;
const OPFS_META_ACK_FALLBACK_MS = 500;
const DONE_WAIT_TIMEOUT_MS = 30_000;

/**
 * Removes orphaned OPFS temporary files left behind by crashed or closed tabs.
 * Should be called once at app startup before opening receive sessions.
 */
export async function cleanupOrphanedOpfsTempFiles(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return;
  try {
    const root = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & {
      keys?: () => AsyncIterable<string>;
    };
    if (typeof root.keys !== 'function') return;
    for await (const name of root.keys()) {
      if (
        (name.startsWith('pp-rx-') && name.endsWith('.part')) ||
        (name.startsWith('pinnpoint_stream_') && name.endsWith('.tmp'))
      ) {
        await root.removeEntry(name).catch(() => {});
      }
    }
  } catch {
    // OPFS may be unavailable in private browsing or plain HTTP contexts
  }
}

function normalizeIncomingFileMetadata(raw: FileMetadata): FileMetadata {
  if (typeof raw.size !== 'number' || !Number.isSafeInteger(raw.size) || raw.size < 0) {
    throw new Error('Invalid incoming file size metadata');
  }
  const chunkSize = raw.chunkSize || CHUNK_SIZE;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > MAX_CHUNK_SIZE) {
    throw new Error('Invalid incoming file chunk size');
  }
  const expectedChunks = raw.size === 0 ? 1 : Math.ceil(raw.size / chunkSize);
  const totalChunks = raw.totalChunks || expectedChunks || 1;
  if (
    !Number.isSafeInteger(totalChunks) ||
    totalChunks < 1 ||
    totalChunks > MAX_TOTAL_CHUNKS ||
    totalChunks > expectedChunks + 16
  ) {
    throw new Error('Invalid incoming file chunk count');
  }
  const safeName = sanitizeFileName(typeof raw.name === 'string' ? raw.name : 'file');
  const transferId = raw.transferId ?? raw.fileIdHash ?? 0;
  const safeFileId =
    typeof raw.fileId === 'string' && raw.fileId.length > 0 && raw.fileId.length <= 160
      ? raw.fileId
      : `tx-${transferId}-${safeName}`;
  const hashAlgo: HashAlgo =
    raw.hashAlgo === HASH_ALGO_TREE_1M ? HASH_ALGO_TREE_1M : 'sha256';
  return {
    ...raw,
    name: safeName,
    fileId: safeFileId,
    chunkSize,
    totalChunks,
    hashAlgo,
  };
}

function isHexSha256(val?: string): val is string {
  return Boolean(val && /^[0-9a-f]{64}$/i.test(val));
}

/** Files <= 50 MB assemble directly in a pre-allocated Uint8Array; > 50 MB stream to OPFS worker. */
export const OPFS_WORKER_THRESHOLD = 50 * 1024 * 1024; // 50 MB

/** SHA-256 verification limit (avoid hashing multi-hundred-MB buffers on main thread). */
export const STREAM_VERIFY_THRESHOLD = 32 * 1024 * 1024; // 32 MB

/** Throttle UI progress callbacks to avoid main-thread layout thrash during high-speed transfers. */
const UI_PROGRESS_THROTTLE_MS = 200;

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface FileMetadata {
  type: 'file-meta';
  fileId?: string;
  transferId?: number;
  fileIdHash?: number;
  name: string;
  size: number;
  totalChunks: number;
  chunkSize?: number;
  sha256: string;
  hashAlgo?: HashAlgo;
  isMetadataStripped?: boolean;
  isZeroTrace?: boolean;
}

export interface FileDoneMessage {
  type: 'file-done';
  fileId?: string;
  transferId?: number;
  bytesTransferred: number;
  sha256?: string;
  hashAlgo?: HashAlgo;
}

export interface TransferProgress {
  bytesSent: number;
  bytesTotal: number;
  chunksComplete: number;
  chunksTotal: number;
  speedBps: number;
  etaSeconds: number;
}

export interface TransferResult {
  success: boolean;
  sha256: string;
  integrityMode: IntegrityMode;
  bytesTransferred: number;
}

export interface ReceivedFile {
  blob: Blob | File;
  name: string;
  size: number;
  sha256: string;
  verified: boolean;
  integrityMode?: IntegrityMode;
  isDirectDiskSave?: boolean;
  isMetadataStripped?: boolean;
  isZeroTrace?: boolean;
  cleanup?: () => Promise<void>;
}

export interface SendFileOptions {
  fileId?: string;
  isMetadataStripped?: boolean;
  isZeroTrace?: boolean;
  isRelayed?: boolean;
  usingCustomRelay?: boolean;
  /** Optional live route getters so a transfer that started as 'unknown' upgrades mid-flight. */
  getIsRelayed?: () => boolean | undefined;
  getUsingCustomRelay?: () => boolean;
  /** Optional RTT getter (ms) for BDP-aware send-window scaling on higher-latency links. */
  getRttMs?: () => number | null;
  /** Optional parallel file DataChannels from independent RTCPeerConnections (Step 4 work-stealing). */
  getFileChannels?: () => RTCDataChannel[];
  /** Offload file slicing & hashing for >= 4 MB files to senderHasher.worker.ts (keeps UI smooth). */
  useSenderWorker?: boolean;
  /** Only enable sha256-tree-1m after peer advertises support in peer-intro (keeps v1.1.0 compat). */
  supportsTreeHash?: boolean;
  controller?: TransferController;
}

export interface ReceiveSessionOptions {
  forceMemory?: boolean;
  isRelayed?: boolean;
}

export interface IncomingTransferCallbacks {
  onMeta?: (meta: {
    fileId: string;
    transferId: number;
    name: string;
    size: number;
    isMetadataStripped?: boolean;
    isZeroTrace?: boolean;
    controller: TransferController;
  }) => void;
  onProgress?: (fileId: string, progress: TransferProgress) => void;
  onComplete?: (fileId: string, received: ReceivedFile) => void;
  onError?: (fileId: string, error: Error) => void;
  /** Provides an attach() function so auxiliary multi-peer DataChannels feed into active sessions. */
  onAttachExtraChannel?: (attach: (ch: RTCDataChannel) => () => void) => void;
  options?: ReceiveSessionOptions;
}

// ---------------------------------------------------------------------------
// Helpers: Diagnostics & Formatting
// ---------------------------------------------------------------------------

function formatBytesLog(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function detectIceRoute(pc?: RTCPeerConnection | null): Promise<string> {
  if (!pc || typeof pc.getStats !== 'function') return 'unknown';
  try {
    const stats = await pc.getStats();
    let nominatedPair: Record<string, unknown> | null = null;
    const candidates = new Map<string, Record<string, unknown>>();

    stats.forEach((report: Record<string, unknown>) => {
      if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
        candidates.set(String(report.id), report);
      } else if (
        report.type === 'candidate-pair' &&
        (report.nominated === true || report.state === 'succeeded')
      ) {
        if (!nominatedPair || report.nominated === true) {
          nominatedPair = report;
        }
      }
    });

    if (!nominatedPair) return 'unknown';
    const pair = nominatedPair as Record<string, unknown>;
    const localCand = candidates.get(String(pair.localCandidateId || ''));
    const remoteCand = candidates.get(String(pair.remoteCandidateId || ''));
    const localType = String(localCand?.candidateType || 'unknown');
    const remoteType = String(remoteCand?.candidateType || '');
    return remoteType && remoteType !== localType ? `${localType}/${remoteType}` : localType;
  } catch {
    return 'unknown';
  }
}

function logTransferSummary(
  bytes: number,
  startedAtMs: number,
  pc?: RTCPeerConnection | null,
  isRelayed?: boolean,
): void {
  const elapsedSec = Math.max(0.001, (performance.now() - startedAtMs) / 1000);
  const avgMBs = bytes / (1024 * 1024) / elapsedSec;
  if (!pc && isRelayed) {
    console.log(
      `[PinnPointt] ${formatBytesLog(bytes)} | ${elapsedSec.toFixed(2)}s | ${avgMBs.toFixed(2)} MB/s | ICE Route (relayed-ws)`,
    );
    return;
  }
  void detectIceRoute(pc).then((route) => {
    console.log(
      `[PinnPointt] ${formatBytesLog(bytes)} | ${elapsedSec.toFixed(2)}s | ${avgMBs.toFixed(2)} MB/s | ICE Route (${route})`,
    );
  });
}

// ---------------------------------------------------------------------------
// Backpressure Helper (Deadlock-Proof)
// ---------------------------------------------------------------------------

function waitOnceForDrainOrTimeout(
  channel: RTCDataChannel,
  highWaterMark: number,
  timeoutMs: number,
): Promise<void> {
  if (channel.readyState !== 'open' || channel.bufferedAmount < highWaterMark) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (typeof channel.removeEventListener === 'function') {
        channel.removeEventListener('bufferedamountlow', finish);
        channel.removeEventListener('close', finish);
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    if (typeof channel.addEventListener === 'function') {
      channel.addEventListener('bufferedamountlow', finish, { once: true });
      channel.addEventListener('close', finish, { once: true });
    }

    timer = setTimeout(finish, timeoutMs);

    // Re-check immediately after attaching listener in case buffer drained in between.
    if (channel.readyState !== 'open' || channel.bufferedAmount < highWaterMark) {
      finish();
    }
  });
}

async function waitForBufferDrain(channel: RTCDataChannel, highWaterMark: number): Promise<void> {
  while (channel.readyState === 'open' && channel.bufferedAmount >= highWaterMark) {
    await waitOnceForDrainOrTimeout(channel, highWaterMark, BACKPRESSURE_SAFETY_MS);
  }
  if (channel.readyState !== 'open') {
    throw new Error('DataChannel closed while waiting for buffer drain');
  }
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/**
 * Sends a file over the dedicated unordered `file` DataChannel while emitting
 * metadata, manual pause/resume/cancel, and completion signals on `controlChannel`.
 */
export async function sendFile(
  controlChannel: RTCDataChannel,
  file: File,
  onProgress?: (progress: TransferProgress) => void,
  options?: SendFileOptions,
  fileChannelArg?: RTCDataChannel | null,
  existingController?: TransferController,
  peerConnection?: RTCPeerConnection | null,
): Promise<TransferResult> {
  const dataChannel =
    fileChannelArg &&
    fileChannelArg.readyState === 'open' &&
    typeof fileChannelArg.send === 'function'
      ? fileChannelArg
      : controlChannel;

  // 1. Integrity hash: upfront SHA-256 only for tiny files (<= 256 KB);
  // larger files use hardware-accelerated 1 MB WebCrypto block-tree hashing on the fly
  // (falling back to pure-TS Sha256Stream only when crypto.subtle is unavailable).
  let sha256 = '';
  let hashAlgo: HashAlgo = 'sha256';
  let streamHasher: Sha256Stream | null = null;
  let treeMode = false;
  const blockDigests: Uint8Array[] = [];
  const inFlightBlockHashes = new Set<Promise<void>>();
  if (file.size <= UPFRONT_HASH_THRESHOLD) {
    try {
      const wholeBuffer = await file.arrayBuffer();
      sha256 = await computeSHA256(wholeBuffer);
    } catch {
      sha256 = `stream-${file.name}-${file.size}-${file.lastModified}`;
    }
  } else if (options?.supportsTreeHash === true && isWebCryptoDigestAvailable()) {
    sha256 = 'stream-deferred';
    hashAlgo = HASH_ALGO_TREE_1M;
    treeMode = true;
  } else {
    sha256 = 'stream-deferred';
    streamHasher = new Sha256Stream();
  }

  // Unique uint32 transferId per file transfer
  let randomNonce = String(Math.random());
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    randomNonce = String(arr[0]);
  }
  const transferId =
    computeNumericFileIdHash(
      `${file.name}:${file.size}:${file.lastModified}:${Date.now()}:${randomNonce}`,
    ) || 1;
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE) || 1;
  const fileId = options?.fileId || options?.controller?.fileId || `tx-${transferId}-${file.name}`;

  const controller =
    existingController ||
    options?.controller ||
    new TransferController(fileId, 'sender', totalChunks, (msg) => {
      if (controlChannel.readyState === 'open') {
        controlChannel.send(JSON.stringify(msg));
      }
    });

  // 2. Send file-meta on ordered control channel (and wait briefly for ack if using separate unordered file channel)
  let metaAckPromise: Promise<void> | null = null;
  if (
    dataChannel !== controlChannel &&
    typeof controlChannel.addEventListener === 'function' &&
    typeof controlChannel.removeEventListener === 'function'
  ) {
    metaAckPromise = new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        controlChannel.removeEventListener('message', onAck);
        controlChannel.removeEventListener('close', finish);
        resolve();
      };
      const onAck = (ev: MessageEvent) => {
        if (typeof ev.data !== 'string') return;
        try {
          const parsed = JSON.parse(ev.data) as { type?: string; transferId?: number };
          if (parsed.type === 'file-meta-ack' && parsed.transferId === transferId) {
            finish();
          }
        } catch {
          // ignore
        }
      };
      const timer = setTimeout(finish, META_ACK_WAIT_MS);
      controlChannel.addEventListener('message', onAck);
      controlChannel.addEventListener('close', finish);
    });
  }

  const meta: FileMetadata = {
    type: 'file-meta',
    fileId,
    transferId,
    fileIdHash: transferId,
    name: file.name,
    size: file.size,
    totalChunks,
    chunkSize: CHUNK_SIZE,
    sha256,
    hashAlgo,
    isMetadataStripped: options?.isMetadataStripped,
    isZeroTrace: options?.isZeroTrace,
  };
  controlChannel.send(JSON.stringify(meta));
  if (metaAckPromise) {
    await metaAckPromise;
  }

  // Continuous BDP-driven adaptive backpressure window (hotspot-safe):
  //   - Direct P2P: 2 MB base, scaling up to 4 MB only on higher-RTT links (prevents mobile hotspot UDP drops).
  //   - Custom TURN: 1.5 MB base, scaling up to 4 MB on higher-RTT links.
  //   - Public WS relay or unknown: conservative 512 KB.
  const roundUpHalfMb = (bytes: number): number => {
    const step = 512 * 1024;
    return Math.ceil(bytes / step) * step;
  };
  const resolveWatermarks = (
    relayed: boolean | undefined,
    customRelay: boolean | undefined,
    rttMs: number | null | undefined,
    throughputBps?: number,
  ): { high: number; low: number } => {
    const hasRtt = typeof rttMs === 'number' && Number.isFinite(rttMs) && rttMs > 0;
    const bdpHigh =
      hasRtt && typeof throughputBps === 'number' && throughputBps >= 5 * 1024 * 1024
        ? roundUpHalfMb(2 * throughputBps * (rttMs / 1000))
        : 0;
    if (relayed === false) {
      let high = DIRECT_HIGH_WATER_MARK;
      if (bdpHigh > 0) {
        high = Math.min(DIRECT_MAX_HIGH_WATER_MARK, Math.max(DIRECT_HIGH_WATER_MARK, bdpHigh));
      } else if (hasRtt) {
        if (rttMs >= 150) high = DIRECT_MAX_HIGH_WATER_MARK;
        else if (rttMs >= 100) high = 3 * 1024 * 1024;
        else if (rttMs >= 60) high = 2560 * 1024;
      }
      return { high, low: Math.floor(high / 4) };
    }
    if (relayed === true && customRelay) {
      let high = TURN_HIGH_WATER_MARK;
      if (bdpHigh > 0) {
        high = Math.min(TURN_MAX_HIGH_WATER_MARK, Math.max(TURN_HIGH_WATER_MARK, bdpHigh));
      } else if (hasRtt) {
        if (rttMs >= 200) high = TURN_MAX_HIGH_WATER_MARK;
        else if (rttMs >= 140) high = 3 * 1024 * 1024;
        else if (rttMs >= 80) high = 2 * 1024 * 1024;
      }
      return { high, low: Math.floor(high / 4) };
    }
    return { high: HIGH_WATER_MARK, low: BUFFERED_AMOUNT_LOW };
  };

  let smoothedThroughputBps = 0;
  let currentIsRelayed = options?.getIsRelayed ? options.getIsRelayed() : options?.isRelayed;
  let currentUsingCustomRelay = options?.getUsingCustomRelay
    ? options.getUsingCustomRelay()
    : options?.usingCustomRelay;
  let currentRttMs = options?.getRttMs ? options.getRttMs() : null;
  let { high: effectiveHighWaterMark, low: effectiveLowWaterMark } = resolveWatermarks(
    currentIsRelayed,
    currentUsingCustomRelay,
    currentRttMs,
    smoothedThroughputBps,
  );
  let didShrinkForQueueFull = false;
  let lowThroughputSamples = 0;

  // Configure low-water mark once on the binary channel
  try {
    dataChannel.bufferedAmountLowThreshold = effectiveLowWaterMark;
  } catch {
    // Ignore in environments/mocks where property is read-only
  }

  controller.start();
  const startedAtMs = performance.now();
  const speedEstimator = new RollingSpeedEstimator(1500);
  let bytesSent = 0;
  let lastProgressTime = 0;
  let offset = 0;
  let chunkIndex = 0;

  await wakeLock.acquire(`send-${fileId}`).catch(() => {});

  // Zero-alloc reusable 64 KB frame buffer (RTCDataChannel.send & RelayedDataChannel copy synchronously).
  const frameBuf = new ArrayBuffer(HEADER_SIZE + CHUNK_SIZE);
  const frameView = new DataView(frameBuf);
  const framePayload = new Uint8Array(frameBuf, HEADER_SIZE);
  frameView.setUint32(0, transferId >>> 0, false);

  // Double-buffered 1 MB read-ahead pipeline (eliminates idle IPC gaps between blocks).
  let prefetchedStart = -1;
  let prefetchedEnd = -1;
  let prefetchedBufferPromise: Promise<ArrayBuffer> | null = null;
  const clearPrefetch = () => {
    prefetchedStart = -1;
    prefetchedEnd = -1;
    prefetchedBufferPromise = null;
  };

  // Optional background read + hash worker (used for >= 4 MB files when Worker is available).
  // Falls back cleanly to the main-thread loop on pause/seek, errors, or non-Worker environments.
  const SENDER_WORKER_THRESHOLD = 4 * 1024 * 1024;
  const SENDER_WORKER_CREDITS = 4;
  let senderWorker: Worker | null = null;
  let senderWorkerJobId = 0;
  let workerBlockQueue: Array<{ offset: number; buffer: ArrayBuffer }> = [];
  let workerWaiters: Array<() => void> = [];
  let workerDone = false;
  let workerFailed = false;
  let workerStreamHex: string | undefined;
  const wakeWorkerWaiters = () => {
    const fns = workerWaiters.splice(0);
    for (const fn of fns) fn();
  };
  const stopSenderWorker = () => {
    if (!senderWorker) return;
    const w = senderWorker;
    senderWorker = null;
    try {
      w.postMessage({ type: 'cancel', jobId: senderWorkerJobId });
    } catch {}
    try {
      w.terminate();
    } catch {}
    workerBlockQueue = [];
    wakeWorkerWaiters();
  };
  if (
    options?.useSenderWorker &&
    file.size >= SENDER_WORKER_THRESHOLD &&
    typeof Worker !== 'undefined'
  ) {
    try {
      const w = new Worker(new URL('./senderHasher.worker.ts', import.meta.url), { type: 'module' });
      senderWorker = w;
      senderWorkerJobId = transferId;
      w.addEventListener('message', (ev: MessageEvent) => {
        const msg = ev.data as {
          type?: string;
          jobId?: number;
          offset?: number;
          buffer?: ArrayBuffer;
          index?: number;
          digest?: Uint8Array;
          blockDigests?: Array<{ index: number; digest: Uint8Array }>;
          streamHex?: string;
        };
        if (!msg || msg.jobId !== senderWorkerJobId) return;
        if (msg.type === 'block' && msg.buffer && typeof msg.offset === 'number') {
          workerBlockQueue.push({ offset: msg.offset, buffer: msg.buffer });
          wakeWorkerWaiters();
        } else if (msg.type === 'block-digest' && typeof msg.index === 'number' && msg.digest) {
          if (treeMode) {
            blockDigests[msg.index] = msg.digest;
          }
        } else if (msg.type === 'done') {
          if (treeMode && Array.isArray(msg.blockDigests)) {
            for (const item of msg.blockDigests) {
              blockDigests[item.index] = item.digest;
            }
          }
          if (typeof msg.streamHex === 'string') workerStreamHex = msg.streamHex;
          workerDone = true;
          wakeWorkerWaiters();
        } else if (msg.type === 'error') {
          workerFailed = true;
          stopSenderWorker();
        }
      });
      w.addEventListener('error', () => {
        workerFailed = true;
        stopSenderWorker();
      });
      w.postMessage({
        type: 'start',
        jobId: senderWorkerJobId,
        file,
        startOffset: 0,
        blockSize: SUPER_CHUNK_SIZE,
        treeMode,
        // Keep sequential SHA-256 stream hashing on the main thread when !treeMode
        // so pausing mid-file never loses already-hashed block state on worker terminate.
        streamHash: false,
        credits: SENDER_WORKER_CREDITS,
      });
    } catch {
      senderWorker = null;
    }
  }

  // Helper to return all open parallel binary lanes (always includes primary dataChannel when open).
  const configuredLowTargets = new WeakMap<RTCDataChannel, number>();
  const getOpenSendChannels = (): RTCDataChannel[] => {
    const raw = options?.getFileChannels ? options.getFileChannels() : [];
    const seen = new Set<RTCDataChannel>();
    const open: RTCDataChannel[] = [];
    if (dataChannel.readyState === 'open') {
      seen.add(dataChannel);
      open.push(dataChannel);
    }
    for (const ch of raw) {
      if (ch && !seen.has(ch) && ch.readyState === 'open') {
        seen.add(ch);
        open.push(ch);
      }
    }
    for (const ch of open) {
      if (configuredLowTargets.get(ch) !== effectiveLowWaterMark) {
        try {
          ch.bufferedAmountLowThreshold = effectiveLowWaterMark;
          configuredLowTargets.set(ch, effectiveLowWaterMark);
        } catch {}
      }
    }
    return open;
  };
  const pickLeastBufferedChannel = (channels: RTCDataChannel[]): RTCDataChannel => {
    let best = channels[0];
    let bestBuf = best.bufferedAmount;
    for (let i = 1; i < channels.length; i++) {
      const b = channels[i].bufferedAmount;
      if (b < bestBuf) {
        best = channels[i];
        bestBuf = b;
      }
    }
    return best;
  };

  try {
    // Handle empty (0-byte) files cleanly with one zero-length frame or direct completion
    if (file.size === 0) {
      if (dataChannel.readyState !== 'open') {
        throw new Error('DataChannel closed unexpectedly during file transfer');
      }
      dataChannel.send(createChunkFrame(transferId, 0, new ArrayBuffer(0)));
      chunkIndex = 1;
      onProgress?.({
        bytesSent: 0,
        bytesTotal: 0,
        chunksComplete: 1,
        chunksTotal: totalChunks,
        speedBps: 0,
        etaSeconds: 0,
      });
    }

    while (offset < file.size) {
      if (controller.isCancelled()) {
        throw new Error('Transfer cancelled');
      }

      // Manual Pause ONLY (zero automatic pauses anywhere in the transfer engine)
      if (controller.isPaused()) {
        clearPrefetch();
        stopSenderWorker();
        await controller.waitForResume();
        if (controller.isCancelled()) {
          throw new Error('Transfer cancelled');
        }
        const resumeChunkIdx = controller.getNextResumeChunkIndex();
        const resumeOffset = resumeChunkIdx * CHUNK_SIZE;
        if (resumeOffset >= 0 && resumeOffset < file.size && resumeOffset !== offset) {
          // Resuming from a seek breaks sequential streaming digest; mark as resumed.
          streamHasher = null;
          treeMode = false;
          inFlightBlockHashes.clear();
          blockDigests.length = 0;
          sha256 = `stream-resumed-${file.name}-${file.size}`;
          chunkIndex = resumeChunkIdx;
          offset = resumeOffset;
          bytesSent = offset;
        }
      }

      // Upgrade/downgrade watermarks dynamically using continuous EWMA BDP when route or RTT updates.
      if (!didShrinkForQueueFull && (options?.getIsRelayed || options?.getUsingCustomRelay || options?.getRttMs)) {
        const liveIsRelayed = options.getIsRelayed ? options.getIsRelayed() : currentIsRelayed;
        const liveUsingCustomRelay = options.getUsingCustomRelay
          ? options.getUsingCustomRelay()
          : currentUsingCustomRelay;
        const liveRttMs = options.getRttMs ? options.getRttMs() : currentRttMs;
        const instantEstimate = speedEstimator.getEstimate(Math.max(0, file.size - bytesSent)).speedBps;
        if (instantEstimate > 0) {
          smoothedThroughputBps =
            smoothedThroughputBps === 0
              ? instantEstimate
              : smoothedThroughputBps * 0.7 + instantEstimate * 0.3;
        }
        const next = resolveWatermarks(
          liveIsRelayed,
          liveUsingCustomRelay,
          liveRttMs,
          smoothedThroughputBps,
        );
        const routeChanged =
          liveIsRelayed !== currentIsRelayed || liveUsingCustomRelay !== currentUsingCustomRelay;
        currentIsRelayed = liveIsRelayed;
        currentUsingCustomRelay = liveUsingCustomRelay;
        currentRttMs = liveRttMs;
        // Hysteresis: always apply route changes & upward growth immediately, but only shrink
        // on noisy RTT/EWMA jitter when the target drops by >= 2 MB.
        const shouldApply =
          routeChanged ||
          next.high > effectiveHighWaterMark ||
          effectiveHighWaterMark - next.high >= 2 * 1024 * 1024;
        if (shouldApply && (next.high !== effectiveHighWaterMark || next.low !== effectiveLowWaterMark)) {
          effectiveHighWaterMark = next.high;
          effectiveLowWaterMark = next.low;
          try {
            dataChannel.bufferedAmountLowThreshold = effectiveLowWaterMark;
          } catch {}
        }
      }

      // Read up to the next ~1 MB block boundary.
      // Fast path: consume zero-copy block pre-read & pre-hashed by senderHasher.worker.ts.
      const superOffset = offset;
      const nextBlockBoundary = (Math.floor(superOffset / SUPER_CHUNK_SIZE) + 1) * SUPER_CHUNK_SIZE;
      const superEnd = Math.min(nextBlockBoundary, file.size);
      let superBuffer: ArrayBuffer;
      let blockHandledByWorker = false;
      if (senderWorker && !workerFailed) {
        while (workerBlockQueue.length === 0 && !workerDone && !workerFailed && senderWorker) {
          if (controller.isCancelled() || controller.isPaused()) break;
          await new Promise<void>((resolve) => {
            workerWaiters.push(resolve);
          });
        }
        if (controller.isCancelled()) {
          throw new Error('Transfer cancelled');
        }
        if (controller.isPaused()) {
          continue;
        }
        const nextBlock = workerBlockQueue.shift();
        if (nextBlock && nextBlock.offset === superOffset) {
          superBuffer = nextBlock.buffer;
          blockHandledByWorker = true;
          try {
            senderWorker.postMessage({ type: 'credit', jobId: senderWorkerJobId, count: 1 });
          } catch {}
        } else {
          stopSenderWorker();
          clearPrefetch();
          superBuffer = await file.slice(superOffset, superEnd).arrayBuffer();
        }
      } else if (prefetchedBufferPromise && prefetchedStart === superOffset && prefetchedEnd === superEnd) {
        superBuffer = await prefetchedBufferPromise;
        clearPrefetch();
      } else {
        clearPrefetch();
        superBuffer = await file.slice(superOffset, superEnd).arrayBuffer();
      }

      // Pipeline next 1 MB disk read concurrently when running on main-thread fallback.
      if (!blockHandledByWorker && superEnd < file.size) {
        const nextEnd = Math.min(superEnd + SUPER_CHUNK_SIZE, file.size);
        prefetchedStart = superEnd;
        prefetchedEnd = nextEnd;
        const nextRead = file.slice(superEnd, nextEnd).arrayBuffer();
        nextRead.catch(() => {});
        prefetchedBufferPromise = nextRead;
      }

      const superBytes = new Uint8Array(superBuffer);
      let subOffset = 0;

      // Kick off hardware WebCrypto SHA-256 on this 1 MB block when not already hashed by worker!
      if (treeMode && !blockHandledByWorker && superOffset % SUPER_CHUNK_SIZE === 0) {
        if (inFlightBlockHashes.size >= MAX_INFLIGHT_BLOCK_HASHES) {
          await Promise.race(inFlightBlockHashes);
        }
        const blockIdx = Math.floor(superOffset / SUPER_CHUNK_SIZE);
        const hashPromise = digestBlockSha256(superBuffer)
          .then((digest) => {
            if (treeMode) blockDigests[blockIdx] = digest;
          })
          .catch(() => {
            treeMode = false;
            sha256 = `stream-resumed-${file.name}-${file.size}`;
          })
          .finally(() => {
            inFlightBlockHashes.delete(hashPromise);
          });
        inFlightBlockHashes.add(hashPromise);
      }

      while (subOffset < superBytes.byteLength) {
        if (controller.isCancelled()) {
          throw new Error('Transfer cancelled');
        }
        if (controller.isPaused()) {
          break; // Re-enter outer loop to await resume cleanly from exact offset
        }
        let openChannels = getOpenSendChannels();
        if (openChannels.length === 0) {
          throw new Error('DataChannel closed unexpectedly during file transfer');
        }
        let targetChannel = pickLeastBufferedChannel(openChannels);
        if (targetChannel.bufferedAmount >= effectiveHighWaterMark) {
          await Promise.race(
            openChannels.map((ch) =>
              waitOnceForDrainOrTimeout(ch, effectiveHighWaterMark, BACKPRESSURE_SAFETY_MS),
            ),
          );
          if (controller.isCancelled()) {
            throw new Error('Transfer cancelled');
          }
          if (controller.isPaused()) {
            break;
          }
          openChannels = getOpenSendChannels();
          if (openChannels.length === 0) {
            throw new Error('DataChannel closed unexpectedly during file transfer');
          }
          targetChannel = pickLeastBufferedChannel(openChannels);
          if (targetChannel.bufferedAmount >= effectiveHighWaterMark) {
            await waitForBufferDrain(targetChannel, effectiveHighWaterMark);
            if (controller.isCancelled()) {
              throw new Error('Transfer cancelled');
            }
            if (controller.isPaused()) {
              break;
            }
          }
        }

        const frameLen = Math.min(CHUNK_SIZE, superBytes.byteLength - subOffset);
        const sliceView = superBytes.subarray(subOffset, subOffset + frameLen);
        if (streamHasher) {
          streamHasher.update(sliceView);
        }

        frameView.setBigUint64(4, BigInt(offset), false);
        frameView.setUint32(12, frameLen >>> 0, false);
        framePayload.set(sliceView);
        const payloadToSend =
          frameLen === CHUNK_SIZE ? frameBuf : frameBuf.slice(0, HEADER_SIZE + frameLen);

        let sentFrame = false;
        for (let attempt = 0; attempt < 20 && !sentFrame; attempt++) {
          if (controller.isCancelled()) {
            throw new Error('Transfer cancelled');
          }
          openChannels = getOpenSendChannels();
          if (openChannels.length === 0) {
            throw new Error('DataChannel closed unexpectedly during file transfer');
          }
          targetChannel = pickLeastBufferedChannel(openChannels);
          try {
            targetChannel.send(payloadToSend);
            sentFrame = true;
          } catch (sendErr) {
            const msg = sendErr instanceof Error ? sendErr.message.toLowerCase() : String(sendErr).toLowerCase();
            const isQueueFull =
              msg.includes('queue') ||
              msg.includes('buffer') ||
              msg.includes('full') ||
              (sendErr instanceof DOMException && sendErr.name === 'OperationError');
            if (!isQueueFull || attempt === 19) {
              throw sendErr;
            }
            // Adaptively shrink watermark for browsers with stricter SCTP queue caps (e.g. mobile Safari)
            didShrinkForQueueFull = true;
            effectiveHighWaterMark = Math.max(128 * 1024, Math.floor(effectiveHighWaterMark / 2));
            effectiveLowWaterMark = Math.max(64 * 1024, Math.floor(effectiveLowWaterMark / 2));
            for (const ch of openChannels) {
              try {
                ch.bufferedAmountLowThreshold = effectiveLowWaterMark;
                configuredLowTargets.set(ch, effectiveLowWaterMark);
              } catch {}
            }
            await waitOnceForDrainOrTimeout(targetChannel, 0, BACKPRESSURE_SAFETY_MS);
          }
        }

        bytesSent += frameLen;
        subOffset += frameLen;
        offset += frameLen;
        chunkIndex += 1;

        const now = performance.now();
        speedEstimator.record(frameLen, now);

        const isLast = offset >= file.size;
        if (onProgress && (isLast || now - lastProgressTime >= UI_PROGRESS_THROTTLE_MS)) {
          lastProgressTime = now;
          const remaining = Math.max(0, file.size - bytesSent);
          const { speedBps, etaSeconds } = speedEstimator.getEstimate(remaining, now);
          // Anti-bufferbloat guard: if a direct link collapses (< 1.5 MB/s) after warm-up,
          // step down to 1 MB / 256 KB so mobile hotspot SCTP queues recover cleanly.
          if (
            !didShrinkForQueueFull &&
            currentIsRelayed === false &&
            effectiveHighWaterMark > 1024 * 1024 &&
            now - startedAtMs > 2500 &&
            bytesSent >= 2 * 1024 * 1024 &&
            speedBps > 0 &&
            speedBps < 1.5 * 1024 * 1024
          ) {
            lowThroughputSamples += 1;
            if (lowThroughputSamples >= 6) {
              didShrinkForQueueFull = true;
              effectiveHighWaterMark = 1024 * 1024;
              effectiveLowWaterMark = 256 * 1024;
              for (const ch of openChannels) {
                try {
                  ch.bufferedAmountLowThreshold = effectiveLowWaterMark;
                  configuredLowTargets.set(ch, effectiveLowWaterMark);
                } catch {}
              }
            }
          } else {
            lowThroughputSamples = 0;
          }
          onProgress({
            bytesSent,
            bytesTotal: file.size,
            chunksComplete: Math.min(chunkIndex, totalChunks),
            chunksTotal: totalChunks,
            speedBps,
            etaSeconds,
          });
        }
      }
    }

    // Finalize streaming digest for > 256 KB files (await worker if still finishing last block hashes)
    if (senderWorker && !workerDone && !workerFailed) {
      await new Promise<void>((resolve) => {
        const tm = setTimeout(resolve, 10_000);
        workerWaiters.push(() => {
          clearTimeout(tm);
          resolve();
        });
      });
    }
    if (treeMode) {
      if (inFlightBlockHashes.size > 0) {
        await Promise.all(Array.from(inFlightBlockHashes));
      }
      const totalBlocks = Math.ceil(file.size / SUPER_CHUNK_SIZE);
      if (treeMode && blockDigests.length === totalBlocks && blockDigests.every(Boolean)) {
        sha256 = await computeTreeRootFromDigests(blockDigests, file.size);
      } else {
        sha256 = `stream-resumed-${file.name}-${file.size}`;
      }
    } else if (workerStreamHex) {
      sha256 = workerStreamHex;
      streamHasher = null;
    } else if (streamHasher) {
      sha256 = streamHasher.digestHex();
      streamHasher = null;
    }

    // Signal completion on ordered control channel
    if (controlChannel.readyState === 'open') {
      const doneMsg: FileDoneMessage = {
        type: 'file-done',
        fileId,
        transferId,
        bytesTransferred: bytesSent,
        sha256,
        hashAlgo,
      };
      controlChannel.send(JSON.stringify(doneMsg));
    }

    const integrityMode: IntegrityMode = isHexSha256(sha256) ? hashAlgo : 'size-only';
    controller.complete();
    logTransferSummary(file.size, startedAtMs, peerConnection, options?.isRelayed);
    return { success: true, sha256, integrityMode, bytesTransferred: bytesSent };
  } finally {
    stopSenderWorker();
    clearPrefetch();
    inFlightBlockHashes.clear();
    blockDigests.length = 0;
    await wakeLock.release(`send-${fileId}`).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Receiving Session (<= 50 MB Uint8Array | > 50 MB Dedicated OPFS Worker)
// ---------------------------------------------------------------------------

export interface FileReceiveSession {
  readonly fileId: string;
  readonly transferId: number;
  readonly controller: TransferController;
  readonly promise: Promise<ReceivedFile>;
  pushBinaryBuffer: (buffer: ArrayBuffer, byteOffset: number, payloadLength: number) => void;
  markFileDone: (done?: FileDoneMessage) => void;
  abort: (reason?: string) => Promise<void>;
}

/**
 * Creates a self-contained receive session for a single incoming `FileMetadata`.
 * Supports multiple concurrent transfers via unique `transferId` routing.
 */
export function createFileReceiveSession(
  rawMeta: FileMetadata,
  controlChannel: RTCDataChannel,
  callbacks?: {
    onProgress?: (progress: TransferProgress) => void;
    onOpfsReady?: () => void;
    existingController?: TransferController;
    options?: ReceiveSessionOptions;
  },
  peerConnection?: RTCPeerConnection | null,
): FileReceiveSession {
  const meta = normalizeIncomingFileMetadata(rawMeta);
  const transferId = meta.transferId ?? meta.fileIdHash ?? 0;
  const chunkSize = meta.chunkSize || CHUNK_SIZE;
  const totalChunks = meta.totalChunks || Math.ceil(meta.size / chunkSize) || 1;
  const fileId = meta.fileId || `tx-${transferId}-${meta.name}`;

  const controller =
    callbacks?.existingController ||
    new TransferController(fileId, 'receiver', totalChunks, (msg) => {
      if (controlChannel.readyState === 'open') {
        controlChannel.send(JSON.stringify(msg));
      }
    });
  controller.start();

  const canUseWorkerOpfs =
    !callbacks?.options?.forceMemory &&
    !meta.isZeroTrace &&
    typeof Worker !== 'undefined';
  const exceedsGlobalInMemoryBudget =
    activeInMemoryReceiveBytes + meta.size > getMaxGlobalInMemoryReceiveBytes();
  const useWorkerOpfs =
    canUseWorkerOpfs && (meta.size > OPFS_WORKER_THRESHOLD || exceedsGlobalInMemoryBudget);

  // Bitset prevents duplicate chunk arrivals from double-counting bytesReceived
  const receivedBitset = new Uint8Array(Math.ceil(totalChunks / 8));
  let bytesReceived = 0;
  let chunksReceived = 0;
  let senderMarkedDone = false;
  let doneSha256: string | undefined;
  let hadPauseOrResume = false;
  let doneWaitTimer: ReturnType<typeof setTimeout> | null = null;
  let settled = false;
  let lastProgressTime = 0;
  const startedAtMs = performance.now();
  const speedEstimator = new RollingSpeedEstimator(1500);

  let memoryBuffer: Uint8Array | null = null;
  let reservedMemoryBytes = 0;
  let worker: Worker | null = null;
  let opfsState: 'pending' | 'ready' | 'fallback' = useWorkerOpfs ? 'pending' : 'fallback';
  const preInitFrames: Array<{ byteOffset: number; payloadLength: number; buffer: ArrayBuffer }> = [];
  let preInitBytes = 0;

  let resolvePromise!: (file: ReceivedFile) => void;
  let rejectPromise!: (err: Error) => void;

  const promise = new Promise<ReceivedFile>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  const releaseMemoryReservation = () => {
    if (reservedMemoryBytes > 0) {
      activeInMemoryReceiveBytes = Math.max(0, activeInMemoryReceiveBytes - reservedMemoryBytes);
      reservedMemoryBytes = 0;
    }
    memoryBuffer = null;
  };

  const allocateMemoryBuffer = () => {
    if (!memoryBuffer) {
      if (meta.size > getMaxMemoryFallbackBytes()) {
        throw new RangeError('File exceeds maximum safe in-memory transfer limit for this device');
      }
      if (activeInMemoryReceiveBytes + meta.size > getMaxGlobalInMemoryReceiveBytes()) {
        throw new RangeError(
          'Incoming file exceeds the safe combined browser memory limit for concurrent transfers',
        );
      }
      memoryBuffer = new Uint8Array(meta.size);
      reservedMemoryBytes = meta.size;
      activeInMemoryReceiveBytes += meta.size;
    }
    return memoryBuffer;
  };

  let flushOpfsHandle: (() => void) | null = null;
  if (!useWorkerOpfs) {
    try {
      allocateMemoryBuffer();
    } catch (err) {
      const reason =
        err instanceof Error && err.message
          ? err.message
          : err instanceof RangeError
            ? 'Incoming file is too large for browser memory'
            : 'Memory allocation failed';
      throw new Error(reason);
    }
  } else {
    try {
      worker = new Worker(new URL('./opfsReceiver.worker.ts', import.meta.url), {
        type: 'module',
      });
      const activeWorker = worker;
      flushOpfsHandle = () => {
        try {
          activeWorker.postMessage({ type: 'flush', transferId });
        } catch {}
      };
      activeOpfsFlushers.add(flushOpfsHandle);
    } catch {
      opfsState = 'fallback';
      allocateMemoryBuffer();
    }
  }

  void wakeLock.acquire(`recv-${fileId}`).catch(() => {});

  const cleanupWorker = async () => {
    if (flushOpfsHandle) {
      activeOpfsFlushers.delete(flushOpfsHandle);
      flushOpfsHandle = null;
    }
    if (!worker) return;
    const w = worker;
    worker = null;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(safetyTimer);
        w.removeEventListener('message', onCleaned);
        try {
          w.terminate();
        } catch {}
        resolve();
      };
      const onCleaned = (ev: MessageEvent) => {
        const msg = ev.data as { type?: string; transferId?: number };
        if (msg?.type === 'cleaned' && msg.transferId === transferId) {
          finish();
        }
      };
      const safetyTimer = setTimeout(finish, 2000);
      w.addEventListener('message', onCleaned);
      try {
        w.postMessage({ type: 'cleanup', transferId });
      } catch {
        finish();
      }
    });
  };

  const failSession = async (err: Error) => {
    if (settled) return;
    settled = true;
    if (doneWaitTimer) {
      clearTimeout(doneWaitTimer);
      doneWaitTimer = null;
    }
    releaseMemoryReservation();
    await cleanupWorker();
    await wakeLock.release(`recv-${fileId}`).catch(() => {});
    rejectPromise(err);
  };


  const tryFinalize = async () => {
    if (settled) return;
    const allBytesReceived = meta.size === 0 ? senderMarkedDone || chunksReceived >= 1 : bytesReceived >= meta.size;
    if (!allBytesReceived) return;

    // For large files using deferred streaming SHA-256, wait up to 30s for file-done so
    // briefly backgrounded mobile senders flushing final SCTP buffers aren't discarded.
    if (meta.sha256 === 'stream-deferred' && !senderMarkedDone) {
      if (!doneWaitTimer) {
        doneWaitTimer = setTimeout(() => {
          doneWaitTimer = null;
          senderMarkedDone = true;
          void tryFinalize();
        }, DONE_WAIT_TIMEOUT_MS);
      }
      return;
    }
    if (doneWaitTimer) {
      clearTimeout(doneWaitTimer);
      doneWaitTimer = null;
    }

    // For deferred streaming hashes, reject silent downgrade/omission unless a pause/resume seek occurred.
    const deferredHashRequired = meta.sha256 === 'stream-deferred';
    const expectedSha256 = isHexSha256(doneSha256)
      ? doneSha256.toLowerCase()
      : isHexSha256(meta.sha256)
        ? meta.sha256.toLowerCase()
        : '';
    // Lock hashAlgo strictly to file-meta; never allow file-done to switch/downgrade algorithm.
    const effectiveHashAlgo: HashAlgo =
      meta.hashAlgo === HASH_ALGO_TREE_1M ? HASH_ALGO_TREE_1M : 'sha256';
    if (deferredHashRequired && !expectedSha256 && !hadPauseOrResume) {
      await failSession(
        new Error(`Integrity check failed for ${meta.name}: missing final checksum from sender`),
      );
      return;
    }

    settled = true;
    try {
      let resultBlob: Blob | File;
      let isDirectDiskSave = false;
      let cleanupFn: (() => Promise<void>) | undefined;
      let workerComputedSha256: string | undefined;

      if (opfsState === 'ready' && worker) {
        const w = worker;
        const opfsResult = await new Promise<{ file: File; sha256?: string }>((res, rej) => {
          let settledFinalize = false;
          const cleanupFinalizeListeners = () => {
            clearTimeout(finalizeTimer);
            w.removeEventListener('message', onWorkerFinalized);
            w.removeEventListener('error', onWorkerFinalizeError);
          };
          const onWorkerFinalized = (ev: MessageEvent) => {
            const msg = ev.data as {
              type?: string;
              transferId?: number;
              file?: File;
              sha256?: string;
              error?: string;
            };
            if (!msg || msg.transferId !== transferId) return;
            if (msg.type === 'finalized' && msg.file) {
              settledFinalize = true;
              cleanupFinalizeListeners();
              res({ file: msg.file, sha256: msg.sha256 });
            } else if (msg.type === 'error') {
              settledFinalize = true;
              cleanupFinalizeListeners();
              rej(new Error(msg.error || 'OPFS finalize error'));
            }
          };
          const onWorkerFinalizeError = (ev: Event) => {
            if (settledFinalize) return;
            settledFinalize = true;
            cleanupFinalizeListeners();
            const errEv = ev as ErrorEvent;
            rej(new Error(errEv.message || 'OPFS worker crashed during finalize'));
          };
          const finalizeTimer = setTimeout(() => {
            if (settledFinalize) return;
            settledFinalize = true;
            cleanupFinalizeListeners();
            rej(new Error('OPFS finalize timed out'));
          }, 120_000);
          w.addEventListener('message', onWorkerFinalized);
          w.addEventListener('error', onWorkerFinalizeError);
          w.postMessage({ type: 'finalize', transferId, verifySha256: Boolean(expectedSha256) });
        });
        const mimeType = inferMimeType(meta.name);
        // Zero-copy slice preserves OPFS file backing while attaching the real MIME type for OS/mobile Save.
        resultBlob = mimeType ? opfsResult.file.slice(0, opfsResult.file.size, mimeType) : opfsResult.file;
        workerComputedSha256 = opfsResult.sha256;
        // OPFS is origin-private sandbox storage, not a user-visible disk path; user still needs Save/Download.
        isDirectDiskSave = false;
        cleanupFn = cleanupWorker;
      } else {
        const buf = allocateMemoryBuffer();
        const copyable = buf.buffer as ArrayBuffer;
        const mimeType = inferMimeType(meta.name);
        resultBlob = new Blob(
          [buf.byteLength === copyable.byteLength ? copyable : buf.slice()],
          mimeType ? { type: mimeType } : undefined,
        );
        isDirectDiskSave = false;
      }

      let verified = resultBlob.size === meta.size;
      let actualSha256 = expectedSha256 || (meta.sha256 === 'stream-deferred' ? '' : meta.sha256);
      const integrityMode: 'sha256' | 'sha256-tree-1m' | 'size-only' = expectedSha256
        ? effectiveHashAlgo
        : 'size-only';

      if (verified && expectedSha256) {
        try {
          if (workerComputedSha256) {
            actualSha256 = workerComputedSha256.toLowerCase();
          } else if (effectiveHashAlgo === HASH_ALGO_TREE_1M && isWebCryptoDigestAvailable()) {
            if (meta.size <= OPFS_WORKER_THRESHOLD && memoryBuffer) {
              actualSha256 = await computeTreeRootFromBytes(memoryBuffer);
            } else {
              actualSha256 = await computeTreeRootFromBlob(resultBlob);
            }
          } else if (meta.size <= STREAM_VERIFY_THRESHOLD) {
            const buf = await resultBlob.arrayBuffer();
            actualSha256 = await computeSHA256(buf);
          } else {
            actualSha256 = await computeBlobSHA256Streaming(resultBlob);
          }
          verified = actualSha256 === expectedSha256;
        } catch {
          verified = false;
        }
      }

      releaseMemoryReservation();

      if (!verified) {
        if (cleanupFn) await cleanupFn().catch(() => {});
        throw new Error(
          `Integrity check failed for ${meta.name} (expected ${expectedSha256 ? 'matching SHA-256' : meta.size}, got ${expectedSha256 ? 'mismatched digest' : resultBlob.size})`,
        );
      }

      controller.complete();
      logTransferSummary(meta.size, startedAtMs, peerConnection, callbacks?.options?.isRelayed);
      await wakeLock.release(`recv-${fileId}`).catch(() => {});

      resolvePromise({
        blob: resultBlob,
        name: meta.name,
        size: meta.size,
        sha256: actualSha256,
        verified,
        integrityMode,
        isDirectDiskSave,
        isMetadataStripped: meta.isMetadataStripped,
        isZeroTrace: meta.isZeroTrace,
        cleanup: cleanupFn,
      });
    } catch (err) {
      releaseMemoryReservation();
      await cleanupWorker();
      await wakeLock.release(`recv-${fileId}`).catch(() => {});
      rejectPromise(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const writePayloadToMemory = (buffer: ArrayBuffer, byteOffset: number, payloadLength: number) => {
    const dest = allocateMemoryBuffer();
    if (
      byteOffset < 0 ||
      payloadLength < 0 ||
      byteOffset + payloadLength > dest.length ||
      buffer.byteLength < HEADER_SIZE + payloadLength
    ) {
      return;
    }
    const payload = new Uint8Array(buffer, HEADER_SIZE, payloadLength);
    dest.set(payload, byteOffset);
  };

  if (worker && opfsState === 'pending') {
    const w = worker;
    const onWorkerMsg = (ev: MessageEvent) => {
      const msg = ev.data as { type?: string; transferId?: number; supported?: boolean; error?: string };
      if (!msg || msg.transferId !== transferId) return;

      if (msg.type === 'ready') {
        callbacks?.onOpfsReady?.();
        if (msg.supported) {
          opfsState = 'ready';
          for (const f of preInitFrames) {
            w.postMessage(
              {
                type: 'chunk',
                transferId,
                byteOffset: f.byteOffset,
                payloadLength: f.payloadLength,
                buffer: f.buffer,
              },
              [f.buffer],
            );
          }
          preInitFrames.length = 0;
          preInitBytes = 0;
          void tryFinalize();
        } else {
          opfsState = 'fallback';
          try {
            allocateMemoryBuffer();
            for (const f of preInitFrames) {
              writePayloadToMemory(f.buffer, f.byteOffset, f.payloadLength);
            }
          } catch (err) {
            preInitFrames.length = 0;
            preInitBytes = 0;
            try {
              w.terminate();
            } catch {}
            worker = null;
            const reason =
              err instanceof RangeError
                ? 'File is too large for browser memory when OPFS disk streaming is unavailable (try HTTPS or a non-private window).'
                : err instanceof Error
                  ? err.message
                  : 'Memory fallback allocation failed';
            void failSession(new Error(reason));
            return;
          }
          preInitFrames.length = 0;
          preInitBytes = 0;
          try {
            w.terminate();
          } catch {}
          worker = null;
          void tryFinalize();
        }
      } else if (msg.type === 'error') {
        void failSession(new Error(msg.error || 'OPFS write failure'));
      }
    };

    const onWorkerError = (ev: Event) => {
      if (settled) return;
      const errEv = ev as ErrorEvent;
      void failSession(new Error(errEv.message || 'OPFS worker error'));
    };

    w.addEventListener('message', onWorkerMsg);
    w.addEventListener('error', onWorkerError);
    w.postMessage({
      type: 'init',
      transferId,
      tempName: `pp-rx-${transferId}-${Date.now()}.part`,
      maxSize: meta.size,
      chunkSize,
      treeMode: meta.hashAlgo === HASH_ALGO_TREE_1M && chunkSize === CHUNK_SIZE,
    });
  }

  controller.onStateChange((state) => {
    if (state === 'paused_by_sender' || state === 'paused_by_receiver' || state === 'resuming') {
      hadPauseOrResume = true;
    }
    if (state === 'cancelled') {
      void failSession(new Error('Transfer cancelled'));
    }
  });

  const pushBinaryBuffer = (buffer: ArrayBuffer, byteOffset: number, payloadLength: number) => {
    if (settled || controller.isCancelled()) return;
    if (
      !Number.isSafeInteger(byteOffset) ||
      !Number.isSafeInteger(payloadLength) ||
      byteOffset < 0 ||
      payloadLength < 0 ||
      byteOffset + payloadLength > meta.size ||
      buffer.byteLength < HEADER_SIZE + payloadLength
    ) {
      return;
    }
    // Enforce exact chunk alignment and length so overlapping frames cannot double-count bytesReceived.
    if (chunkSize > 0) {
      if (byteOffset % chunkSize !== 0) return;
      const expectedLength = meta.size === 0 ? 0 : Math.min(chunkSize, meta.size - byteOffset);
      if (payloadLength !== expectedLength) return;
    }

    const idx = chunkSize > 0 ? Math.floor(byteOffset / chunkSize) : 0;
    const byteIdx = idx >> 3;
    const bitMask = 1 << (idx & 7);
    const isNewChunk = byteIdx < receivedBitset.length && (receivedBitset[byteIdx] & bitMask) === 0;

    if (!isNewChunk) {
      return; // First-valid-write-wins: drop duplicate frames before worker IPC or memory write
    }
    receivedBitset[byteIdx] |= bitMask;
    bytesReceived += payloadLength;
    chunksReceived += 1;
    controller.markChunkWritten(idx);

    if (opfsState === 'pending') {
      if (preInitFrames.length >= MAX_PRE_INIT_FRAMES || preInitBytes + payloadLength > MAX_PRE_INIT_BYTES) {
        void failSession(new Error('OPFS worker initialization queue overflow'));
        return;
      }
      preInitBytes += payloadLength;
      preInitFrames.push({ byteOffset, payloadLength, buffer });
    } else if (opfsState === 'ready' && worker) {
      // Zero-copy ArrayBuffer transfer to OPFS Dedicated Worker
      worker.postMessage(
        {
          type: 'chunk',
          transferId,
          byteOffset,
          payloadLength,
          buffer,
        },
        [buffer],
      );
    } else {
      writePayloadToMemory(buffer, byteOffset, payloadLength);
    }

    const now = performance.now();
    if (isNewChunk) {
      speedEstimator.record(payloadLength, now);
    }

    const complete = meta.size === 0 ? chunksReceived >= 1 : bytesReceived >= meta.size;
    if (callbacks?.onProgress && (complete || now - lastProgressTime >= UI_PROGRESS_THROTTLE_MS)) {
      lastProgressTime = now;
      const remaining = Math.max(0, meta.size - bytesReceived);
      const { speedBps, etaSeconds } = speedEstimator.getEstimate(remaining, now);
      callbacks.onProgress({
        bytesSent: bytesReceived,
        bytesTotal: meta.size,
        chunksComplete: Math.min(chunksReceived, totalChunks),
        chunksTotal: totalChunks,
        speedBps,
        etaSeconds,
      });
    }

    if (complete && opfsState !== 'pending') {
      void tryFinalize();
    }
  };

  const markFileDone = (done?: FileDoneMessage) => {
    senderMarkedDone = true;
    if (done?.sha256 && isHexSha256(done.sha256)) {
      doneSha256 = done.sha256;
    }
    if (doneWaitTimer) {
      clearTimeout(doneWaitTimer);
      doneWaitTimer = null;
    }
    if (opfsState !== 'pending') {
      void tryFinalize();
    }
  };

  const abort = async (reason = 'Transfer cancelled') => {
    await failSession(new Error(reason));
  };

  return {
    fileId,
    transferId,
    controller,
    promise,
    pushBinaryBuffer,
    markFileDone,
    abort,
  };
}

// ---------------------------------------------------------------------------
// Persistent Two-Lane Receiver Dispatcher (Concurrent Transfers + Instant Chat)
// ---------------------------------------------------------------------------

/**
 * Registers persistent listeners on `controlChannel` (JSON) and `fileChannel` (binary).
 * Routes binary frames directly by 32-bit `transferId` so multiple transfers can run
 * concurrently without listener churn or blocking Live Notes chat.
 */
export function registerIncomingFileReceiver(
  controlChannel: RTCDataChannel,
  fileChannel: RTCDataChannel | null | undefined,
  callbacks: IncomingTransferCallbacks,
  peerConnection?: RTCPeerConnection | null,
): () => void {
  const sessionsByTransferId = new Map<number, FileReceiveSession>();
  const sessionsByFileId = new Map<string, FileReceiveSession>();
  const pendingFramesByTransferId = new Map<
    number,
    Array<{ buffer: ArrayBuffer; byteOffset: number; payloadLength: number }>
  >();
  let globalPendingBytes = 0;
  const droppedFrameTransfers = new Set<number>();
  const endedTransferIds = new Set<number>();

  const releasePendingForTransfer = (transferId: number) => {
    const queued = pendingFramesByTransferId.get(transferId);
    if (!queued) return;
    for (const f of queued) {
      globalPendingBytes = Math.max(0, globalPendingBytes - f.buffer.byteLength);
    }
    pendingFramesByTransferId.delete(transferId);
  };

  const markTransferEnded = (transferId: number) => {
    endedTransferIds.add(transferId);
    if (endedTransferIds.size > 256) {
      const oldest = endedTransferIds.values().next().value;
      if (oldest !== undefined) endedTransferIds.delete(oldest);
    }
    releasePendingForTransfer(transferId);
    droppedFrameTransfers.delete(transferId);
  };

  let disposed = false;

  const handleControlMessage = (event: MessageEvent) => {
    if (disposed || typeof event.data !== 'string') return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(event.data) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === 'file-meta') {
      if (sessionsByTransferId.size >= MAX_CONCURRENT_RECEIVE_SESSIONS) {
        callbacks.onError?.('limit', new Error('Too many concurrent incoming transfers'));
        return;
      }

      let meta: FileMetadata;
      try {
        meta = normalizeIncomingFileMetadata(parsed as unknown as FileMetadata);
      } catch (err) {
        callbacks.onError?.(
          typeof parsed.fileId === 'string' ? parsed.fileId : 'invalid-meta',
          err instanceof Error ? err : new Error('Invalid incoming file metadata'),
        );
        return;
      }

      const transferId = meta.transferId ?? meta.fileIdHash ?? 0;
      if (droppedFrameTransfers.has(transferId)) {
        droppedFrameTransfers.delete(transferId);
        releasePendingForTransfer(transferId);
        callbacks.onError?.(
          meta.fileId || `tx-${transferId}`,
          new Error('Transfer buffer overflowed before metadata arrived; please retry.'),
        );
        return;
      }
      if (sessionsByTransferId.has(transferId)) {
        const existing = sessionsByTransferId.get(transferId)!;
        if (existing.fileId !== meta.fileId) {
          callbacks.onError?.(
            meta.fileId || `tx-${transferId}`,
            new Error('Duplicate transfer ID collision detected; please retry.'),
          );
        }
        return;
      }

      let metaAckSent = false;
      let metaAckTimer: ReturnType<typeof setTimeout> | null = null;
      const sendMetaAck = () => {
        if (metaAckSent || disposed) return;
        metaAckSent = true;
        if (metaAckTimer !== null) {
          clearTimeout(metaAckTimer);
          metaAckTimer = null;
        }
        if (controlChannel.readyState === 'open') {
          try {
            controlChannel.send(JSON.stringify({ type: 'file-meta-ack', transferId }));
          } catch {
            // Non-fatal if control channel closed simultaneously
          }
        }
      };

      const willInitOpfsWorker =
        !callbacks.options?.forceMemory &&
        !meta.isZeroTrace &&
        typeof Worker !== 'undefined' &&
        (meta.size > OPFS_WORKER_THRESHOLD ||
          activeInMemoryReceiveBytes + meta.size > getMaxGlobalInMemoryReceiveBytes());

      let session: FileReceiveSession;
      try {
        session = createFileReceiveSession(
          meta,
          controlChannel,
          {
            options: callbacks.options,
            onProgress: (p) => callbacks.onProgress?.(session.fileId, p),
            onOpfsReady: sendMetaAck,
          },
          peerConnection,
        );
      } catch (err) {
        if (metaAckTimer !== null) {
          clearTimeout(metaAckTimer);
          metaAckTimer = null;
        }
        callbacks.onError?.(
          meta.fileId || `tx-${transferId}`,
          err instanceof Error ? err : new Error('Failed to start incoming transfer'),
        );
        return;
      }

      if (!willInitOpfsWorker) {
        sendMetaAck();
      } else if (!metaAckSent) {
        metaAckTimer = setTimeout(sendMetaAck, OPFS_META_ACK_FALLBACK_MS);
      }

      sessionsByTransferId.set(transferId, session);
      sessionsByFileId.set(session.fileId, session);

      callbacks.onMeta?.({
        fileId: session.fileId,
        transferId,
        name: meta.name,
        size: meta.size,
        isMetadataStripped: meta.isMetadataStripped,
        isZeroTrace: meta.isZeroTrace,
        controller: session.controller,
      });

      session.promise
        .then((received) => {
          sessionsByTransferId.delete(transferId);
          sessionsByFileId.delete(session.fileId);
          markTransferEnded(transferId);
          callbacks.onComplete?.(session.fileId, received);
        })
        .catch((err) => {
          sessionsByTransferId.delete(transferId);
          sessionsByFileId.delete(session.fileId);
          markTransferEnded(transferId);
          callbacks.onError?.(session.fileId, err instanceof Error ? err : new Error(String(err)));
        });

      // Flush any binary frames that raced ahead of file-meta
      const queued = pendingFramesByTransferId.get(transferId);
      if (queued && queued.length > 0) {
        releasePendingForTransfer(transferId);
        for (const frame of queued) {
          session.pushBinaryBuffer(frame.buffer, frame.byteOffset, frame.payloadLength);
        }
      }
      return;
    }

    if (parsed.type === 'file-done') {
      const done = parsed as unknown as FileDoneMessage;
      const session =
        (done.transferId !== undefined ? sessionsByTransferId.get(done.transferId) : undefined) ||
        (done.fileId ? sessionsByFileId.get(done.fileId) : undefined);
      session?.markFileDone(done);
    }
  };

  const routeBinaryBuffer = (buffer: ArrayBuffer) => {
    if (disposed) return;
    const header = parseChunkFrame(buffer);
    if (!header) return;

    const session = sessionsByTransferId.get(header.transferId);
    if (session) {
      session.pushBinaryBuffer(buffer, header.byteOffset, header.payloadLength);
    } else if (!endedTransferIds.has(header.transferId)) {
      let queued = pendingFramesByTransferId.get(header.transferId);
      if (!queued) {
        if (pendingFramesByTransferId.size >= MAX_PENDING_FRAME_TRANSFERS) return;
        queued = [];
        pendingFramesByTransferId.set(header.transferId, queued);
      }
      if (
        queued.length >= MAX_PENDING_FRAMES_PER_TRANSFER ||
        globalPendingBytes + buffer.byteLength > MAX_GLOBAL_PRE_META_BYTES
      ) {
        droppedFrameTransfers.add(header.transferId);
        releasePendingForTransfer(header.transferId);
        return;
      }
      globalPendingBytes += buffer.byteLength;
      queued.push({
        buffer,
        byteOffset: header.byteOffset,
        payloadLength: header.payloadLength,
      });
    }
  };

  // Synchronous fast path for ArrayBuffer frames (zero Promise allocation per 64 KB packet).
  const handleBinaryMessage = (event: MessageEvent) => {
    if (disposed || typeof event.data === 'string') return;
    if (event.data instanceof ArrayBuffer) {
      routeBinaryBuffer(event.data);
    } else if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
      void event.data.arrayBuffer().then(routeBinaryBuffer).catch(() => {});
    }
  };

  const extraChannels = new Set<RTCDataChannel>();
  const attachExtraChannel = (extraCh: RTCDataChannel): (() => void) => {
    if (disposed || extraCh === controlChannel || extraCh === binaryChannel) {
      return () => {};
    }
    extraCh.binaryType = 'arraybuffer';
    extraChannels.add(extraCh);
    extraCh.addEventListener('message', handleBinaryMessage);
    return () => {
      extraChannels.delete(extraCh);
      extraCh.removeEventListener('message', handleBinaryMessage);
    };
  };

  controlChannel.addEventListener('message', handleControlMessage);
  const binaryChannel = fileChannel && fileChannel !== controlChannel ? fileChannel : controlChannel;
  binaryChannel.addEventListener('message', handleBinaryMessage);
  callbacks.onAttachExtraChannel?.(attachExtraChannel);

  return () => {
    disposed = true;
    controlChannel.removeEventListener('message', handleControlMessage);
    binaryChannel.removeEventListener('message', handleBinaryMessage);
    for (const extraCh of extraChannels) {
      extraCh.removeEventListener('message', handleBinaryMessage);
    }
    extraChannels.clear();
    pendingFramesByTransferId.clear();
    globalPendingBytes = 0;
    for (const session of sessionsByTransferId.values()) {
      void session.abort('Connection closed').catch(() => {});
    }
    sessionsByTransferId.clear();
    sessionsByFileId.clear();
  };
}

// ---------------------------------------------------------------------------
// Single-Transfer Wrapper (Kept for unit tests & programmatic callers)
// ---------------------------------------------------------------------------

/**
 * Listens for a single incoming file transfer on WebRTC DataChannel(s).
 */
export function receiveFile(
  controlChannel: RTCDataChannel,
  onProgress?: (progress: TransferProgress) => void,
  onMeta?: (meta: {
    fileId: string;
    name: string;
    size: number;
    isMetadataStripped?: boolean;
    isZeroTrace?: boolean;
    controller?: TransferController;
  }) => void,
  options?: ReceiveSessionOptions,
  fileChannelArg?: RTCDataChannel | null,
  _existingController?: TransferController,
  peerConnection?: RTCPeerConnection | null,
): Promise<ReceivedFile> {
  return new Promise<ReceivedFile>((resolve, reject) => {
    const fileChan =
      fileChannelArg && typeof fileChannelArg.addEventListener === 'function'
        ? fileChannelArg
        : null;

    let activeFileId: string | null = null;
    const dispose = registerIncomingFileReceiver(
      controlChannel,
      fileChan,
      {
        options,
        onMeta: (meta) => {
          if (activeFileId) return;
          activeFileId = meta.fileId;
          onMeta?.({
            fileId: meta.fileId,
            name: meta.name,
            size: meta.size,
            isMetadataStripped: meta.isMetadataStripped,
            isZeroTrace: meta.isZeroTrace,
            controller: meta.controller,
          });
        },
        onProgress: (id, p) => {
          if (id === activeFileId) onProgress?.(p);
        },
        onComplete: (id, file) => {
          if (id === activeFileId) {
            dispose();
            resolve(file);
          }
        },
        onError: (id, err) => {
          if (!activeFileId || id === activeFileId) {
            dispose();
            reject(err);
          }
        },
      },
      peerConnection,
    );
  });
}

// ---------------------------------------------------------------------------
// Download helper
// ---------------------------------------------------------------------------

/** Returns true when Chromium's File System Access direct save picker is available. */
export function isDirectSavePickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

/**
 * Streams a large verified Blob/OPFS File directly to a user-chosen disk path via
 * `showSaveFilePicker()`, avoiding a second full-file browser copy or RAM spike.
 */
export async function saveLargeFileDirect(
  blob: Blob | File,
  filename: string,
): Promise<'saved' | 'cancelled' | 'unsupported'> {
  const picker = (
    typeof window !== 'undefined'
      ? (window as unknown as {
          showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<{
            createWritable: () => Promise<WritableStream<Uint8Array>>;
          }>;
        }).showSaveFilePicker
      : undefined
  );
  if (typeof picker !== 'function' || typeof blob.stream !== 'function') {
    return 'unsupported';
  }
  const safeName = sanitizeFileName(filename);
  let handle: { createWritable: () => Promise<WritableStream<Uint8Array>> };
  try {
    handle = await picker({ suggestedName: safeName });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
  const writable = await handle.createWritable();
  try {
    await blob.stream().pipeTo(writable);
    return 'saved';
  } catch (err) {
    try {
      await writable.abort(err);
    } catch {}
    throw err;
  }
}

/**
 * Triggers a browser file download from a Blob or OPFS File handle.
 * Returns the created ObjectURL so callers can revoke it deterministically
 * (on dismiss, room leave, or unmount) without truncating large OS downloads.
 */
export function downloadFile(blob: Blob | File, filename: string): string {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';

  document.body.appendChild(anchor);
  anchor.click();

  setTimeout(() => {
    anchor.parentNode?.removeChild(anchor);
  }, 250);

  return url;
}
