/// <reference lib="webworker" />

/**
 * Dedicated OPFS File Stream Worker for files > 50 MB.
 * Uses FileSystemSyncAccessHandle for synchronous disk offset writes with:
 *   - 1 MB block staging (16x fewer write syscalls than 64 KB writes)
 *   - Bounded 8 MB LRU staging pool (handles out-of-order WebRTC frames safely)
 *   - Concurrent WebCrypto SHA-256 block-tree hashing (zero full-file disk re-read on finalize)
 */

import { computeBlobSHA256Streaming } from '../sha256Stream';
import {
  TREE_BLOCK_SIZE,
  computeTreeRootFromDigests,
  digestBlockSha256,
  isWebCryptoDigestAvailable,
} from '../hashTree';
import { FAST_CHUNK_SIZE } from './fastChunker';

interface WorkerInitMsg {
  type: 'init';
  transferId: number;
  tempName: string;
  maxSize?: number;
  chunkSize?: number;
  treeMode?: boolean;
}

interface WorkerChunkMsg {
  type: 'chunk';
  transferId: number;
  byteOffset: number;
  payloadLength: number;
  buffer: ArrayBuffer;
}

interface WorkerFinalizeMsg {
  type: 'finalize';
  transferId: number;
  verifySha256?: boolean;
}

interface WorkerCleanupMsg {
  type: 'cleanup';
  transferId: number;
}

interface WorkerFlushMsg {
  type: 'flush';
  transferId?: number;
}

type WorkerInboundMsg =
  | WorkerInitMsg
  | WorkerChunkMsg
  | WorkerFlushMsg
  | WorkerFinalizeMsg
  | WorkerCleanupMsg;

interface StagedBlock {
  blockIdx: number;
  buf: Uint8Array;
  expectedBytes: number;
  expectedMask: number;
  mask: number;
  touchedAt: number;
}

interface ActiveOpfsEntry {
  root: FileSystemDirectoryHandle;
  fileHandle: FileSystemFileHandle;
  syncHandle: FileSystemSyncAccessHandle;
  tempName: string;
  maxSize?: number;
  chunkSize: number;
  treeMode: boolean;
  activeBlocks: Map<number, StagedBlock>;
  stagingPool: Uint8Array[];
  blockDigests: Uint8Array[];
  inFlightDigests: Set<Promise<void>>;
  evictedBlocks: Set<number>;
  completedBlocks: Set<number>;
  seqCounter: number;
}

interface PendingChunk {
  byteOffset: number;
  payloadLength: number;
  buffer: ArrayBuffer;
}

const entries = new Map<number, ActiveOpfsEntry>();
const pendingByTransfer = new Map<number, PendingChunk[]>();
const unsupportedTransfers = new Set<number>();

const HEADER_SIZE = 16;
const MAX_STAGED_BLOCKS = 16; // <= 16 MB bounded staging RAM regardless of file size
const MAX_INFLIGHT_BLOCK_HASHES = 8; // <= 8 MB bounded WebCrypto hashing RAM

function writeRawChunkSync(
  entry: ActiveOpfsEntry,
  byteOffset: number,
  payload: Uint8Array,
): void {
  entry.syncHandle.write(payload, { at: byteOffset });
}

function getBlockMeta(entry: ActiveOpfsEntry, blockIdx: number): { start: number; expectedBytes: number; expectedMask: number } {
  const start = blockIdx * TREE_BLOCK_SIZE;
  const maxSize = entry.maxSize ?? 0;
  const expectedBytes = Math.min(TREE_BLOCK_SIZE, Math.max(0, maxSize - start));
  const expectedChunks = expectedBytes === 0 ? 0 : Math.ceil(expectedBytes / entry.chunkSize);
  const expectedMask = expectedChunks >= 31 ? -1 : (1 << expectedChunks) - 1;
  return { start, expectedBytes, expectedMask };
}

