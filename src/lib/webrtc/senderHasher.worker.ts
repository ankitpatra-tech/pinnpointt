/// <reference lib="webworker" />

/**
 * Dedicated Background Sender Read + Hash Worker for PinnPointt.
 *
 * Offloads File.slice().arrayBuffer() disk I/O and SHA-256 / 1 MB block-tree
 * hashing off the main UI thread so typing, scrolling, and animations remain
 * smooth during multi-gigabyte transfers.
 *
 * Uses credit-based backpressure so in-flight RAM stays strictly bounded
 * (<= MAX_CREDITS * 1 MB).
 */

import {
  TREE_BLOCK_SIZE,
  digestBlockSha256,
  isWebCryptoDigestAvailable,
} from '../hashTree';
import { Sha256Stream } from '../sha256Stream';

interface StartMsg {
  type: 'start';
  jobId: number;
  file: Blob;
  startOffset: number;
  blockSize: number;
  treeMode: boolean;
  streamHash: boolean;
  credits: number;
}

interface CreditMsg {
  type: 'credit';
  jobId: number;
  count: number;
}

interface CancelMsg {
  type: 'cancel';
  jobId: number;
}

type InboundMsg = StartMsg | CreditMsg | CancelMsg;

interface ActiveJob {
  cancelled: boolean;
  credits: number;
  waiters: Array<() => void>;
}

const jobs = new Map<number, ActiveJob>();

function releaseWaiters(job: ActiveJob): void {
  while (job.waiters.length > 0 && (job.credits > 0 || job.cancelled)) {
    const fn = job.waiters.shift()!;
    fn();
  }
}

async function waitForCredit(job: ActiveJob): Promise<boolean> {
  if (job.cancelled) return false;
  if (job.credits > 0) {
    job.credits -= 1;
    return true;
  }
  await new Promise<void>((resolve) => {
    job.waiters.push(resolve);
  });
  if (job.cancelled) return false;
  if (job.credits > 0) {
    job.credits -= 1;
    return true;
  }
  return false;
}

self.onmessage = async (event: MessageEvent<InboundMsg>) => {
  const msg = event.data;

  if (msg.type === 'credit') {
    const job = jobs.get(msg.jobId);
    if (!job) return;
    job.credits += Math.max(0, msg.count | 0);
    releaseWaiters(job);
    return;
  }

  if (msg.type === 'cancel') {
    const job = jobs.get(msg.jobId);
    if (!job) return;
    job.cancelled = true;
    releaseWaiters(job);
    jobs.delete(msg.jobId);
    return;
  }

  if (msg.type === 'start') {
    const { jobId, file, startOffset, treeMode, streamHash } = msg;
    const blockSize = msg.blockSize > 0 ? msg.blockSize : TREE_BLOCK_SIZE;
    const job: ActiveJob = {
      cancelled: false,
      credits: Math.max(1, msg.credits || 4),
      waiters: [],
    };
    jobs.set(jobId, job);

    let offset = Math.max(0, startOffset);
    const hasher = streamHash && !treeMode ? new Sha256Stream() : null;
    const canTree = treeMode && isWebCryptoDigestAvailable();
    const blockDigests: Array<{ index: number; digest: Uint8Array }> = [];
    const inFlightHashes = new Set<Promise<void>>();

    try {
      while (offset < file.size) {
        const ok = await waitForCredit(job);
        if (!ok || job.cancelled) return;

        const nextBoundary = (Math.floor(offset / blockSize) + 1) * blockSize;
        const end = Math.min(nextBoundary, file.size);
        const buf = await file.slice(offset, end).arrayBuffer();
        if (job.cancelled) return;

        if (canTree && offset % blockSize === 0) {
          // Copy digest computation concurrently on the worker's WebCrypto thread pool
          // before transferring `buf` ownership to the main thread.
          const copyForHash = buf.slice(0);
          const blockIdx = Math.floor(offset / blockSize);
          const p = digestBlockSha256(copyForHash)
            .then((digest) => {
              if (!job.cancelled) {
                blockDigests.push({ index: blockIdx, digest });
                self.postMessage({ type: 'block-digest', jobId, index: blockIdx, digest });
              }
            })
            .catch(() => {
              // Handled as missing digest on finalize
            })
            .finally(() => {
              inFlightHashes.delete(p);
            });
          inFlightHashes.add(p);
        } else if (hasher) {
          hasher.update(new Uint8Array(buf));
        }

        self.postMessage(
          { type: 'block', jobId, offset, buffer: buf },
          [buf],
        );
        offset = end;
      }

      if (inFlightHashes.size > 0) {
        await Promise.all(Array.from(inFlightHashes));
      }
      if (job.cancelled) return;

      const streamHex = hasher ? hasher.digestHex() : undefined;
      self.postMessage({
        type: 'done',
        jobId,
        blockDigests: canTree ? blockDigests : undefined,
        streamHex,
      });
    } catch (err) {
      if (!job.cancelled) {
        self.postMessage({
          type: 'error',
          jobId,
          error: err instanceof Error ? err.message : 'Sender worker read failed',
        });
      }
    } finally {
      jobs.delete(jobId);
    }
  }
};
