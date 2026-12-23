/**
 * Hardware-Accelerated 1 MB Block-Tree SHA-256 Helper (WebCrypto).
 *
 * Uses exact alignment with BinaryStreamer's 16-frame super-chunk (1,048,320 bytes)
 * so both sender and receiver hash each ~1 MB block once with native WebCrypto
 * (SHA-NI / ARMv8-CE) instead of single-threaded JS SHA-256.
 *
 * Root digest format:
 *   SHA-256("pinnpointt-tree-v1|" + totalSize + "|" || digest(block_0) || ... || digest(block_n-1))
 */

import { FAST_CHUNK_SIZE } from './webrtc/fastChunker';

export const TREE_BLOCK_FRAMES = 16;
export const TREE_BLOCK_SIZE = FAST_CHUNK_SIZE * TREE_BLOCK_FRAMES; // 1,048,320 bytes
export const HASH_ALGO_TREE_1M = 'sha256-tree-1m' as const;
export type HashAlgo = 'sha256' | typeof HASH_ALGO_TREE_1M;

const TREE_DOMAIN_PREFIX = 'pinnpointt-tree-v1|';

export function isWebCryptoDigestAvailable(): boolean {
  return (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle?.digest === 'function'
  );
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function toArrayBufferView(data: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data;
  if (
    data.buffer instanceof ArrayBuffer &&
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength
  ) {
    return data.buffer;
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy.buffer;
}

export async function digestBlockSha256(block: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const buf = toArrayBufferView(block);
  const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(hashBuf);
}

export async function computeTreeRootFromDigests(
  blockDigests: Uint8Array[],
  totalSize: number,
): Promise<string> {
  const prefix = new TextEncoder().encode(`${TREE_DOMAIN_PREFIX}${totalSize}|`);
  const totalLen = prefix.byteLength + blockDigests.length * 32;
  const combined = new Uint8Array(totalLen);
  combined.set(prefix, 0);
  let cursor = prefix.byteLength;
  for (let i = 0; i < blockDigests.length; i++) {
    const d = blockDigests[i];
    if (!d || d.byteLength !== 32) {
      throw new Error(`Missing or invalid block digest at index ${i}`);
    }
    combined.set(d, cursor);
    cursor += 32;
  }
  const rootBuf = await globalThis.crypto.subtle.digest('SHA-256', combined.buffer);
  return bytesToHex(new Uint8Array(rootBuf));
}

export async function computeTreeRootFromBytes(
  bytes: Uint8Array,
  blockSize = TREE_BLOCK_SIZE,
): Promise<string> {
  const digests: Uint8Array[] = [];
  for (let off = 0; off < bytes.byteLength; off += blockSize) {
    const end = Math.min(off + blockSize, bytes.byteLength);
    digests.push(await digestBlockSha256(bytes.subarray(off, end)));
  }
  return computeTreeRootFromDigests(digests, bytes.byteLength);
}

export async function computeTreeRootFromBlob(
  blob: Blob,
  blockSize = TREE_BLOCK_SIZE,
): Promise<string> {
  const digests: Uint8Array[] = [];
  for (let off = 0; off < blob.size; off += blockSize) {
    const end = Math.min(off + blockSize, blob.size);
    const buf = await blob.slice(off, end).arrayBuffer();
    digests.push(await digestBlockSha256(buf));
  }
  return computeTreeRootFromDigests(digests, blob.size);
}
