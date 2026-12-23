import {
  HybridSignalingAdapter,
  ServerlessSignalingAdapter,
  type SignalingAdapter,
  type SignalingMessage,
} from '../src/lib/webrtc/signalingAdapter';
import { PeerManager } from '../src/lib/webrtc/PeerConnection';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
}

async function run() {
  console.log('Testing Signaling Adapters & Hybrid Fallback...');

  // 1. Test Serverless Adapter initialization & deterministic room ID
  console.log('Test 1: ServerlessSignalingAdapter');
  let serverlessOpened = false;
  let serverlessCreated = false;

  const serverless = new ServerlessSignalingAdapter({
    onOpen: () => {
      serverlessOpened = true;
    },
    onMessage: (msg) => {
      if (msg.type === 'room-created') {
        serverlessCreated = true;
      }
    },
  });

  assert(serverless.mode === 'serverless', 'Mode must be serverless');
  await serverless.connect('TEST99', true);

  await new Promise((r) => setTimeout(r, 100));
  assert(serverlessOpened, 'Serverless adapter should open on connect');
  assert(serverlessCreated, 'Serverless adapter creator should receive room-created');

  serverless.close();
  console.log('✓ ServerlessSignalingAdapter verified');

  // 2. Test Hybrid Adapter with unreachable WebSocket URL (triggers fallback to serverless)
  console.log('Test 2: HybridSignalingAdapter automatic fallback when server unresponsive');
  let fallbackReason = '';
  let fallbackMode = '';
  let hybridOpened = false;
  let hybridRoomCreated = false;

  // Point to a non-existent port with 300ms fallback timeout for testing
  const hybrid = new HybridSignalingAdapter(
    'ws://127.0.0.1:59999',
    {
      onOpen: () => {
        hybridOpened = true;
      },
      onMessage: (msg) => {
        if (msg.type === 'room-created') {
          hybridRoomCreated = true;
        }
      },
      onFallback: (reason, mode) => {
        fallbackReason = reason;
        fallbackMode = mode;
      },
    },
    300, // 300ms fallback for fast test
  );

  await hybrid.connect('HYBR1D', true);
  // Wait for fallback
  await new Promise((r) => setTimeout(r, 450));

  assert(hybrid.mode === 'serverless', `Hybrid mode should switch to serverless, got: ${hybrid.mode}`);
  assert(fallbackMode === 'serverless', `Fallback mode should be serverless, got: ${fallbackMode}`);
  assert(fallbackReason.length > 0, 'Fallback reason should be recorded');
  assert(hybridOpened, 'Hybrid should open via serverless fallback');
  assert(hybridRoomCreated, 'Hybrid creator should receive room-created via serverless');

  hybrid.close();
  console.log('✓ HybridSignalingAdapter 300ms fallback to serverless verified');

  // 3. Test PeerManager SDP signaling state guards, serialized queue & stale answer tolerance
  console.log('Test 3: PeerManager SDP state guards & duplicate/stale answer handling');
  let remoteAnswerCalls = 0;
  let errorCount = 0;

  class MockDataChannel {
    label: string;
    readyState: RTCDataChannelState = 'open';
    binaryType: BinaryType = 'arraybuffer';
    private listeners = new Map<string, Array<() => void>>();
    constructor(label: string) {
      this.label = label;
    }
    addEventListener(type: string, cb: () => void) {
      const list = this.listeners.get(type) || [];
      list.push(cb);
      this.listeners.set(type, list);
    }
    close() {
      this.readyState = 'closed';
    }
  }

  class MockRTCPeerConnection {
    signalingState: RTCSignalingState = 'stable';
    connectionState: RTCPeerConnectionState = 'new';
    iceConnectionState: RTCIceConnectionState = 'new';
    localDescription: RTCSessionDescription | null = null;
    remoteDescription: RTCSessionDescription | null = null;
    private listeners = new Map<string, Array<(e?: unknown) => void>>();

    addEventListener(type: string, cb: (e?: unknown) => void) {
      const list = this.listeners.get(type) || [];
      list.push(cb);
      this.listeners.set(type, list);
    }
    createDataChannel(label: string) {
      return new MockDataChannel(label) as unknown as RTCDataChannel;
    }
    async createOffer() {
      await new Promise((r) => setTimeout(r, 15));
      return { type: 'offer' as RTCSdpType, sdp: 'v=0 mock-offer' };
    }
    async createAnswer() {
      return { type: 'answer' as RTCSdpType, sdp: 'v=0 mock-answer' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      await new Promise((r) => setTimeout(r, 15));
      this.localDescription = desc as RTCSessionDescription;
      this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit) {
      if (desc.type === 'answer') {
        remoteAnswerCalls += 1;
        if (this.signalingState !== 'have-local-offer') {
          throw new Error(
            `Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': Failed to set remote answer sdp: Called in wrong state: ${this.signalingState}`,
          );
        }
        this.remoteDescription = desc as RTCSessionDescription;
        this.signalingState = 'stable';
      } else if (desc.type === 'offer') {
        this.remoteDescription = desc as RTCSessionDescription;
        this.signalingState = 'have-remote-offer';
      }
    }
    async addIceCandidate() {}
    restartIce() {}
    close() {
      this.signalingState = 'closed';
      this.connectionState = 'closed';
    }
  }

  const prevRtc = globalThis.RTCPeerConnection;
  const prevCand = globalThis.RTCIceCandidate;
  globalThis.RTCPeerConnection = MockRTCPeerConnection as unknown as typeof RTCPeerConnection;
  globalThis.RTCIceCandidate = function (c: RTCIceCandidateInit) {
    return c;
  } as unknown as typeof RTCIceCandidate;

  try {
    const mockAdapter: SignalingAdapter = {
      mode: 'websocket',
      connect: async () => {},
      send: () => {},
      close: () => {},
    };
    const peer2 = new PeerManager(
      'ws://mock',
      {
        onError: () => {
          errorCount += 1;
        },
      },
      mockAdapter,
    );
    const pmAny = peer2 as unknown as {
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
      sessionGeneration: number;
    };

    const createPromise = peer2.createRoom('RACE01');
    await Promise.resolve();
    const gen = pmAny.sessionGeneration;
    let resolvedCode = '';
    pmAny.handleSignalingMessage(
      { type: 'room-created', room: 'RACE01' },
      (c) => {
        resolvedCode = c;
      },
      () => {},
      gen,
    );
    assert(resolvedCode === 'RACE01', 'Room code should match');
    void createPromise;

    // Trigger peer-joined and IMMEDIATELY fire two overlapping answers before async offer finishes
    pmAny.handleSignalingMessage({ type: 'peer-joined', room: 'RACE01' }, () => {}, () => {}, gen);
    pmAny.handleSignalingMessage({ type: 'answer', sdp: 'v=0 answer-1' }, () => {}, () => {}, gen);
    pmAny.handleSignalingMessage({ type: 'answer', sdp: 'v=0 answer-2-duplicate-in-stable' }, () => {}, () => {}, gen);

    await new Promise((r) => setTimeout(r, 120));

    assert(remoteAnswerCalls === 1, `Expected exactly 1 setRemoteDescription(answer), got ${remoteAnswerCalls}`);
    assert(errorCount === 0, `Expected 0 onError triggers on duplicate answer in stable state, got ${errorCount}`);

    // Now send a third late answer well after state is stable
    pmAny.handleSignalingMessage({ type: 'answer', sdp: 'v=0 answer-3-late' }, () => {}, () => {}, gen);
    await new Promise((r) => setTimeout(r, 40));

    assert(remoteAnswerCalls === 1, `Late answer in stable state must be ignored, got ${remoteAnswerCalls}`);
    assert(errorCount === 0, `Late answer must not emit onError, got ${errorCount}`);

    // After closing or starting a new room, stale generation messages must be ignored
    peer2.close();
    pmAny.handleSignalingMessage({ type: 'peer-joined', room: 'RACE01' }, () => {}, () => {}, gen);
    pmAny.handleSignalingMessage({ type: 'answer', sdp: 'v=0 answer-4-closed' }, () => {}, () => {}, gen);
    await new Promise((r) => setTimeout(r, 30));
    assert(remoteAnswerCalls === 1 && errorCount === 0, 'Closed/stale generation events must be ignored');

    console.log('✓ PeerManager serialized queue and stale-answer guards verified');
  } finally {
    globalThis.RTCPeerConnection = prevRtc;
    globalThis.RTCIceCandidate = prevCand;
  }

  // 4. Test Built-In E2E-Encrypted WebSocket Relay Fallback (ECDH P-256 + AES-256-GCM)
  console.log('Test 4: Built-in E2E-encrypted WebSocket relay fallback (chat + binary frames)');
  {
    let hostOnMsg: ((m: SignalingMessage) => void) | null = null;
    let guestOnMsg: ((m: SignalingMessage) => void) | null = null;
    let hostType = 'unknown';
    let guestType = 'unknown';
    let hostConnected = false;
    let guestConnected = false;
    const relayEventOrder: string[] = [];

    const hostAdapter: SignalingAdapter = {
      mode: 'websocket',
      connect: async () => {},
      send: (m) => {
        setTimeout(() => guestOnMsg?.(m), 5);
      },
      close: () => {},
    };
    const guestAdapter: SignalingAdapter = {
      mode: 'websocket',
      connect: async () => {},
      send: (m) => {
        setTimeout(() => hostOnMsg?.(m), 5);
      },
      close: () => {},
    };

    const hostPeer = new PeerManager(
      'ws://mock',
      {
        onConnected: () => {
          hostConnected = true;
          relayEventOrder.push('connected');
        },
        onSafetyCode: () => {
          relayEventOrder.push('sas');
        },
        onConnectionTypeChange: (t) => {
          hostType = t;
        },
      },
      hostAdapter,
    );
    const guestPeer = new PeerManager(
      'ws://mock',
      {
        onConnected: () => {
          guestConnected = true;
        },
        onConnectionTypeChange: (t) => {
          guestType = t;
        },
      },
      guestAdapter,
    );

    const hostAny = hostPeer as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
      activateWsRelayFallback: (g: number, r?: (c: string) => void) => Promise<void>;
    };
    const guestAny = guestPeer as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
    };

    void hostPeer.createRoom('REL001');
    const guestJoinPromise = guestPeer.joinRoom('REL001');
    const hostGen = hostAny.sessionGeneration;
    const guestGen = guestAny.sessionGeneration;

    let guestJoinResolved = false;
    void guestJoinPromise.then(() => {
      guestJoinResolved = true;
    });

    hostOnMsg = (m) => hostAny.handleSignalingMessage(m, () => {}, () => {}, hostGen);
    guestOnMsg = (m) => guestAny.handleSignalingMessage(m, () => {}, () => {}, guestGen);

    await hostAny.activateWsRelayFallback(hostGen);
    await new Promise((r) => setTimeout(r, 150));

    assert(hostConnected && guestConnected, 'Both peers must connect via encrypted WS relay');
    assert(hostType === 'relayed' && guestType === 'relayed', 'Connection type must report relayed');
    assert(guestJoinResolved, 'joinRoom promise must resolve when relay channels open');

    const hostCtrl = hostPeer.getControlChannel()!;
    const guestCtrl = guestPeer.getControlChannel()!;
    const hostFile = hostPeer.getFileChannel()!;
    const guestFile = guestPeer.getFileChannel()!;

    let receivedText = '';
    guestCtrl.addEventListener('message', (ev: MessageEvent) => {
      receivedText = String(ev.data || '');
    });

    let receivedBytes = new Uint8Array(0);
    guestFile.addEventListener('message', (ev: MessageEvent) => {
      receivedBytes = new Uint8Array(ev.data as ArrayBuffer);
    });

    hostCtrl.send(JSON.stringify({ type: 'chat-msg', text: 'hello over encrypted relay' }));
    const samplePayload = new Uint8Array([10, 20, 30, 40, 255, 128, 7]);
    hostFile.send(samplePayload);

    await new Promise((r) => setTimeout(r, 120));

    assert(receivedText.includes('hello over encrypted relay'), `Expected relayed text, got "${receivedText}"`);
    assert(
      receivedBytes.length === samplePayload.length && receivedBytes[4] === 255 && receivedBytes[6] === 7,
      'Expected exact binary payload over encrypted file relay channel',
    );
    const hostSafety = hostPeer.getSafetyCode();
    const guestSafety = guestPeer.getSafetyCode();
    assert(
      Boolean(hostSafety && /^\d{3} \d{3}$/.test(hostSafety) && hostSafety === guestSafety),
      `Expected matching 6-digit relay safety codes, got host="${hostSafety}" guest="${guestSafety}"`,
    );
    assert(
      relayEventOrder.indexOf('connected') >= 0 &&
        relayEventOrder.indexOf('sas') > relayEventOrder.indexOf('connected'),
      `Expected onSafetyCode to fire AFTER onConnected so chat reset never clears it (got ${JSON.stringify(relayEventOrder)})`,
    );

    // Security regression: verify relay rejects replayed, lane-swapped, and reflected packets.
    let capturedPacket: SignalingMessage | null = null;
    const origHostSend = hostAdapter.send;
    hostAdapter.send = (m) => {
      if (m.type === 'relay-packet') capturedPacket = m;
      origHostSend(m);
    };
    let guestCtrlCount = 0;
    let guestFileCount = 0;
    let hostCtrlCount = 0;
    guestCtrl.addEventListener('message', () => {
      guestCtrlCount += 1;
    });
    guestFile.addEventListener('message', () => {
      guestFileCount += 1;
    });
    hostCtrl.addEventListener('message', () => {
      hostCtrlCount += 1;
    });

    hostCtrl.send(JSON.stringify({ type: 'chat-msg', text: 'once-only' }));
    await new Promise((r) => setTimeout(r, 60));
    assert(capturedPacket !== null && guestCtrlCount === 1, 'Legitimate message should arrive exactly once');
    const pkt = capturedPacket!;
    // 1. Replay exact packet -> must be dropped
    guestOnMsg(pkt);
    // 2. Swap lane label ('control' -> 'file') -> AAD mismatch must drop
    guestOnMsg({ ...pkt, lane: 'file' });
    // 3. Reflect back to sender -> directional key mismatch must drop
    hostOnMsg(pkt);
    await new Promise((r) => setTimeout(r, 60));
    assert(guestCtrlCount === 1, `Replayed relay packet must be rejected (count=${guestCtrlCount})`);
    assert(guestFileCount === 0, `Lane-swapped relay packet must be rejected (count=${guestFileCount})`);
    assert(hostCtrlCount === 0, `Reflected relay packet must be rejected (count=${hostCtrlCount})`);

    hostPeer.close();
    guestPeer.close();
    console.log('✓ Built-in E2E-encrypted WebSocket relay fallback (directional ECDH + AAD + replay guard + SAS) verified');

    // 5. Verify replacing an active stale RTCPeerConnection + DataChannels does not fire onDisconnected
    let disconnectCount = 0;
    let errorCount2 = 0;
    let relayConnected2 = false;
    const staleDcHandlers = new Map<string, Array<(e?: unknown) => void>>();
    const fakeStaleDc = {
      label: 'control',
      binaryType: 'arraybuffer',
      readyState: 'connecting',
      addEventListener: (t: string, fn: (e?: unknown) => void) => {
        const list = staleDcHandlers.get(t) || [];
        list.push(fn);
        staleDcHandlers.set(t, list);
      },
    } as unknown as RTCDataChannel;

    let peerAOnMsg: ((m: SignalingMessage) => void) | null = null;
    let peerBOnMsg: ((m: SignalingMessage) => void) | null = null;
    const peerA = new PeerManager(
      'ws://mock',
      {
        onConnected: () => {
          relayConnected2 = true;
        },
        onDisconnected: () => {
          disconnectCount += 1;
        },
        onError: () => {
          errorCount2 += 1;
        },
      },
      {
        mode: 'websocket',
        connect: async () => {},
        send: (m) => setTimeout(() => peerBOnMsg?.(m), 5),
        close: () => {},
      },
    );
    const peerB = new PeerManager(
      'ws://mock',
      {},
      {
        mode: 'websocket',
        connect: async () => {},
        send: (m) => setTimeout(() => peerAOnMsg?.(m), 5),
        close: () => {},
      },
    );

    const peerAAny = peerA as unknown as {
      sessionGeneration: number;
      setupControlChannel: (dc: RTCDataChannel) => void;
      setupFileChannel: (dc: RTCDataChannel) => void;
      pc: { close: () => void } | null;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
      activateWsRelayFallback: (g: number) => Promise<void>;
    };
    const peerBAny = peerB as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
    };

    void peerA.createRoom('REL002');
    void peerB.joinRoom('REL002');
    const gA = peerAAny.sessionGeneration;
    const gB = peerBAny.sessionGeneration;
    peerAOnMsg = (m) => peerAAny.handleSignalingMessage(m, () => {}, () => {}, gA);
    peerBOnMsg = (m) => peerBAny.handleSignalingMessage(m, () => {}, () => {}, gB);

    // Simulate stalled Offerer channels before relay switchover
    peerAAny.setupControlChannel(fakeStaleDc);
    peerAAny.setupFileChannel(fakeStaleDc);
    peerAAny.pc = {
      close: () => {
        setTimeout(() => {
          for (const fn of staleDcHandlers.get('error') || []) fn({ error: new Error('User-Initiated Abort') });
          for (const fn of staleDcHandlers.get('close') || []) fn({});
        }, 5);
      },
    };

    await peerAAny.activateWsRelayFallback(gA);
    await new Promise((r) => setTimeout(r, 120));

    assert(relayConnected2, 'Relay should connect cleanly after replacing stale WebRTC channels');
    assert(disconnectCount === 0, `Stale WebRTC DataChannel close must not fire onDisconnected (got ${disconnectCount})`);
    assert(errorCount2 === 0, `Stale WebRTC DataChannel error must not fire onError (got ${errorCount2})`);
    assert(peerA.isWsRelayActive() === true, 'Built-in WS relay active flag must be true');
    assert(peerA.isUsingCustomRelay() === false, 'Built-in WS relay must disable customRelay bypass for 3 MB guard');

    peerA.close();
    peerB.close();
    console.log('✓ Stale WebRTC DataChannel close/error isolation & WS relay 3 MB guard verified');

    // 6. Verify #fragment link secret binding AND downgrade-attack rejection
    let sHostOnMsg: ((m: SignalingMessage) => void) | null = null;
    let sGuestOnMsg: ((m: SignalingMessage) => void) | null = null;
    let sHostConnected = false;
    let sGuestConnected = false;
    const sharedSecret = 'AbCdEfGhIjKlMnOpQrStUv';

    const sHost = new PeerManager(
      'ws://mock',
      { onConnected: () => { sHostConnected = true; } },
      { mode: 'websocket', connect: async () => {}, send: (m) => setTimeout(() => sGuestOnMsg?.(m), 5), close: () => {} },
    );
    const sGuest = new PeerManager(
      'ws://mock',
      { onConnected: () => { sGuestConnected = true; } },
      { mode: 'websocket', connect: async () => {}, send: (m) => setTimeout(() => sHostOnMsg?.(m), 5), close: () => {} },
    );
    const sHostAny = sHost as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
      activateWsRelayFallback: (g: number) => Promise<void>;
    };
    const sGuestAny = sGuest as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
    };

    void sHost.createRoom('SEC001', sharedSecret);
    void sGuest.joinRoom('SEC001', sharedSecret);
    const sgH = sHostAny.sessionGeneration;
    const sgG = sGuestAny.sessionGeneration;
    sHostOnMsg = (m) => sHostAny.handleSignalingMessage(m, () => {}, () => {}, sgH);
    sGuestOnMsg = (m) => sGuestAny.handleSignalingMessage(m, () => {}, () => {}, sgG);
    await sHostAny.activateWsRelayFallback(sgH);
    await new Promise((r) => setTimeout(r, 120));
    assert(sHostConnected && sGuestConnected, 'Link-secret bound WS relay peers must connect');
    assert(sHost.getSafetyCode() === sGuest.getSafetyCode(), 'Link-secret SAS codes must match');
    sHost.close();
    sGuest.close();

    // Downgrade test: attacker strips linkSecretBound=true on host's relay-kex -> guest MUST abort!
    let downgradeError = '';
    const dGuest = new PeerManager(
      'ws://mock',
      { onError: (e) => { downgradeError = e.message; } },
      { mode: 'websocket', connect: async () => {}, send: () => {}, close: () => {} },
    );
    const dGuestAny = dGuest as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
    };
    void dGuest.joinRoom('SEC002', sharedSecret);
    const dgG = dGuestAny.sessionGeneration;
    const fakePk = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const fakeJwk = await crypto.subtle.exportKey('jwk', fakePk.publicKey);
    dGuestAny.handleSignalingMessage({ type: 'relay-kex', publicKey: fakeJwk, linkSecretBound: false }, () => {}, () => {}, dgG);
    await new Promise((r) => setTimeout(r, 80));
    assert(downgradeError.toLowerCase().includes('secret mismatch'), `Expected downgrade error, got "${downgradeError}"`);
    dGuest.close();
    console.log('✓ Out-of-band #k= link secret binding & downgrade-attack rejection verified');
  }

  console.log('\nALL SIGNALING ADAPTER TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Signaling test failed:', err);
  process.exit(1);
});