function allocStageBuf(entry: ActiveOpfsEntry): Uint8Array {
  return entry.stagingPool.pop() ?? new Uint8Array(TREE_BLOCK_SIZE);
}

function evictOldestPartialBlock(entry: ActiveOpfsEntry): void {
  let oldest: StagedBlock | null = null;
  for (const b of entry.activeBlocks.values()) {
    if (!oldest || b.touchedAt < oldest.touchedAt) {
      oldest = b;
    }
  }
  if (!oldest) return;
  entry.activeBlocks.delete(oldest.blockIdx);

  // Flush written sub-chunks straight to disk at their exact offsets
  const blockStart = oldest.blockIdx * TREE_BLOCK_SIZE;
  const chunkCount = Math.ceil(oldest.expectedBytes / entry.chunkSize);
  for (let i = 0; i < chunkCount; i++) {
    if ((oldest.mask & (1 << i)) === 0) continue;
    const localStart = i * entry.chunkSize;
    const len = Math.min(entry.chunkSize, oldest.expectedBytes - localStart);
    writeRawChunkSync(entry, blockStart + localStart, oldest.buf.subarray(localStart, localStart + len));
  }
  entry.evictedBlocks.add(oldest.blockIdx);
  if (entry.stagingPool.length < MAX_STAGED_BLOCKS) {
    entry.stagingPool.push(oldest.buf);
  }
}

function flushCompletedBlock(entry: ActiveOpfsEntry, block: StagedBlock): void {
  entry.activeBlocks.delete(block.blockIdx);
  entry.completedBlocks.add(block.blockIdx);
  const blockStart = block.blockIdx * TREE_BLOCK_SIZE;
  const slice = block.buf.subarray(0, block.expectedBytes);

  // Single 1 MB OPFS write syscall instead of 16 x 64 KB syscalls
  writeRawChunkSync(entry, blockStart, slice);

  if (
    entry.treeMode &&
    !entry.evictedBlocks.has(block.blockIdx) &&
    entry.inFlightDigests.size < MAX_INFLIGHT_BLOCK_HASHES &&
    isWebCryptoDigestAvailable()
  ) {
    const ownedBuf = block.buf;
    const idx = block.blockIdx;
    const p = digestBlockSha256(slice)
      .then((digest) => {
        entry.blockDigests[idx] = digest;
      })
      .catch(() => {
        entry.evictedBlocks.add(idx);
      })
      .finally(() => {
        entry.inFlightDigests.delete(p);
        if (entry.stagingPool.length < MAX_STAGED_BLOCKS) {
          entry.stagingPool.push(ownedBuf);
        }
      });
    entry.inFlightDigests.add(p);
  } else {
    entry.evictedBlocks.add(block.blockIdx);
    if (entry.stagingPool.length < MAX_STAGED_BLOCKS) {
      entry.stagingPool.push(block.buf);
    }
  }
}

