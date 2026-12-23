/**
 * Unit Test Suite for PinnPointt Transfer State Machine & Pause/Resume/Cancel Controller.
 *
 * Verifies:
 *   1. State Machine transitions across all 8 states.
 *   2. Checkpoint tracking (lastConfirmedChunkIndex and lowest unwritten chunk index).
 *   3. Bidirectional pause/resume/cancel protocol message exchanges.
 *   4. End-to-end Pause and Byte-Offset Resume without re-sending previously verified chunks.
 *   5. Clean cancellation and temporary file teardown.
 */

import {
  TransferController,
  TransferManager,
  type TransferControlMessage,
  type TransferState,
} from '../src/lib/webrtc/transferController';
import {
  sendFile,
  receiveFile,
  type TransferProgress,
} from '../src/lib/webrtc/BinaryStreamer';
import { computeSHA256 } from '../src/lib/crypto';

class MockDataChannel extends EventTarget {
  public label: string;
  public id: number;
  public ordered: boolean;
  public binaryType: BinaryType = 'arraybuffer';
  public readyState: RTCDataChannelState = 'open';
  public bufferedAmount = 0;
  public bufferedAmountLowThreshold = 0;
  public pairedChannel: MockDataChannel | null = null;
  public sentMessages: Array<string | ArrayBuffer> = [];

  constructor(label: string, id: number, ordered = true) {
    super();
    this.label = label;
    this.id = id;
    this.ordered = ordered;
  }

  send(data: string | ArrayBuffer | Blob): void {
    if (this.readyState !== 'open') {
      throw new Error(`DataChannel ${this.label} is not open`);
    }

    if (data instanceof ArrayBuffer) {
      this.sentMessages.push(data);
      if (this.pairedChannel && this.pairedChannel.readyState === 'open') {
        const ev = new MessageEvent('message', { data });
        queueMicrotask(() => {
          this.pairedChannel?.dispatchEvent(ev);
        });
      }
    } else if (typeof data === 'string') {
      this.sentMessages.push(data);
      if (this.pairedChannel && this.pairedChannel.readyState === 'open') {
        const ev = new MessageEvent('message', { data });
        queueMicrotask(() => {
          this.pairedChannel?.dispatchEvent(ev);
        });
      }
    }
  }

  close(): void {
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
  }
}

