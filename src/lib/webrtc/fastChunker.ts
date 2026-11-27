/**
 * Binary 16-Byte Framing & Rolling Speed Estimator for PinnPointt.
 *
 * Framing Format (every binary packet):
 *   - Bytes 0..3:   uint32    transferId     (big-endian)
 *   - Bytes 4..11:  BigUint64 byteOffset     (big-endian)
 *   - Bytes 12..15: uint32    payloadLength  (big-endian)
 *   - Bytes 16..:   Raw binary payload (up to 65,520 bytes, total <= 64 KB)
 */

export const BINARY_HEADER_SIZE = 16;
export const FAST_CHUNK_SIZE = 65_520; // 65,536 - 16 byte header

export interface ParsedChunkFrame {
  transferId: number;
  byteOffset: number;
  payloadLength: number;
  payload: Uint8Array;
}

export interface SpeedEstimate {
  speedBps: number;
  etaSeconds: number;
}

/**
 * Computes a deterministic 32-bit FNV-1a hash for numeric transfer IDs.
 */
export function computeNumericFileIdHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 1;
}

/**
 * Prepends a 16-byte DataView header to a raw chunk payload.
 */
export function createChunkFrame(
  transferId: number,
  byteOffset: number | bigint,
  payload: ArrayBuffer | Uint8Array,
): ArrayBuffer {
  const payloadBytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  const totalLength = BINARY_HEADER_SIZE + payloadBytes.byteLength;
  const buffer = new ArrayBuffer(totalLength);
  const view = new DataView(buffer);

  view.setUint32(0, transferId >>> 0, false);
  view.setBigUint64(4, BigInt(byteOffset), false);
  view.setUint32(12, payloadBytes.byteLength >>> 0, false);

  new Uint8Array(buffer, BINARY_HEADER_SIZE).set(payloadBytes);
  return buffer;
}

/**
 * Parses a 16-byte framed chunk ArrayBuffer into header fields + zero-copy payload view.
 */
export function parseChunkFrame(buffer: ArrayBuffer): ParsedChunkFrame | null {
  if (buffer.byteLength < BINARY_HEADER_SIZE) {
    return null;
  }

  const view = new DataView(buffer, 0, BINARY_HEADER_SIZE);
  const transferId = view.getUint32(0, false);
  const byteOffset = Number(view.getBigUint64(4, false));
  const payloadLength = view.getUint32(12, false);

  if (
    !Number.isSafeInteger(byteOffset) ||
    byteOffset < 0 ||
    buffer.byteLength < BINARY_HEADER_SIZE + payloadLength
  ) {
    return null;
  }

  const payload = new Uint8Array(buffer, BINARY_HEADER_SIZE, payloadLength);
  return {
    transferId,
    byteOffset,
    payloadLength,
    payload,
  };
}

/**
 * Rolling 1.5-second moving average speed and ETA estimator.
 */
export class RollingSpeedEstimator {
  private readonly windowMs: number;
  private samples: Array<{ timestamp: number; bytes: number }> = [];

  constructor(windowMs = 1500) {
    this.windowMs = windowMs;
  }

  record(bytes: number, now = performance.now()): void {
    if (bytes <= 0) return;
    this.samples.push({ timestamp: now, bytes });
    this.pruneOldSamples(now);
  }

  private pruneOldSamples(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].timestamp < cutoff) {
      this.samples.shift();
    }
  }

  getEstimate(bytesRemaining: number, now = performance.now()): SpeedEstimate {
    this.pruneOldSamples(now);

    if (this.samples.length === 0) {
      return { speedBps: 0, etaSeconds: 0 };
    }

    let totalBytesInWindow = 0;
    for (const sample of this.samples) {
      totalBytesInWindow += sample.bytes;
    }

    const oldestTimestamp = this.samples[0].timestamp;
    const durationMs = Math.max(now - oldestTimestamp, 50);
    const durationSec = durationMs / 1000;

    const speedBps = durationSec > 0 ? totalBytesInWindow / durationSec : 0;
    const etaSeconds = speedBps > 0 && bytesRemaining > 0 ? Math.max(0, bytesRemaining / speedBps) : 0;

    return { speedBps, etaSeconds };
  }

  reset(): void {
    this.samples = [];
  }
}
