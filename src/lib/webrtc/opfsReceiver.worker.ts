/// <reference lib="webworker" />

/**
 * Dedicated OPFS File Stream Worker for files > 50 MB.
 * Uses FileSystemSyncAccessHandle for synchronous zero-RAM offset writes
 * without blocking the main UI thread or DataChannel event loop.
 */

import { computeBlobSHA256Streaming } from '../sha256Stream';

interface WorkerInitMsg {
  type: 'init';
  transferId: number;
  tempName: string;
  maxSize?: number;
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

type WorkerInboundMsg =
  | WorkerInitMsg
  | WorkerChunkMsg
  | WorkerFinalizeMsg
  | WorkerCleanupMsg;

interface ActiveOpfsEntry {
  root: FileSystemDirectoryHandle;
  fileHandle: FileSystemFileHandle;
  syncHandle: FileSystemSyncAccessHandle;
  tempName: string;
  maxSize?: number;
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
  entry.syncHandle.write(payload, { at: byteOffset });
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
      const entry: ActiveOpfsEntry = { root, fileHandle, syncHandle, tempName, maxSize };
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

  if (msg.type === 'finalize') {
    const { transferId } = msg;
    const entry = entries.get(transferId);
    if (!entry) {
      self.postMessage({ type: 'error', transferId, error: 'OPFS entry missing on finalize' });
      return;
    }

    try {
      entry.syncHandle.flush();
      entry.syncHandle.close();
      const file = await entry.fileHandle.getFile();
      let sha256: string | undefined;
      if (msg.verifySha256) {
        sha256 = await computeBlobSHA256Streaming(file);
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
    try {
      entry.syncHandle.close();
    } catch {}
    try {
      await entry.root.removeEntry(entry.tempName);
    } catch {}
    self.postMessage({ type: 'cleaned', transferId });
  }
};