function writeChunkSync(
  entry: ActiveOpfsEntry,
  byteOffset: number,
  payloadLength: number,
  buffer: ArrayBuffer,
): void {
  if (
    !Number.isSafeInteger(byteOffset) ||
    !Number.isSafeInteger(payloadLength) ||
    byteOffset < 0 ||
    payloadLength < 0 ||
    buffer.byteLength < HEADER_SIZE + payloadLength ||
    (entry.maxSize !== undefined && byteOffset + payloadLength > entry.maxSize)
  ) {
    throw new Error('Invalid OPFS chunk bounds');
  }
  const payload = new Uint8Array(buffer, HEADER_SIZE, payloadLength);

  if (!entry.treeMode || entry.maxSize === undefined || payloadLength === 0) {
    writeRawChunkSync(entry, byteOffset, payload);
    return;
  }

  const blockIdx = Math.floor(byteOffset / TREE_BLOCK_SIZE);
  const localOffset = byteOffset - blockIdx * TREE_BLOCK_SIZE;
  if (localOffset % entry.chunkSize !== 0 || localOffset + payloadLength > TREE_BLOCK_SIZE) {
    writeRawChunkSync(entry, byteOffset, payload);
    entry.evictedBlocks.add(blockIdx);
    return;
  }

  // Ignore duplicate chunks for blocks already written to disk and completed
  if (entry.completedBlocks.has(blockIdx)) {
    return;
  }

  // If this block was already evicted under extreme reordering, write direct to disk
  if (entry.evictedBlocks.has(blockIdx)) {
    writeRawChunkSync(entry, byteOffset, payload);
    return;
  }

  let block = entry.activeBlocks.get(blockIdx);
  if (!block) {
    if (entry.activeBlocks.size >= MAX_STAGED_BLOCKS) {
      evictOldestPartialBlock(entry);
    }
    const { expectedBytes, expectedMask } = getBlockMeta(entry, blockIdx);
    block = {
      blockIdx,
      buf: allocStageBuf(entry),
      expectedBytes,
      expectedMask,
      mask: 0,
      touchedAt: ++entry.seqCounter,
    };
    entry.activeBlocks.set(blockIdx, block);
  } else {
    block.touchedAt = ++entry.seqCounter;
  }

  const chunkBit = 1 << (localOffset / entry.chunkSize);
  block.buf.set(payload, localOffset);
  block.mask |= chunkBit;

  if (block.mask === block.expectedMask) {
    flushCompletedBlock(entry, block);
  }
}