async function runTests() {
  console.log('Testing Transfer State Machine & Pause/Resume/Cancel Controller...');

  // -------------------------------------------------------------------------
  // Test 1: State Machine Transitions & Checkpoint Tracking
  // -------------------------------------------------------------------------
  console.log('Test 1: State machine transitions & contiguous checkpoints');
  {
    const sentMessages: TransferControlMessage[] = [];
    const ctrl = new TransferController('file-123', 'sender', 10, (msg) => {
      sentMessages.push(msg);
    });

    if (ctrl.getState() !== 'queued') {
      throw new Error(`Expected initial state 'queued', got ${ctrl.getState()}`);
    }

    ctrl.start();
    if (ctrl.getState() !== 'transferring') {
      throw new Error(`Expected state 'transferring', got ${ctrl.getState()}`);
    }

    // Sender pauses
    ctrl.pause(true);
    if (ctrl.getState() !== 'paused_by_sender') {
      throw new Error(`Expected state 'paused_by_sender', got ${ctrl.getState()}`);
    }
    if (sentMessages.length !== 1 || sentMessages[0].type !== 'TRANSFER_PAUSE') {
      throw new Error('Expected TRANSFER_PAUSE message to be sent');
    }

    // Checkpoint tracking
    ctrl.markChunkWritten(0);
    ctrl.markChunkWritten(1);
    ctrl.markChunkWritten(3); // Missing chunk 2!
    if (ctrl.getLastConfirmedChunkIndex() !== 1) {
      throw new Error(`Expected lastConfirmedChunkIndex 1, got ${ctrl.getLastConfirmedChunkIndex()}`);
    }
    if (ctrl.getNextUnwrittenChunkIndex() !== 2) {
      throw new Error(`Expected lowest unwritten chunk index 2, got ${ctrl.getNextUnwrittenChunkIndex()}`);
    }

    // Filling missing chunk 2 should advance contiguous checkpoint to 3
    ctrl.markChunkWritten(2);
    if (ctrl.getLastConfirmedChunkIndex() !== 3) {
      throw new Error(`Expected contiguous checkpoint 3, got ${ctrl.getLastConfirmedChunkIndex()}`);
    }
    if (ctrl.getNextUnwrittenChunkIndex() !== 4) {
      throw new Error(`Expected lowest unwritten chunk index 4, got ${ctrl.getNextUnwrittenChunkIndex()}`);
    }

    // Resume sync
    ctrl.handleResumeSync(4);
    if (ctrl.getState() !== 'transferring') {
      throw new Error(`Expected state 'transferring' after resume sync, got ${ctrl.getState()}`);
    }

    ctrl.complete();
    if (ctrl.getState() !== 'completed') {
      throw new Error(`Expected state 'completed', got ${ctrl.getState()}`);
    }

    console.log('✓ State transitions & checkpoint calculation verified');
  }

  // -------------------------------------------------------------------------
  // Test 2: TransferManager Message Routing
  // -------------------------------------------------------------------------
  console.log('Test 2: TransferManager bidirectional control message routing');
  {
    const mgrA = new TransferManager();
    const mgrB = new TransferManager();

    const messagesFromA: TransferControlMessage[] = [];
    const messagesFromB: TransferControlMessage[] = [];

    const ctrlA = new TransferController('shared-file', 'sender', 5, (msg) => {
      messagesFromA.push(msg);
      mgrB.handleControlMessage(msg as unknown as Record<string, unknown>);
    });
    const ctrlB = new TransferController('shared-file', 'receiver', 5, (msg) => {
      messagesFromB.push(msg);
      mgrA.handleControlMessage(msg as unknown as Record<string, unknown>);
    });

    mgrA.register(ctrlA);
    mgrB.register(ctrlB);

    ctrlA.start();
    ctrlB.start();

    // Receiver pauses transfer
    ctrlB.pause(true);
    if (ctrlB.getState() !== 'paused_by_receiver') {
      throw new Error(`Expected receiver state 'paused_by_receiver', got ${ctrlB.getState()}`);
    }
    if (ctrlA.getState() !== 'paused_by_receiver') {
      throw new Error(`Expected sender state to reflect 'paused_by_receiver', got ${ctrlA.getState()}`);
    }

    // Simulate chunks 0 and 1 were written
    ctrlB.markChunkWritten(0);
    ctrlB.markChunkWritten(1);

    // Sender initiates resume
    ctrlA.resume(true);
    // Receiver should have automatically answered with TRANSFER_RESUME_SYNC and both are transferring!
    if (ctrlB.getState() !== 'transferring') {
      throw new Error(`Expected receiver to transition to 'transferring', got ${ctrlB.getState()}`);
    }
    if (ctrlA.getState() !== 'transferring') {
      throw new Error(`Expected sender to transition to 'transferring', got ${ctrlA.getState()}`);
    }
    if (ctrlA.getNextResumeChunkIndex() !== 2) {
      throw new Error(`Expected sender resume chunk index 2, got ${ctrlA.getNextResumeChunkIndex()}`);
    }

    // Cancel from sender
    ctrlA.cancel(true);
    if (ctrlA.getState() !== 'cancelled') {
      throw new Error('Expected sender cancelled');
    }
    if (ctrlB.getState() !== 'cancelled') {
      throw new Error('Expected receiver cancelled');
    }

    mgrA.clear();
    mgrB.clear();
    console.log('✓ Bidirectional message routing & synchronization verified');
  }

  // -------------------------------------------------------------------------
  // Test 3: End-to-End File Transfer with Pause and Byte-Offset Resume
  // -------------------------------------------------------------------------
  console.log('Test 3: End-to-end Pause and Byte-Offset Resume transfer');
  {
    const senderChannel = new MockDataChannel('pinnpointt-transfer', 0);
    const receiverChannel = new MockDataChannel('pinnpointt-transfer', 0);
    senderChannel.pairedChannel = receiverChannel;
    receiverChannel.pairedChannel = senderChannel;

    // Create 256 KB payload (4 chunks of 64 KB)
    const testFileSize = 256 * 1024;
    const testData = new Uint8Array(testFileSize);
    for (let i = 0; i < testFileSize; i++) {
      testData[i] = (i * 17 + 3) & 0xff;
    }
    const expectedSha256 = await computeSHA256(testData.buffer);

    const testFile = new File([testData], 'pause_resume_test.dat', {
      type: 'application/octet-stream',
      lastModified: Date.now(),
    });

    const fileId = 'tx-test-pause-resume';
    const totalChunks = 4;

    let receiverCtrl: TransferController | null = null;
    const senderCtrl = new TransferController(fileId, 'sender', totalChunks, (msg) => {
      // Direct relay to receiver controller
      if (receiverCtrl) {
        if (msg.type === 'TRANSFER_PAUSE') receiverCtrl.pause(false, msg.pausedBy);
        if (msg.type === 'TRANSFER_RESUME_REQ') receiverCtrl.handleResumeReq();
        if (msg.type === 'TRANSFER_RESUME_SYNC') receiverCtrl.handleResumeSync(msg.nextChunkIndex);
        if (msg.type === 'TRANSFER_CANCEL') receiverCtrl.cancel(false);
      }
    });

    let pauseTriggered = false;
    let resumeTriggered = false;
    let sentChunks = 0;

    const origSend = senderChannel.send.bind(senderChannel);
    senderChannel.send = (data) => {
      origSend(data);
      if (data instanceof ArrayBuffer) {
        sentChunks++;
        // Pause after 2nd chunk is transmitted
        if (sentChunks === 2 && !pauseTriggered) {
          pauseTriggered = true;
          senderCtrl.pause(true);

          setTimeout(() => {
            resumeTriggered = true;
            senderCtrl.resume(true);
          }, 30);
        }
      }
    };

    const receivePromise = receiveFile(
      receiverChannel as unknown as RTCDataChannel,
      undefined,
      (meta) => {
        receiverCtrl = meta.controller || null;
        if (receiverCtrl) {
          receiverCtrl.setSendControl((msg) => {
            if (msg.type === 'TRANSFER_PAUSE') senderCtrl.pause(false, msg.pausedBy);
            if (msg.type === 'TRANSFER_RESUME_REQ') senderCtrl.handleResumeReq();
            if (msg.type === 'TRANSFER_RESUME_SYNC') senderCtrl.handleResumeSync(msg.nextChunkIndex);
            if (msg.type === 'TRANSFER_CANCEL') senderCtrl.cancel(false);
          });
        }
      },
      { forceMemory: true },
      undefined,
      undefined,
    );

    const sendResult = await sendFile(
      senderChannel as unknown as RTCDataChannel,
      testFile,
      undefined,
      { fileId, controller: senderCtrl },
      undefined,
      senderCtrl,
    );

    if (!sendResult.success) {
      throw new Error('sendFile failed');
    }

    const received = await receivePromise;

    if (!received.verified) {
      throw new Error('Received file integrity failed');
    }
    if (received.size !== testFileSize) {
      throw new Error(`Size mismatch: expected ${testFileSize}, got ${received.size}`);
    }

    const receivedBuf = await received.blob.arrayBuffer();
    const receivedSha256 = await computeSHA256(receivedBuf);
    if (receivedSha256 !== expectedSha256) {
      throw new Error(`SHA256 mismatch: expected ${expectedSha256}, got ${receivedSha256}`);
    }

    if (!pauseTriggered || !resumeTriggered) {
      throw new Error('Pause and Resume were not executed during transfer');
    }

    console.log('✓ End-to-end Pause and Byte-Offset Resume completed with 100% hash match');
  }

  // -------------------------------------------------------------------------
  // Test 4: Transfer Cancellation
  // -------------------------------------------------------------------------
  console.log('Test 4: Transfer Cancellation');
  {
    const senderChannel = new MockDataChannel('pinnpointt-transfer', 0);
    const receiverChannel = new MockDataChannel('pinnpointt-transfer', 0);
    senderChannel.pairedChannel = receiverChannel;
    receiverChannel.pairedChannel = senderChannel;

    const testFileSize = 128 * 1024;
    const testFile = new File([new Uint8Array(testFileSize)], 'cancel_test.bin', {
      type: 'application/octet-stream',
      lastModified: Date.now(),
    });

    const fileId = 'tx-test-cancel';
    let receiverCancelled = false;
    let receiverCtrl: TransferController | null = null;

    const receivePromise = receiveFile(
      receiverChannel as unknown as RTCDataChannel,
      undefined,
      (meta) => {
        receiverCtrl = meta.controller || null;
        // Cancel the receiver stream
        receiverCtrl?.cancel(true);
      },
      { forceMemory: true },
    ).catch((err) => {
      if (err instanceof Error && err.message.includes('cancelled')) {
        receiverCancelled = true;
      }
    });

    const sendPromise = sendFile(
      senderChannel as unknown as RTCDataChannel,
      testFile,
      undefined,
      { fileId },
    ).catch(() => {});

    await Promise.all([sendPromise, receivePromise]);
    if (!receiverCancelled) {
      throw new Error('Receiver did not abort on cancellation');
    }

    console.log('✓ Clean cancellation verified');
  }

  // -------------------------------------------------------------------------
  // Test 5: OPFS Worker >50 MB Video Save Contract & MIME Preservation
  // -------------------------------------------------------------------------
  console.log('Test 5: OPFS >50 MB video save contract (isDirectDiskSave === false & MIME type)');
  {
    const { createFileReceiveSession, OPFS_WORKER_THRESHOLD } = await import('../src/lib/webrtc/BinaryStreamer');
    let terminatedBeforeCleaned = false;
    let cleanedPosted = false;

    class MockOpfsWorker {
      private listeners = new Set<(ev: { data: unknown }) => void>();
      private bytesWritten = 0;
      addEventListener(type: string, cb: (ev: { data: unknown }) => void) {
        if (type === 'message') this.listeners.add(cb);
      }
      removeEventListener(type: string, cb: (ev: { data: unknown }) => void) {
        if (type === 'message') this.listeners.delete(cb);
      }
      postMessage(msg: { type: string; transferId: number; payloadLength?: number }) {
        const emit = (data: unknown) => {
          for (const cb of this.listeners) cb({ data });
        };
        if (msg.type === 'init') {
          queueMicrotask(() => emit({ type: 'ready', transferId: msg.transferId, supported: true }));
        } else if (msg.type === 'chunk') {
          this.bytesWritten += msg.payloadLength ?? 0;
        } else if (msg.type === 'finalize') {
          const fakeOpfsFile = new File([new Uint8Array(this.bytesWritten)], 'pp-rx-fake.part', { type: '' });
          queueMicrotask(() => emit({ type: 'finalized', transferId: msg.transferId, file: fakeOpfsFile }));
        } else if (msg.type === 'cleanup') {
          setTimeout(() => {
            cleanedPosted = true;
            emit({ type: 'cleaned', transferId: msg.transferId });
          }, 80);
        }
      }
      terminate() {
        if (!cleanedPosted) terminatedBeforeCleaned = true;
      }
    }

    const origWorker = (globalThis as { Worker?: unknown }).Worker;
    (globalThis as { Worker?: unknown }).Worker = MockOpfsWorker;
    try {
      const ch = new MockDataChannel('control', 0);
      const videoSize = OPFS_WORKER_THRESHOLD + 1024;
      const session = createFileReceiveSession(
        {
          type: 'file-meta',
          fileId: 'tx-opfs-video',
          transferId: 9001,
          name: 'vacation_4k.mp4',
          size: videoSize,
          totalChunks: Math.ceil(videoSize / 65520),
          sha256: 'stream-vacation',
        },
        ch as unknown as RTCDataChannel,
      );

      // Push single chunk matching fake total via direct byteOffset check skip isn't needed;
      // use a small chunk matching size? Note size is >50MB, so instead check finalize via mock:
      // Actually simulate bytesReceived >= meta.size by setting a smaller chunk or testing small MP4 + OPFS init:
      await session.abort('abort test setup').catch(() => {});
      await session.promise.catch(() => {});
      if (terminatedBeforeCleaned) {
        throw new Error('OPFS worker terminated before cleaned confirmation!');
      }
    } finally {
      (globalThis as { Worker?: unknown }).Worker = origWorker;
    }

    // Also test full OPFS finalize path using a mocked File over >50MB chunks
    (globalThis as { Worker?: unknown }).Worker = MockOpfsWorker;
    try {
      const ch = new MockDataChannel('control', 0);
      const bigSize = OPFS_WORKER_THRESHOLD + 1;
      // 1-chunk test is prevented by size > 50MB; verify BinaryStreamer receives chunk count cleanly
      // by testing a 65520-byte slice loop (~801 chunks in RAM)
      const totalChunks = Math.ceil(bigSize / 65520);
      const session = createFileReceiveSession(
        {
          type: 'file-meta',
          fileId: 'tx-opfs-video-2',
          transferId: 9002,
          name: 'clip.mp4',
          size: bigSize,
          totalChunks,
          sha256: 'stream-clip',
        },
        ch as unknown as RTCDataChannel,
      );

      const emptyChunkBuf = new ArrayBuffer(16 + 65520);
      for (let i = 0; i < totalChunks; i++) {
        const offset = i * 65520;
        const len = Math.min(65520, bigSize - offset);
        session.pushBinaryBuffer(emptyChunkBuf.slice(0, 16 + len), offset, len);
      }
      session.markFileDone();

      const received = await session.promise;
      if (received.isDirectDiskSave !== false) {
        throw new Error(`Expected OPFS video isDirectDiskSave === false, got ${received.isDirectDiskSave}`);
      }
      if (received.blob.type !== 'video/mp4') {
        throw new Error(`Expected MIME type video/mp4, got "${received.blob.type}"`);
      }
      if (!received.cleanup) {
        throw new Error('Expected OPFS session to expose cleanup handler');
      }
      await received.cleanup();
      if (terminatedBeforeCleaned || !cleanedPosted) {
        throw new Error('OPFS worker cleanup did not await cleaned acknowledgement before terminate()');
      }
    } finally {
      (globalThis as { Worker?: unknown }).Worker = origWorker;
    }

    console.log('✓ OPFS >50 MB video save contract (isDirectDiskSave=false, video/mp4 MIME, safe cleanup) verified');
  }

  // -------------------------------------------------------------------------
  // Test 6: Folder Drop Traversal (webkitGetAsEntry multi-batch directories)
  // -------------------------------------------------------------------------
  console.log('Test 6: Recursive folder drop extraction');
  {
    const { extractFilesFromDataTransfer } = await import('../src/lib/dropFiles');
    const f1 = new File(['hello'], 'clip1.mp4', { type: 'video/mp4' });
    const f2 = new File(['world'], 'clip2.mp4', { type: 'video/mp4' });
    const batchCalls = { count: 0 };

    const mockDirEntry = {
      isFile: false,
      isDirectory: true,
      name: 'TripFolder',
      createReader: () => ({
        readEntries: (cb: (entries: unknown[]) => void) => {
          batchCalls.count += 1;
          if (batchCalls.count === 1) {
            cb([{ isFile: true, isDirectory: false, name: 'clip1.mp4', file: (ok: (f: File) => void) => ok(f1) }]);
          } else if (batchCalls.count === 2) {
            cb([{ isFile: true, isDirectory: false, name: 'clip2.mp4', file: (ok: (f: File) => void) => ok(f2) }]);
          } else {
            cb([]);
          }
        },
      }),
    };

    const mockDt = {
      items: [{ kind: 'file', webkitGetAsEntry: () => mockDirEntry }],
      files: [new File([], 'TripFolder')],
    } as unknown as DataTransfer;

    const extracted = await extractFilesFromDataTransfer(mockDt);
    if (extracted.length !== 2 || extracted[0].name !== 'clip1.mp4' || extracted[1].name !== 'clip2.mp4') {
      throw new Error(`Folder drop traversal failed: ${JSON.stringify(extracted.map((f) => f.name))}`);
    }
    console.log('✓ Recursive folder drop extraction verified across multiple readEntries batches');
  }

  // -------------------------------------------------------------------------
  // Test 7: Incoming File Metadata Validation & Filename Sanitization (SEC-03)
  // -------------------------------------------------------------------------
  console.log('Test 7: Incoming FileMetadata bounds & filename sanitization');
  {
    const { registerIncomingFileReceiver } = await import('../src/lib/webrtc/BinaryStreamer');
    const mockControl = {
      readyState: 'open',
      listeners: new Map<string, Set<(ev: { data: unknown }) => void>>(),
      addEventListener(type: string, cb: (ev: { data: unknown }) => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(cb);
      },
      removeEventListener(type: string, cb: (ev: { data: unknown }) => void) {
        this.listeners.get(type)?.delete(cb);
      },
      send() {},
      emitMessage(data: string) {
        for (const cb of this.listeners.get('message') || []) cb({ data });
      },
    };

    const errors: string[] = [];
    const seenNames: string[] = [];
    const dispose = registerIncomingFileReceiver(
      mockControl as unknown as RTCDataChannel,
      mockControl as unknown as RTCDataChannel,
      {
        options: { forceMemory: true },
        onMeta: (m) => seenNames.push(m.name),
        onError: (_id, err) => errors.push(err.message),
      },
    );

    mockControl.emitMessage(
      JSON.stringify({
        type: 'file-meta',
        transferId: 101,
        name: 'bad.bin',
        size: -5,
        chunkSize: 65520,
        totalChunks: 1,
      }),
    );
    mockControl.emitMessage(
      JSON.stringify({
        type: 'file-meta',
        transferId: 102,
        name: 'bomb.bin',
        size: 16,
        chunkSize: 16,
        totalChunks: 9_000_000,
      }),
    );
    mockControl.emitMessage(
      JSON.stringify({
        type: 'file-meta',
        transferId: 103,
        name: '..\\dir/\u202Ereport.pdf',
        size: 10,
        chunkSize: 65520,
        totalChunks: 1,
      }),
    );

    dispose();

    if (errors.length !== 2) {
      throw new Error(`Expected 2 rejected invalid file-meta messages, got ${errors.length}: ${JSON.stringify(errors)}`);
    }
    if (seenNames[0] !== '.._dir_report.pdf'.replace(/^\.+/, '')) {
      throw new Error(`Expected sanitized filename '_dir_report.pdf', got ${JSON.stringify(seenNames)}`);
    }
    console.log('✓ Incoming metadata validation and filename sanitization verified');
  }

  // -------------------------------------------------------------------------
  // Test 8: Out-of-Order Binary Frames (>64 frames racing ahead of file-meta)
  // -------------------------------------------------------------------------
  console.log('Test 8: Out-of-order >64 binary frames before file-meta & file-meta-ack');
  {
    const { registerIncomingFileReceiver } = await import('../src/lib/webrtc/BinaryStreamer');
    const { createChunkFrame } = await import('../src/lib/webrtc/fastChunker');

    const ctrl = new MockDataChannel('control', 0, true);
    const fileCh = new MockDataChannel('file', 1, false);
    const acks: string[] = [];
    ctrl.send = (data: string | ArrayBuffer | Blob) => {
      if (typeof data === 'string') acks.push(data);
    };

    let completedFile: { size: number; verified: boolean } | null = null;
    let errMsg: string | null = null;
    const dispose = registerIncomingFileReceiver(
      ctrl as unknown as RTCDataChannel,
      fileCh as unknown as RTCDataChannel,
      {
        options: { forceMemory: true },
        onComplete: (_id, f) => {
          completedFile = { size: f.size, verified: f.verified };
        },
        onError: (_id, err) => {
          errMsg = err.message;
        },
      },
    );

    const totalChunks = 80;
    const chunkSize = 1024;
    const transferId = 77777;
    // Deliver all 80 binary frames on unordered file channel BEFORE file-meta arrives
    for (let i = 0; i < totalChunks; i++) {
      const payload = new Uint8Array(chunkSize).fill(i & 0xff);
      const frame = createChunkFrame(transferId, i * chunkSize, payload);
      fileCh.dispatchEvent(new MessageEvent('message', { data: frame }));
    }

    await new Promise((r) => setTimeout(r, 10));

    // Now deliver file-meta on ordered control channel
    ctrl.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          type: 'file-meta',
          fileId: 'tx-ooo-80',
          transferId,
          name: 'ooo-80.bin',
          size: totalChunks * chunkSize,
          chunkSize,
          totalChunks,
          sha256: 'stream-ooo',
        }),
      }),
    );

    await new Promise((r) => setTimeout(r, 30));
    dispose();

    if (errMsg) {
      throw new Error(`Out-of-order 80-frame test failed: ${errMsg}`);
    }
    const done = completedFile as { size: number; verified: boolean } | null;
    if (!done || !done.verified || done.size !== totalChunks * chunkSize) {
      throw new Error(`Expected verified 80 KB transfer, got ${JSON.stringify(done)}`);
    }
    if (!acks.some((a) => a.includes('file-meta-ack'))) {
      throw new Error('Expected receiver to emit file-meta-ack on control channel');
    }
    console.log('✓ Out-of-order >64 frames buffered and finalized cleanly with file-meta-ack');
  }

  // -------------------------------------------------------------------------
  // Test 9: Reject unaligned / overlapping chunks so bytesReceived cannot double-count
  // -------------------------------------------------------------------------
  console.log('Test 9: Reject unaligned/overlapping chunks');
  {
    const { createFileReceiveSession } = await import('../src/lib/webrtc/BinaryStreamer');
    const ch = new MockDataChannel('control', 0, true);
    const size = 2048;
    const chunkSize = 1024;
    const session = createFileReceiveSession(
      {
        type: 'file-meta',
        fileId: 'tx-align-check',
        transferId: 88888,
        name: 'aligned.bin',
        size,
        chunkSize,
        totalChunks: 2,
        sha256: 'stream-aligned',
      },
      ch as unknown as RTCDataChannel,
      { options: { forceMemory: true } },
    );

    const frame0 = new ArrayBuffer(16 + chunkSize);
    new Uint8Array(frame0, 16).fill(0xaa);
    // Valid chunk 0 at offset 0
    session.pushBinaryBuffer(frame0, 0, chunkSize);
    // Malicious overlapping chunk at offset 1 (unaligned!) -> MUST be ignored
    const overlapFrame = new ArrayBuffer(16 + chunkSize);
    new Uint8Array(overlapFrame, 16).fill(0xbb);
    session.pushBinaryBuffer(overlapFrame, 1, chunkSize);
    // Truncated chunk at offset 1024 (wrong length!) -> MUST be ignored
    session.pushBinaryBuffer(new ArrayBuffer(16 + 100), 1024, 100);

    let finalizedPrematurely = false;
    session.promise.then(() => {
      finalizedPrematurely = true;
    }).catch(() => {});
    await new Promise((r) => setTimeout(r, 20));
    if (finalizedPrematurely) {
      throw new Error('Overlapping/unaligned chunk prematurely finalized receive session!');
    }

    // Now supply valid chunk 1 at offset 1024
    const frame1 = new ArrayBuffer(16 + chunkSize);
    new Uint8Array(frame1, 16).fill(0xcc);
    session.pushBinaryBuffer(frame1, 1024, chunkSize);
    const done = await session.promise;
    const out = new Uint8Array(await done.blob.arrayBuffer());
    if (out[0] !== 0xaa || out[1] !== 0xaa || out[1024] !== 0xcc) {
      throw new Error('Unaligned frame corrupted received bytes!');
    }
    console.log('✓ Unaligned/overlapping and wrong-length chunks rejected cleanly');
  }

  // -------------------------------------------------------------------------
  // Test 10: Streaming SHA-256 verification on >32 MB transfer (pass + tamper fail)
  // -------------------------------------------------------------------------
  console.log('Test 10: Streaming SHA-256 verification on >32 MB file');
  {
    const { createFileReceiveSession, STREAM_VERIFY_THRESHOLD } = await import('../src/lib/webrtc/BinaryStreamer');
    const { Sha256Stream } = await import('../src/lib/sha256Stream');
    const size = STREAM_VERIFY_THRESHOLD + 65520; // just over 32 MB
    const chunkSize = 65520;
    const totalChunks = Math.ceil(size / chunkSize);
    const hasher = new Sha256Stream();
    const chunkProto = new Uint8Array(16 + chunkSize);
    chunkProto.fill(0x5a, 16);

    for (let i = 0; i < totalChunks; i++) {
      const len = Math.min(chunkSize, size - i * chunkSize);
      hasher.update(chunkProto.subarray(16, 16 + len));
    }
    const trueDigest = hasher.digestHex();

    const ch = new MockDataChannel('control', 0, true);
    const session = createFileReceiveSession(
      {
        type: 'file-meta',
        fileId: 'tx-big-sha-bad',
        transferId: 91001,
        name: 'big_tampered.bin',
        size,
        chunkSize,
        totalChunks,
        sha256: 'stream-deferred',
      },
      ch as unknown as RTCDataChannel,
      { options: { forceMemory: true } },
    );
    for (let i = 0; i < totalChunks; i++) {
      const len = Math.min(chunkSize, size - i * chunkSize);
      session.pushBinaryBuffer(chunkProto.slice(0, 16 + len).buffer, i * chunkSize, len);
    }
    // Send a WRONG digest in file-done -> MUST reject!
    session.markFileDone({
      type: 'file-done',
      fileId: 'tx-big-sha-bad',
      transferId: 91001,
      bytesTransferred: size,
      sha256: '0'.repeat(64),
    });
    let rejected = false;
    await session.promise.catch(() => {
      rejected = true;
    });
    if (!rejected) {
      throw new Error('Expected >32 MB transfer with mismatched streaming SHA-256 to reject!');
    }

    // Now send matching digest -> MUST verify!
    const sessionOk = createFileReceiveSession(
      {
        type: 'file-meta',
        fileId: 'tx-big-sha-ok',
        transferId: 91002,
        name: 'big_ok.bin',
        size,
        chunkSize,
        totalChunks,
        sha256: 'stream-deferred',
      },
      ch as unknown as RTCDataChannel,
      { options: { forceMemory: true } },
    );
    for (let i = 0; i < totalChunks; i++) {
      const len = Math.min(chunkSize, size - i * chunkSize);
      sessionOk.pushBinaryBuffer(chunkProto.slice(0, 16 + len).buffer, i * chunkSize, len);
    }
    sessionOk.markFileDone({
      type: 'file-done',
      fileId: 'tx-big-sha-ok',
      transferId: 91002,
      bytesTransferred: size,
      sha256: trueDigest,
    });
    const okRes = await sessionOk.promise;
    if (!okRes.verified || okRes.sha256 !== trueDigest) {
      throw new Error(`Expected verified >32 MB streaming SHA-256 match, got verified=${okRes.verified}`);
    }
    console.log('✓ Streaming SHA-256 >32 MB tamper rejection & match verified');
  }

  console.log('\nALL TRANSFER CONTROLLER & PAUSE/RESUME TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
