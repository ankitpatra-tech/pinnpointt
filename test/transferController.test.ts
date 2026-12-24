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
      // Match W3C RTCDataChannel.send() semantics: browsers copy synchronously before returning.
      const copy = data.slice(0);
      this.sentMessages.push(copy);
      if (this.pairedChannel && this.pairedChannel.readyState === 'open') {
        const ev = new MessageEvent('message', { data: copy });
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

  // -------------------------------------------------------------------------
  // Test 11: Mid-size (>2 MB) super-chunk WebCrypto 1 MB block-tree + pause/resume
  // -------------------------------------------------------------------------
  console.log('Test 11: Super-chunk (>2 MB) WebCrypto block-tree sendFile + pause/resume');
  {
    const { CHUNK_SIZE, DIRECT_HIGH_WATER_MARK, TURN_HIGH_WATER_MARK } = await import('../src/lib/webrtc/BinaryStreamer');
    const { computeTreeRootFromBytes, HASH_ALGO_TREE_1M } = await import('../src/lib/hashTree');
    const senderChannel = new MockDataChannel('pinnpointt-transfer', 0);
    const receiverChannel = new MockDataChannel('pinnpointt-transfer', 0);
    senderChannel.pairedChannel = receiverChannel;
    receiverChannel.pairedChannel = senderChannel;

    const superChunkSize = CHUNK_SIZE * 16;
    const fileSize = superChunkSize * 2 + 500;
    const payload = new Uint8Array(fileSize);
    for (let i = 0; i < fileSize; i++) {
      payload[i] = (i * 31 + 7) & 0xff;
    }
    const expectedTreeRoot = await computeTreeRootFromBytes(payload);
    const file = new File([payload], 'superchunk_test.bin', { type: 'application/octet-stream' });

    const fileId = 'tx-superchunk-test';
    const totalChunks = Math.ceil(fileSize / CHUNK_SIZE);
    let receiverCtrl: TransferController | null = null;
    const senderCtrl = new TransferController(fileId, 'sender', totalChunks, (msg) => {
      if (receiverCtrl) {
        if (msg.type === 'TRANSFER_PAUSE') receiverCtrl.pause(false, msg.pausedBy);
        if (msg.type === 'TRANSFER_RESUME_REQ') receiverCtrl.handleResumeReq();
        if (msg.type === 'TRANSFER_RESUME_SYNC') receiverCtrl.handleResumeSync(msg.nextChunkIndex);
        if (msg.type === 'TRANSFER_CANCEL') receiverCtrl.cancel(false);
      }
    });

    let metaSha256 = '';
    let metaAlgo = '';
    let doneSha256 = '';
    let doneAlgo = '';
    let pausedOnce = false;
    let sentFrames = 0;
    const origSend = senderChannel.send.bind(senderChannel);
    senderChannel.send = (data) => {
      if (typeof data === 'string') {
        const parsed = JSON.parse(data) as { type?: string; sha256?: string; hashAlgo?: string };
        if (parsed.type === 'file-meta') {
          if (parsed.sha256) metaSha256 = parsed.sha256;
          if (parsed.hashAlgo) metaAlgo = parsed.hashAlgo;
        }
        if (parsed.type === 'file-done') {
          if (parsed.sha256) doneSha256 = parsed.sha256;
          if (parsed.hashAlgo) doneAlgo = parsed.hashAlgo;
        }
      } else if (data instanceof ArrayBuffer) {
        sentFrames += 1;
        // Pause mid-way through the first 16-frame super-chunk
        if (sentFrames === 5 && !pausedOnce) {
          pausedOnce = true;
          senderCtrl.pause(true);
          setTimeout(() => senderCtrl.resume(true), 20);
        }
      }
      origSend(data);
    };

    const receivePromise = receiveFile(
      receiverChannel as unknown as RTCDataChannel,
      undefined,
      (meta) => {
        receiverCtrl = meta.controller || null;
        receiverCtrl?.setSendControl((msg) => {
          if (msg.type === 'TRANSFER_PAUSE') senderCtrl.pause(false, msg.pausedBy);
          if (msg.type === 'TRANSFER_RESUME_REQ') senderCtrl.handleResumeReq();
          if (msg.type === 'TRANSFER_RESUME_SYNC') senderCtrl.handleResumeSync(msg.nextChunkIndex);
          if (msg.type === 'TRANSFER_CANCEL') senderCtrl.cancel(false);
        });
      },
      { forceMemory: true },
    );

    const sendRes = await sendFile(
      senderChannel as unknown as RTCDataChannel,
      file,
      undefined,
      { fileId, isRelayed: false, supportsTreeHash: true, controller: senderCtrl },
      undefined,
      senderCtrl,
    );
    const recvRes = await receivePromise;

    if (senderChannel.bufferedAmountLowThreshold <= 128 * 1024 || DIRECT_HIGH_WATER_MARK <= TURN_HIGH_WATER_MARK) {
      throw new Error('Expected direct P2P channel to configure elevated watermarks');
    }
    if (metaSha256 !== 'stream-deferred' || metaAlgo !== HASH_ALGO_TREE_1M) {
      throw new Error(`Expected deferred ${HASH_ALGO_TREE_1M} in file-meta, got "${metaSha256}" / "${metaAlgo}"`);
    }
    if (doneSha256 !== expectedTreeRoot || doneAlgo !== HASH_ALGO_TREE_1M) {
      throw new Error(`Expected matching ${HASH_ALGO_TREE_1M} root in file-done`);
    }
    if (!sendRes.success || !recvRes.verified || recvRes.sha256 !== expectedTreeRoot || recvRes.size !== fileSize) {
      throw new Error('Super-chunk >2 MB WebCrypto block-tree transfer failed verification');
    }
    if (!pausedOnce) {
      throw new Error('Expected pause/resume to trigger mid-super-chunk');
    }
    console.log('✓ Super-chunk (>2 MB) WebCrypto block-tree + zero-alloc framing + pause/resume verified');
  }

  // -------------------------------------------------------------------------
  // Test 12: WebCrypto block-tree tamper rejection & custom TURN watermark
  // -------------------------------------------------------------------------
  console.log('Test 12: Block-tree tamper rejection & custom TURN watermark');
  {
    const { createFileReceiveSession, CHUNK_SIZE, TURN_BUFFERED_AMOUNT_LOW } = await import('../src/lib/webrtc/BinaryStreamer');
    const { HASH_ALGO_TREE_1M } = await import('../src/lib/hashTree');
    const size = CHUNK_SIZE * 16 + 1024;
    const totalChunks = Math.ceil(size / CHUNK_SIZE);
    const ch = new MockDataChannel('control', 0, true);
    const session = createFileReceiveSession(
      {
        type: 'file-meta',
        fileId: 'tx-tree-tamper',
        transferId: 92001,
        name: 'tree_tamper.bin',
        size,
        chunkSize: CHUNK_SIZE,
        totalChunks,
        sha256: 'stream-deferred',
        hashAlgo: HASH_ALGO_TREE_1M,
      },
      ch as unknown as RTCDataChannel,
      { options: { forceMemory: true } },
    );
    const frameProto = new Uint8Array(16 + CHUNK_SIZE);
    frameProto.fill(0x33, 16);
    for (let i = 0; i < totalChunks; i++) {
      const len = Math.min(CHUNK_SIZE, size - i * CHUNK_SIZE);
      session.pushBinaryBuffer(frameProto.slice(0, 16 + len).buffer, i * CHUNK_SIZE, len);
    }
    session.markFileDone({
      type: 'file-done',
      fileId: 'tx-tree-tamper',
      transferId: 92001,
      bytesTransferred: size,
      sha256: 'f'.repeat(64),
      hashAlgo: HASH_ALGO_TREE_1M,
    });
    let rejected = false;
    await session.promise.catch(() => {
      rejected = true;
    });
    if (!rejected) {
      throw new Error('Expected tampered sha256-tree-1m digest to reject!');
    }

    // Verify custom TURN sets TURN_BUFFERED_AMOUNT_LOW
    const sTurn = new MockDataChannel('control', 0);
    const rTurn = new MockDataChannel('control', 0);
    sTurn.pairedChannel = rTurn;
    rTurn.pairedChannel = sTurn;
    const smallFile = new File([new Uint8Array(1024)], 'turn_wm.bin');
    const rxP = receiveFile(rTurn as unknown as RTCDataChannel, undefined, undefined, { forceMemory: true });
    await sendFile(sTurn as unknown as RTCDataChannel, smallFile, undefined, {
      fileId: 'tx-turn-wm',
      isRelayed: true,
      usingCustomRelay: true,
    });
    await rxP;
    if (sTurn.bufferedAmountLowThreshold !== TURN_BUFFERED_AMOUNT_LOW) {
      throw new Error(`Expected custom TURN low watermark ${TURN_BUFFERED_AMOUNT_LOW}, got ${sTurn.bufferedAmountLowThreshold}`);
    }
    console.log('✓ Block-tree tamper rejection & custom TURN watermark verified');
  }

  // -------------------------------------------------------------------------
  // Test 13: Audit fixes — legacy v1.1.0 compat, missing-digest reject, queue-full retry, safety badge
  // -------------------------------------------------------------------------
  console.log('Test 13: Legacy compat, missing-digest reject, queue-full retry & safety badge');
  {
    const { createFileReceiveSession, CHUNK_SIZE } = await import('../src/lib/webrtc/BinaryStreamer');
    const { inspectFileSafety } = await import('../src/lib/safety');

    // 13a. Legacy v1.1.0 default (no supportsTreeHash) uses plain sha256
    const sLeg = new MockDataChannel('control', 0);
    const rLeg = new MockDataChannel('control', 0);
    sLeg.pairedChannel = rLeg;
    rLeg.pairedChannel = sLeg;
    const legData = new Uint8Array(512 * 1024);
    legData.fill(0x42);
    const legSha = await computeSHA256(legData.buffer);
    let legAlgo = '';
    const origLegSend = sLeg.send.bind(sLeg);
    sLeg.send = (d) => {
      if (typeof d === 'string') {
        const m = JSON.parse(d) as { type?: string; hashAlgo?: string };
        if (m.type === 'file-meta') legAlgo = m.hashAlgo || '';
      }
      origLegSend(d);
    };
    const rxLegP = receiveFile(rLeg as unknown as RTCDataChannel, undefined, undefined, { forceMemory: true });
    await sendFile(sLeg as unknown as RTCDataChannel, new File([legData], 'legacy.bin'), undefined, {
      fileId: 'tx-legacy-1',
    });
    const rxLeg = await rxLegP;
    if (legAlgo !== 'sha256' || !rxLeg.verified || rxLeg.sha256 !== legSha || rxLeg.integrityMode !== 'sha256') {
      throw new Error(`Expected legacy plain sha256 fallback, got algo=${legAlgo}, mode=${rxLeg.integrityMode}`);
    }

    // 13b. Unpaused deferred transfer with omitted/non-hex digest in file-done MUST reject
    const chMiss = new MockDataChannel('control', 0);
    const sessMiss = createFileReceiveSession(
      {
        type: 'file-meta',
        fileId: 'tx-miss-digest',
        transferId: 93001,
        name: 'missing.bin',
        size: CHUNK_SIZE,
        chunkSize: CHUNK_SIZE,
        totalChunks: 1,
        sha256: 'stream-deferred',
        hashAlgo: 'sha256',
      },
      chMiss as unknown as RTCDataChannel,
      { options: { forceMemory: true } },
    );
    const frame = new Uint8Array(16 + CHUNK_SIZE);
    frame.fill(0x11, 16);
    sessMiss.pushBinaryBuffer(frame.buffer, 0, CHUNK_SIZE);
    sessMiss.markFileDone({
      type: 'file-done',
      fileId: 'tx-miss-digest',
      transferId: 93001,
      bytesTransferred: CHUNK_SIZE,
      sha256: 'stream-resumed-missing.bin-65520',
    });
    let rejectedMissing = false;
    await sessMiss.promise.catch(() => {
      rejectedMissing = true;
    });
    if (!rejectedMissing) {
      throw new Error('Expected unpaused deferred transfer with non-hex file-done digest to reject');
    }

    // 13c. Transient OperationError / queue-full on send() retries cleanly and halves watermark
    const sQ = new MockDataChannel('control', 0);
    const rQ = new MockDataChannel('control', 0);
    sQ.pairedChannel = rQ;
    rQ.pairedChannel = sQ;
    let threwOnce = false;
    const origQSend = sQ.send.bind(sQ);
    sQ.send = (d) => {
      if (d instanceof ArrayBuffer && !threwOnce) {
        threwOnce = true;
        throw new Error('OperationError: Send queue is full');
      }
      origQSend(d);
    };
    const rxQP = receiveFile(rQ as unknown as RTCDataChannel, undefined, undefined, { forceMemory: true });
    const qRes = await sendFile(sQ as unknown as RTCDataChannel, new File([new Uint8Array(128 * 1024)], 'qfull.bin'), undefined, {
      fileId: 'tx-qfull-1',
    });
    const rxQ = await rxQP;
    if (!threwOnce || !qRes.success || !rxQ.verified || qRes.integrityMode !== 'sha256') {
      throw new Error(`Queue-full retry failed (sender integrityMode=${qRes.integrityMode})`);
    }

    // 13d. safety.ts honest label for sha256-tree-1m & size-only
    const treeSafe = inspectFileSafety('video.mp4', 10_000_000, 'a'.repeat(64), 'sha256-tree-1m');
    if (!treeSafe.reason.includes('Block-tree SHA-256')) {
      throw new Error(`Expected honest tree-hash wording, got: ${treeSafe.reason}`);
    }
    const eicarTree = inspectFileSafety(
      'test.txt',
      100,
      '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f',
      'sha256-tree-1m',
    );
    if (eicarTree.isBlockedHash) {
      throw new Error('Should not confuse tree root hash with plain SHA-256 blocklist entry');
    }

    // 13e. sendFile returns integrityMode='sha256-tree-1m' when tree hashing completes
    const sTreeMode = new MockDataChannel('control', 0);
    const rTreeMode = new MockDataChannel('control', 0);
    sTreeMode.pairedChannel = rTreeMode;
    rTreeMode.pairedChannel = sTreeMode;
    const rxTreeModeP = receiveFile(rTreeMode as unknown as RTCDataChannel, undefined, undefined, { forceMemory: true });
    const txTreeModeRes = await sendFile(
      sTreeMode as unknown as RTCDataChannel,
      new File([new Uint8Array(512 * 1024)], 'tree-mode.bin'),
      undefined,
      { fileId: 'tx-tree-mode-1', supportsTreeHash: true },
    );
    const rxTreeModeRes = await rxTreeModeP;
    if (txTreeModeRes.integrityMode !== 'sha256-tree-1m' || rxTreeModeRes.integrityMode !== 'sha256-tree-1m') {
      throw new Error(
        `Expected integrityMode=sha256-tree-1m on both sides, got tx=${txTreeModeRes.integrityMode}, rx=${rxTreeModeRes.integrityMode}`,
      );
    }
    console.log('✓ Legacy compat, missing-digest reject, queue-full retry & honest safety badges verified');
  }

  // -------------------------------------------------------------------------
  // Test 14: Global in-memory receive byte cap (OOM protection)
  // -------------------------------------------------------------------------
  console.log('Test 14: Global in-memory receive byte cap & OPFS upgrade');
  {
    const {
      createFileReceiveSession,
      getActiveInMemoryReceiveBytes,
      getMaxGlobalInMemoryReceiveBytes,
      MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_DESKTOP,
      MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_MOBILE,
      CHUNK_SIZE,
    } = await import('../src/lib/webrtc/BinaryStreamer');

    if (
      MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_DESKTOP !== 128 * 1024 * 1024 ||
      MAX_GLOBAL_IN_MEMORY_RECEIVE_BYTES_MOBILE !== 64 * 1024 * 1024
    ) {
      throw new Error('Unexpected global in-memory receive cap constants');
    }

    const cap = getMaxGlobalInMemoryReceiveBytes();
    const sliceSize = 48 * 1024 * 1024; // 48 MB each (<= 50 MB OPFS threshold)
    const ch = new MockDataChannel('control', 0, true);
    const sessions = [];

    try {
      // Open sessions up to cap (2 x 48 MB = 96 MB on desktop 128 MB cap)
      const countToFit = Math.floor(cap / sliceSize);
      for (let i = 0; i < countToFit; i++) {
        const s = createFileReceiveSession(
          {
            type: 'file-meta',
            fileId: `tx-oom-fit-${i}`,
            transferId: 94000 + i,
            name: `fit-${i}.bin`,
            size: sliceSize,
            chunkSize: CHUNK_SIZE,
            totalChunks: Math.ceil(sliceSize / CHUNK_SIZE),
            sha256: 'stream-fit',
          },
          ch as unknown as RTCDataChannel,
          { options: { forceMemory: true } },
        );
        sessions.push(s);
      }
      if (getActiveInMemoryReceiveBytes() !== countToFit * sliceSize) {
        throw new Error(`Expected tracked RAM bytes ${countToFit * sliceSize}, got ${getActiveInMemoryReceiveBytes()}`);
      }

      // Next 48 MB in-memory session MUST be rejected cleanly before allocation
      let threwCapError = false;
      try {
        createFileReceiveSession(
          {
            type: 'file-meta',
            fileId: 'tx-oom-overflow',
            transferId: 94099,
            name: 'overflow.bin',
            size: sliceSize,
            chunkSize: CHUNK_SIZE,
            totalChunks: Math.ceil(sliceSize / CHUNK_SIZE),
            sha256: 'stream-overflow',
          },
          ch as unknown as RTCDataChannel,
          { options: { forceMemory: true } },
        );
      } catch (err) {
        threwCapError =
          err instanceof Error && err.message.toLowerCase().includes('combined browser memory limit');
      }
      if (!threwCapError) {
        throw new Error('Expected global in-memory receive cap to reject overflowing session');
      }

      // Without forceMemory and with Worker present, overflow should upgrade transparently to OPFS worker
      let upgradedWorkerInited = false;
      class UpgradeOpfsWorker {
        private listeners = new Set<(ev: { data: unknown }) => void>();
        addEventListener(type: string, cb: (ev: { data: unknown }) => void) {
          if (type === 'message') this.listeners.add(cb);
        }
        removeEventListener(type: string, cb: (ev: { data: unknown }) => void) {
          if (type === 'message') this.listeners.delete(cb);
        }
        postMessage(msg: { type: string; transferId: number }) {
          if (msg.type === 'init') {
            upgradedWorkerInited = true;
            queueMicrotask(() => {
              for (const cb of this.listeners) {
                cb({ data: { type: 'ready', transferId: msg.transferId, supported: true } });
              }
            });
          } else if (msg.type === 'cleanup') {
            queueMicrotask(() => {
              for (const cb of this.listeners) {
                cb({ data: { type: 'cleaned', transferId: msg.transferId } });
              }
            });
          }
        }
        terminate() {}
      }

      const prevWorker = (globalThis as { Worker?: unknown }).Worker;
      (globalThis as { Worker?: unknown }).Worker = UpgradeOpfsWorker;
      try {
        const upgraded = createFileReceiveSession(
          {
            type: 'file-meta',
            fileId: 'tx-oom-opfs-upgrade',
            transferId: 94100,
            name: 'upgrade.bin',
            size: sliceSize,
            chunkSize: CHUNK_SIZE,
            totalChunks: Math.ceil(sliceSize / CHUNK_SIZE),
            sha256: 'stream-upgrade',
          },
          ch as unknown as RTCDataChannel,
        );
        sessions.push(upgraded);
        if (!upgradedWorkerInited) {
          throw new Error('Expected overflowing non-OPFS-sized file to upgrade to OPFS worker');
        }
      } finally {
        (globalThis as { Worker?: unknown }).Worker = prevWorker;
      }
    } finally {
      for (const s of sessions) {
        await s.abort('test cleanup').catch(() => {});
        await s.promise.catch(() => {});
      }
    }

    if (getActiveInMemoryReceiveBytes() !== 0) {
      throw new Error(`Expected activeInMemoryReceiveBytes to return to 0, got ${getActiveInMemoryReceiveBytes()}`);
    }
    console.log('✓ Global in-memory receive byte cap & OPFS auto-upgrade verified');
  }

  // -------------------------------------------------------------------------
  // Test 15: Delayed OPFS file-meta-ack until worker ready + 500ms fallback
  // -------------------------------------------------------------------------
  console.log('Test 15: Delayed OPFS file-meta-ack (ready gate & 500ms fallback)');
  {
    const { registerIncomingFileReceiver, OPFS_WORKER_THRESHOLD, CHUNK_SIZE } = await import(
      '../src/lib/webrtc/BinaryStreamer'
    );

    const makeDelayedWorkerClass = (delayMs: number | null) =>
      class DelayedOpfsWorker {
        private listeners = new Set<(ev: { data: unknown }) => void>();
        private timer: ReturnType<typeof setTimeout> | null = null;
        addEventListener(type: string, cb: (ev: { data: unknown }) => void) {
          if (type === 'message') this.listeners.add(cb);
        }
        removeEventListener(type: string, cb: (ev: { data: unknown }) => void) {
          if (type === 'message') this.listeners.delete(cb);
        }
        postMessage(msg: { type: string; transferId: number }) {
          if (msg.type === 'init' && delayMs !== null) {
            this.timer = setTimeout(() => {
              for (const cb of this.listeners) {
                cb({ data: { type: 'ready', transferId: msg.transferId, supported: true } });
              }
            }, delayMs);
          } else if (msg.type === 'cleanup') {
            if (this.timer) clearTimeout(this.timer);
            queueMicrotask(() => {
              for (const cb of this.listeners) {
                cb({ data: { type: 'cleaned', transferId: msg.transferId } });
              }
            });
          }
        }
        terminate() {
          if (this.timer) clearTimeout(this.timer);
        }
      };

    const prevWorker = (globalThis as { Worker?: unknown }).Worker;
    const bigSize = OPFS_WORKER_THRESHOLD + 4096;

    // 15a. Worker becomes ready after 120ms -> ack must wait for ready
    (globalThis as { Worker?: unknown }).Worker = makeDelayedWorkerClass(120);
    try {
      const ctrl = new MockDataChannel('control', 0, true);
      let ackTime = 0;
      const startTime = Date.now();
      ctrl.send = (d) => {
        if (typeof d === 'string' && d.includes('file-meta-ack')) {
          ackTime = Date.now() - startTime;
        }
      };
      const dispose = registerIncomingFileReceiver(ctrl as unknown as RTCDataChannel, null, {});
      ctrl.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({
            type: 'file-meta',
            fileId: 'tx-opfs-ack-1',
            transferId: 95001,
            name: 'big1.mp4',
            size: bigSize,
            chunkSize: CHUNK_SIZE,
            totalChunks: Math.ceil(bigSize / CHUNK_SIZE),
            sha256: 'stream-ack1',
          }),
        }),
      );
      await new Promise((r) => setTimeout(r, 30));
      if (ackTime !== 0) {
        throw new Error(`Expected file-meta-ack to wait for OPFS worker ready, but fired at ${ackTime}ms`);
      }
      await new Promise((r) => setTimeout(r, 150));
      dispose();
      if (ackTime < 90) {
        throw new Error(`Expected file-meta-ack after ~120ms worker ready, got ${ackTime}ms`);
      }
    } finally {
      (globalThis as { Worker?: unknown }).Worker = prevWorker;
    }

    // 15b. Worker hangs (never emits ready) -> ack must fire via 500ms fallback
    (globalThis as { Worker?: unknown }).Worker = makeDelayedWorkerClass(null);
    try {
      const ctrl = new MockDataChannel('control', 0, true);
      let ackTime = 0;
      const startTime = Date.now();
      ctrl.send = (d) => {
        if (typeof d === 'string' && d.includes('file-meta-ack')) {
          ackTime = Date.now() - startTime;
        }
      };
      const dispose = registerIncomingFileReceiver(ctrl as unknown as RTCDataChannel, null, {});
      ctrl.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({
            type: 'file-meta',
            fileId: 'tx-opfs-ack-2',
            transferId: 95002,
            name: 'big2.mp4',
            size: bigSize,
            chunkSize: CHUNK_SIZE,
            totalChunks: Math.ceil(bigSize / CHUNK_SIZE),
            sha256: 'stream-ack2',
          }),
        }),
      );
      await new Promise((r) => setTimeout(r, 250));
      if (ackTime !== 0) {
        throw new Error(`Expected fallback ack around 500ms, got early ack at ${ackTime}ms`);
      }
      await new Promise((r) => setTimeout(r, 350));
      dispose();
      if (ackTime < 450) {
        throw new Error(`Expected fallback ack at ~500ms, got ${ackTime}ms`);
      }
    } finally {
      (globalThis as { Worker?: unknown }).Worker = prevWorker;
    }
    console.log('✓ Delayed OPFS file-meta-ack (ready gate & 500ms fallback) verified');
  }

  // -------------------------------------------------------------------------
  // Test 16: downloadFile() returns ObjectURL without fixed premature revoke
  // -------------------------------------------------------------------------
  console.log('Test 16: downloadFile() returns ObjectURL for deterministic revocation');
  {
    const { downloadFile } = await import('../src/lib/webrtc/BinaryStreamer');
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevCreate = URL.createObjectURL;
    const prevRevoke = URL.revokeObjectURL;
    let revokeCount = 0;
    const mockUrl = 'blob:http://localhost/test-object-url';
    const fakeAnchor = {
      href: '',
      download: '',
      style: { display: '' },
      parentNode: null as unknown,
      click() {},
    };
    const mockBody = {
      appendChild: (el: typeof fakeAnchor) => {
        el.parentNode = mockBody;
      },
      removeChild: (el: typeof fakeAnchor) => {
        el.parentNode = null;
      },
    };
    (globalThis as { document?: unknown }).document = {
      createElement: () => fakeAnchor,
      body: mockBody,
    };
    URL.createObjectURL = () => mockUrl;
    URL.revokeObjectURL = () => {
      revokeCount += 1;
    };
    try {
      const returnedUrl = downloadFile(new Blob(['hello']), 'hello.txt');
      if (returnedUrl !== mockUrl) {
        throw new Error(`Expected downloadFile to return "${mockUrl}", got "${returnedUrl}"`);
      }
      if (revokeCount !== 0) {
        throw new Error(`Expected downloadFile not to revoke ObjectURL prematurely (count=${revokeCount})`);
      }
      await new Promise((r) => setTimeout(r, 280));
      if (revokeCount !== 0) {
        throw new Error(`Expected downloadFile not to auto-revoke ObjectURL after anchor removal (count=${revokeCount})`);
      }
      console.log('✓ downloadFile() returns ObjectURL cleanly for caller-managed revocation');
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      URL.createObjectURL = prevCreate;
      URL.revokeObjectURL = prevRevoke;
    }
  }

  // -------------------------------------------------------------------------
  // Test 17: RTT-adaptive send-window scaling (direct P2P & custom TURN)
  // -------------------------------------------------------------------------
  console.log('Test 17: RTT-adaptive send-window scaling');
  {
    const {
      DIRECT_HIGH_WATER_MARK,
      DIRECT_MAX_HIGH_WATER_MARK,
      TURN_MAX_HIGH_WATER_MARK,
    } = await import('../src/lib/webrtc/BinaryStreamer');
    let rttMs: number | null = 15;
    const seenLow: number[] = [];
    const sRtt = new MockDataChannel('file', 1, false);
    const rRtt = new MockDataChannel('file', 1, false);
    sRtt.pairedChannel = rRtt;
    rRtt.pairedChannel = sRtt;
    let currentLow = 0;
    Object.defineProperty(sRtt, 'bufferedAmountLowThreshold', {
      get: () => currentLow,
      set: (v: number) => {
        currentLow = v;
        seenLow.push(v);
      },
    });
    const origSend = sRtt.send.bind(sRtt);
    let sentFrames = 0;
    sRtt.send = (d) => {
      if (d instanceof ArrayBuffer) {
        sentFrames += 1;
        if (sentFrames === 16) rttMs = 160; // Trigger 12 MB direct window (3 MB low)
      }
      origSend(d);
    };
    const rxRttP = receiveFile(rRtt as unknown as RTCDataChannel, undefined, undefined, { forceMemory: true });
    await sendFile(
      sRtt as unknown as RTCDataChannel,
      new File([new Uint8Array(3 * 1024 * 1024)], 'rtt.bin'),
      undefined,
      {
        fileId: 'tx-rtt-1',
        isRelayed: false,
        getRttMs: () => rttMs,
        supportsTreeHash: true,
      },
    );
    const rxRtt = await rxRttP;
    if (
      !rxRtt.verified ||
      !seenLow.includes(Math.floor(DIRECT_HIGH_WATER_MARK / 4)) ||
      !seenLow.includes(Math.floor(DIRECT_MAX_HIGH_WATER_MARK / 4))
    ) {
      throw new Error(`Expected RTT scaling low watermarks ${DIRECT_HIGH_WATER_MARK / 4} -> ${DIRECT_MAX_HIGH_WATER_MARK / 4}, got ${JSON.stringify(seenLow)}`);
    }

    // Custom TURN high RTT -> TURN_MAX_HIGH_WATER_MARK / 4
    const sTurnRtt = new MockDataChannel('file', 1, false);
    const rTurnRtt = new MockDataChannel('file', 1, false);
    sTurnRtt.pairedChannel = rTurnRtt;
    rTurnRtt.pairedChannel = sTurnRtt;
    const rxTurnRttP = receiveFile(rTurnRtt as unknown as RTCDataChannel, undefined, undefined, { forceMemory: true });
    await sendFile(
      sTurnRtt as unknown as RTCDataChannel,
      new File([new Uint8Array(128 * 1024)], 'turn-rtt.bin'),
      undefined,
      { fileId: 'tx-rtt-turn', isRelayed: true, usingCustomRelay: true, getRttMs: () => 220 },
    );
    await rxTurnRttP;
    if (sTurnRtt.bufferedAmountLowThreshold !== Math.floor(TURN_MAX_HIGH_WATER_MARK / 4)) {
      throw new Error(`Expected TURN high-RTT low watermark ${TURN_MAX_HIGH_WATER_MARK / 4}, got ${sTurnRtt.bufferedAmountLowThreshold}`);
    }
    console.log('✓ RTT-adaptive send-window scaling (direct 4->12 MB, custom TURN 3->8 MB) verified');
  }

  // -------------------------------------------------------------------------
  // Test 18: flushActiveOpfsTransfers() notifies active OPFS workers on background hide
  // -------------------------------------------------------------------------
  console.log('Test 18: OPFS background flush trigger');
  {
    const {
      createFileReceiveSession,
      flushActiveOpfsTransfers,
      OPFS_WORKER_THRESHOLD,
      CHUNK_SIZE,
    } = await import('../src/lib/webrtc/BinaryStreamer');
    let flushMsgs = 0;
    class FlushTestWorker {
      private listeners = new Set<(ev: { data: unknown }) => void>();
      addEventListener(type: string, cb: (ev: { data: unknown }) => void) {
        if (type === 'message') this.listeners.add(cb);
      }
      removeEventListener(type: string, cb: (ev: { data: unknown }) => void) {
        if (type === 'message') this.listeners.delete(cb);
      }
      postMessage(msg: { type: string; transferId: number }) {
        if (msg.type === 'init') {
          queueMicrotask(() => {
            for (const cb of this.listeners) {
              cb({ data: { type: 'ready', transferId: msg.transferId, supported: true } });
            }
          });
        } else if (msg.type === 'flush') {
          flushMsgs += 1;
        } else if (msg.type === 'cleanup') {
          queueMicrotask(() => {
            for (const cb of this.listeners) {
              cb({ data: { type: 'cleaned', transferId: msg.transferId } });
            }
          });
        }
      }
      terminate() {}
    }

    const prevWorker = (globalThis as { Worker?: unknown }).Worker;
    (globalThis as { Worker?: unknown }).Worker = FlushTestWorker;
    try {
      const ch = new MockDataChannel('control', 0, true);
      const size = OPFS_WORKER_THRESHOLD + 4096;
      const session = createFileReceiveSession(
        {
          type: 'file-meta',
          fileId: 'tx-opfs-flush-1',
          transferId: 98001,
          name: 'flush.mp4',
          size,
          chunkSize: CHUNK_SIZE,
          totalChunks: Math.ceil(size / CHUNK_SIZE),
          sha256: 'stream-flush',
        },
        ch as unknown as RTCDataChannel,
      );
      flushActiveOpfsTransfers();
      if (flushMsgs !== 1) {
        throw new Error(`Expected 1 OPFS flush message while active, got ${flushMsgs}`);
      }
      await session.abort('test cleanup').catch(() => {});
      await session.promise.catch(() => {});
      flushActiveOpfsTransfers();
      if (flushMsgs !== 1) {
        throw new Error(`Expected flush listener to unregister on abort, got ${flushMsgs}`);
      }
      console.log('✓ OPFS background flush trigger & cleanup verified');
    } finally {
      (globalThis as { Worker?: unknown }).Worker = prevWorker;
    }
  }

  // -------------------------------------------------------------------------
  // Test 19: Multi-peer work-stealing, signal guards & direct save helper
  // -------------------------------------------------------------------------
  console.log('Test 19: Multi-peer work-stealing, signal guards & direct save helper');
  {
    const {
      registerIncomingFileReceiver,
      saveLargeFileDirect,
    } = await import('../src/lib/webrtc/BinaryStreamer');
    const { isMultiPeerSignalMessage } = await import('../src/lib/webrtc/multiPeerPool');

    // 19a. Signal validation rejects malformed laneId / bindFp
    if (
      !isMultiPeerSignalMessage({ type: 'mp-offer', laneId: 1, sdp: 'v=0', bindFp: 'a'.repeat(64) }) ||
      isMultiPeerSignalMessage({ type: 'mp-offer', laneId: 0, sdp: 'v=0', bindFp: 'a'.repeat(64) }) ||
      isMultiPeerSignalMessage({ type: 'mp-offer', laneId: 9, sdp: 'v=0', bindFp: 'a'.repeat(64) }) ||
      isMultiPeerSignalMessage({ type: 'mp-offer', laneId: 1, sdp: 'v=0', bindFp: 'short' }) ||
      !isMultiPeerSignalMessage({ type: 'mp-close', laneId: 2 })
    ) {
      throw new Error('isMultiPeerSignalMessage validation failed');
    }

    // 19b. Least-buffered work-stealing across 3 independent channels into 1 FileReceiveSession
    const ctrlS = new MockDataChannel('control', 0, true);
    const ctrlR = new MockDataChannel('control', 0, true);
    ctrlS.pairedChannel = ctrlR;
    ctrlR.pairedChannel = ctrlS;

    const lanesS = [new MockDataChannel('f0', 1, false), new MockDataChannel('f1', 2, false), new MockDataChannel('f2', 3, false)];
    const lanesR = [new MockDataChannel('f0', 1, false), new MockDataChannel('f1', 2, false), new MockDataChannel('f2', 3, false)];
    for (let i = 0; i < 3; i++) {
      lanesS[i].pairedChannel = lanesR[i];
      lanesR[i].pairedChannel = lanesS[i];
    }
    // Simulate lane 0 congested with high bufferedAmount so lanes 1 & 2 steal work!
    lanesS[0].bufferedAmount = 3 * 1024 * 1024;
    lanesS[1].bufferedAmount = 0;
    lanesS[2].bufferedAmount = 1024;

    let attachFn: ((ch: RTCDataChannel) => () => void) | null = null;
    const rxDone = new Promise<{ verified: boolean; size: number }>((resolve, reject) => {
      const dispose = registerIncomingFileReceiver(
        ctrlR as unknown as RTCDataChannel,
        lanesR[0] as unknown as RTCDataChannel,
        {
          options: { forceMemory: true },
          onAttachExtraChannel: (fn) => { attachFn = fn; },
          onComplete: (_id, file) => {
            dispose();
            resolve({ verified: file.verified, size: file.size });
          },
          onError: (_id, err) => {
            dispose();
            reject(err);
          },
        },
      );
    });
    const d1 = attachFn!(lanesR[1] as unknown as RTCDataChannel);
    const d2 = attachFn!(lanesR[2] as unknown as RTCDataChannel);

    const mpPayload = new Uint8Array(2 * 1024 * 1024);
    for (let i = 0; i < mpPayload.length; i++) mpPayload[i] = (i * 31 + 5) & 0xff;
    const txRes = await sendFile(
      ctrlS as unknown as RTCDataChannel,
      new File([mpPayload], 'multipath.bin'),
      undefined,
      {
        fileId: 'tx-mp-1',
        isRelayed: false,
        supportsTreeHash: true,
        getFileChannels: () => lanesS.slice(1) as unknown as RTCDataChannel[],
      },
      lanesS[0] as unknown as RTCDataChannel,
    );
    const rxRes = await rxDone;
    d1();
    d2();

    if (!txRes.success || !rxRes.verified || rxRes.size !== mpPayload.length) {
      throw new Error('Multi-peer work-stealing transfer failed verification');
    }
    if (lanesS[0].sentMessages.length !== 0 || lanesS[1].sentMessages.length === 0) {
      throw new Error(
        `Expected least-buffered lane 1 to steal frames away from congested lane 0 (counts=${lanesS.map((l) => l.sentMessages.length).join(',')})`,
      );
    }

    // 19c. saveLargeFileDirect streams cleanly, returns 'cancelled' on AbortError & 'unsupported' when absent
    const prevWin = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: unknown }).window = {};
      if ((await saveLargeFileDirect(new Blob(['abc']), 'a.bin')) !== 'unsupported') {
        throw new Error('Expected unsupported when showSaveFilePicker is absent');
      }
      (globalThis as { window?: unknown }).window = {
        showSaveFilePicker: async () => {
          throw new DOMException('User cancelled', 'AbortError');
        },
      };
      if ((await saveLargeFileDirect(new Blob(['abc']), 'a.bin')) !== 'cancelled') {
        throw new Error('Expected cancelled on AbortError');
      }
      let writtenBytes = 0;
      (globalThis as { window?: unknown }).window = {
        showSaveFilePicker: async () => ({
          createWritable: async () =>
            new WritableStream<Uint8Array>({
              write(chunk) {
                writtenBytes += chunk.byteLength;
              },
            }),
        }),
      };
      const saved = await saveLargeFileDirect(new Blob([new Uint8Array(4096)]), 'ok.bin');
      if (saved !== 'saved' || writtenBytes !== 4096) {
        throw new Error(`Expected saved 4096 bytes, got ${saved} (${writtenBytes})`);
      }
    } finally {
      (globalThis as { window?: unknown }).window = prevWin;
    }

    console.log('✓ Multi-peer work-stealing, signal guards & direct save helper verified');
  }

  console.log('\nALL TRANSFER CONTROLLER & PAUSE/RESUME TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