self.onmessage = async (event: MessageEvent<WorkerInboundMsg>) => {
  const msg = event.data;

  if (msg.type === 'init') {
    const { transferId, tempName } = msg;
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
        throw new Error('OPFS unavailable');
      }
      const root = await navigator.storage.getDirectory();
      const fileHandle = await root.getFileHandle(tempName, { create: true });
      const createSync = (fileHandle as unknown as {
        createSyncAccessHandle?: () => Promise<FileSystemSyncAccessHandle>;
      }).createSyncAccessHandle;

      if (typeof createSync !== 'function') {
        throw new Error('createSyncAccessHandle unavailable');
      }

      const syncHandle = await createSync.call(fileHandle);
      const maxSize =
        typeof msg.maxSize === 'number' && Number.isSafeInteger(msg.maxSize) && msg.maxSize >= 0
          ? msg.maxSize
          : undefined;
      const chunkSize =
        typeof msg.chunkSize === 'number' && msg.chunkSize > 0 ? msg.chunkSize : FAST_CHUNK_SIZE;
      const treeMode = Boolean(
        msg.treeMode &&
          chunkSize === FAST_CHUNK_SIZE &&
          maxSize !== undefined &&
          isWebCryptoDigestAvailable(),
      );
      const entry: ActiveOpfsEntry = {
        root,
        fileHandle,
        syncHandle,
        tempName,
        maxSize,
        chunkSize,
        treeMode,
        activeBlocks: new Map(),
        stagingPool: [],
        blockDigests: [],
        inFlightDigests: new Set(),
        evictedBlocks: new Set(),
        completedBlocks: new Set(),
        seqCounter: 0,
      };
      entries.set(transferId, entry);

      // Flush any chunks buffered while init was awaiting
      const buffered = pendingByTransfer.get(transferId);
      if (buffered && buffered.length > 0) {
        for (const chunk of buffered) {
          writeChunkSync(entry, chunk.byteOffset, chunk.payloadLength, chunk.buffer);
        }
        pendingByTransfer.delete(transferId);
      }

      self.postMessage({ type: 'ready', transferId, supported: true });
    } catch (err) {
      unsupportedTransfers.add(transferId);
      pendingByTransfer.delete(transferId);
      self.postMessage({
        type: 'ready',
        transferId,
        supported: false,
        error: err instanceof Error ? err.message : 'OPFS initialization failed',
      });
    }
    return;
  }

  if (msg.type === 'chunk') {
    const { transferId, byteOffset, payloadLength, buffer } = msg;
    if (unsupportedTransfers.has(transferId)) return;

    const entry = entries.get(transferId);
    if (!entry) {
      let queue = pendingByTransfer.get(transferId);
      if (!queue) {
        queue = [];
        pendingByTransfer.set(transferId, queue);
      }
      queue.push({ byteOffset, payloadLength, buffer });
      return;
    }

    try {
      writeChunkSync(entry, byteOffset, payloadLength, buffer);
    } catch (err) {
      self.postMessage({
        type: 'error',
        transferId,
        error: err instanceof Error ? err.message : 'OPFS write failed',
      });
    }
    return;
  }

  if (msg.type === 'flush') {
    const targets =
      typeof msg.transferId === 'number'
        ? entries.has(msg.transferId)
          ? [entries.get(msg.transferId)!]
          : []
        : Array.from(entries.values());
    for (const entry of targets) {
      try {
        while (entry.activeBlocks.size > 0) {
          evictOldestPartialBlock(entry);
        }
        entry.syncHandle.flush();
      } catch {
        // Non-fatal best-effort flush before OS freezes tab
      }
    }
    return;
  }

  if (msg.type === 'finalize') {
    const { transferId } = msg;
    const entry = entries.get(transferId);
    if (!entry) {
      self.postMessage({ type: 'error', transferId, error: 'OPFS entry missing on finalize' });
      return;
    }

    try {
      // Flush any remaining partial staged blocks to disk before closing syncHandle
      while (entry.activeBlocks.size > 0) {
        evictOldestPartialBlock(entry);
      }
      if (entry.inFlightDigests.size > 0) {
        await Promise.all(Array.from(entry.inFlightDigests));
      }

      entry.syncHandle.flush();
      entry.syncHandle.close();
      entry.stagingPool.length = 0;
      const file = await entry.fileHandle.getFile();

      let sha256: string | undefined;
      if (msg.verifySha256) {
        if (entry.treeMode) {
          const totalBlocks = file.size === 0 ? 0 : Math.ceil(file.size / TREE_BLOCK_SIZE);
          // Normally 0 blocks need re-reading from disk; only evicted/partial blocks are read back.
          for (let i = 0; i < totalBlocks; i++) {
            if (!entry.blockDigests[i] || entry.evictedBlocks.has(i)) {
              const start = i * TREE_BLOCK_SIZE;
              const end = Math.min(start + TREE_BLOCK_SIZE, file.size);
              const buf = await file.slice(start, end).arrayBuffer();
              entry.blockDigests[i] = await digestBlockSha256(buf);
            }
          }
          entry.blockDigests.length = totalBlocks;
          sha256 = await computeTreeRootFromDigests(entry.blockDigests, file.size);
        } else {
          sha256 = await computeBlobSHA256Streaming(file);
        }
      }
      self.postMessage({ type: 'finalized', transferId, file, sha256 });
    } catch (err) {
      self.postMessage({
        type: 'error',
        transferId,
        error: err instanceof Error ? err.message : 'OPFS finalize failed',
      });
    }
    return;
  }

  if (msg.type === 'cleanup') {
    const { transferId } = msg;
    pendingByTransfer.delete(transferId);
    unsupportedTransfers.delete(transferId);
    const entry = entries.get(transferId);
    if (!entry) {
      self.postMessage({ type: 'cleaned', transferId });
      return;
    }
    entries.delete(transferId);
    entry.activeBlocks.clear();
    entry.stagingPool.length = 0;
    entry.blockDigests.length = 0;
    entry.evictedBlocks.clear();
    entry.completedBlocks.clear();
    try {
      entry.syncHandle.close();
    } catch {}
    try {
      await entry.root.removeEntry(entry.tempName);
    } catch {}
    self.postMessage({ type: 'cleaned', transferId });
  }
};
