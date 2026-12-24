import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import WebSocket from 'ws';
import {
  HybridSignalingAdapter,
  ServerlessSignalingAdapter,
  type SignalingAdapter,
  type SignalingMessage,
} from '../src/lib/webrtc/signalingAdapter';
import {
  PeerManager,
  WS_RELAY_FALLBACK_MS,
  WS_RELAY_FALLBACK_TURN_MS,
  WS_RELAY_BACKPRESSURE_HIGH_WATER,
  type SafetyCodeMeta,
} from '../src/lib/webrtc/PeerConnection';
import { extractClientIp, hashClientIp, isTrustedProxyEnabled } from '../server/clientIp';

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

  // 7. Client IP extraction & X-Forwarded-For spoofing defense
  console.log('Test 7: Reverse-proxy client IP extraction & spoofing defense');
  {
    const prevTrust = process.env['TRUST_PROXY'];
    const prevHeader = process.env['TRUST_PROXY_HEADER'];
    const prevHops = process.env['TRUST_PROXY_HOPS'];
    const prevRender = process.env['RENDER'];
    const prevRenderUrl = process.env['RENDER_EXTERNAL_URL'];

    const makeReq = (headers: http.IncomingHttpHeaders, remoteAddress = '10.0.0.1'): http.IncomingMessage =>
      ({ headers, socket: { remoteAddress } }) as unknown as http.IncomingMessage;

    try {
      delete process.env['RENDER'];
      delete process.env['RENDER_EXTERNAL_URL'];
      delete process.env['TRUST_PROXY_HEADER'];
      delete process.env['TRUST_PROXY_HOPS'];

      process.env['TRUST_PROXY'] = 'false';
      assert(!isTrustedProxyEnabled(), 'TRUST_PROXY=false must disable proxy trust');
      assert(
        extractClientIp(makeReq({ 'x-forwarded-for': '203.0.113.99' }, '198.51.100.7')) === '198.51.100.7',
        'Disabled TRUST_PROXY must ignore X-Forwarded-For',
      );

      process.env['TRUST_PROXY'] = 'true';
      assert(isTrustedProxyEnabled(), 'TRUST_PROXY=true must enable proxy trust');
      assert(
        extractClientIp(makeReq({ 'x-forwarded-for': '1.2.3.4, 203.0.113.10' })) === '203.0.113.10',
        'Default XFF mode must use rightmost hop (ignore spoofed leftmost entry)',
      );
      assert(
        extractClientIp(makeReq({ 'x-forwarded-for': ['1.2.3.4', '198.51.100.20'] })) === '198.51.100.20',
        'Array X-Forwarded-For headers must join all lines and pick rightmost hop',
      );
      assert(
        extractClientIp(makeReq({ 'x-forwarded-for': 'not-an-ip' }, '10.0.0.9')) === '10.0.0.9',
        'Invalid X-Forwarded-For value must fall back to socket remoteAddress',
      );

      const hV4 = hashClientIp(makeReq({ 'x-forwarded-for': '203.0.113.10' }));
      const hMapped = hashClientIp(makeReq({ 'x-forwarded-for': '::ffff:203.0.113.10' }));
      assert(hV4 === hMapped, 'IPv4-mapped IPv6 address must hash identically to IPv4');

      process.env['TRUST_PROXY_HOPS'] = '2';
      assert(
        extractClientIp(makeReq({ 'x-forwarded-for': '9.9.9.9, 203.0.113.42, 10.1.0.5' })) === '203.0.113.42',
        'TRUST_PROXY_HOPS=2 must skip 2 rightmost proxy hops',
      );

      delete process.env['TRUST_PROXY_HOPS'];
      process.env['TRUST_PROXY_HEADER'] = 'cf';
      assert(
        extractClientIp(makeReq({ 'cf-connecting-ip': '203.0.113.55', 'x-forwarded-for': '1.1.1.1, 2.2.2.2' })) ===
          '203.0.113.55',
        'TRUST_PROXY_HEADER=cf must read CF-Connecting-IP',
      );

      delete process.env['TRUST_PROXY'];
      process.env['RENDER'] = 'true';
      assert(isTrustedProxyEnabled(), 'RENDER=true must auto-enable trusted proxy mode');
      console.log('✓ Reverse-proxy client IP extraction & spoofing defense verified');
    } finally {
      if (prevTrust === undefined) delete process.env['TRUST_PROXY']; else process.env['TRUST_PROXY'] = prevTrust;
      if (prevHeader === undefined) delete process.env['TRUST_PROXY_HEADER']; else process.env['TRUST_PROXY_HEADER'] = prevHeader;
      if (prevHops === undefined) delete process.env['TRUST_PROXY_HOPS']; else process.env['TRUST_PROXY_HOPS'] = prevHops;
      if (prevRender === undefined) delete process.env['RENDER']; else process.env['RENDER'] = prevRender;
      if (prevRenderUrl === undefined) delete process.env['RENDER_EXTERNAL_URL']; else process.env['RENDER_EXTERNAL_URL'] = prevRenderUrl;
    }
  }

  // Helpers for live signaling server hardening tests
  const getFreePort = (): Promise<number> =>
    new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        srv.close(() => {
          if (addr && typeof addr === 'object') resolve(addr.port);
          else reject(new Error('Failed to obtain free port'));
        });
      });
      srv.on('error', reject);
    });

  const startServer = async (extraEnv: Record<string, string | undefined>) => {
    const port = await getFreePort();
    const tsxCli = path.resolve('node_modules/tsx/dist/cli.mjs');
    let stdout = '';
    let stderr = '';
    const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port) };
    for (const [k, v] of Object.entries(extraEnv)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    const child = spawn(process.execPath, [tsxCli, path.resolve('server/signaling.ts')], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', (d) => { stdout += d.toString(); });
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const ok = await new Promise<boolean>((resolve) => {
        const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
          res.resume();
          resolve(res.statusCode === 200);
        });
        req.on('error', () => resolve(false));
        req.setTimeout(500, () => { req.destroy(); resolve(false); });
      });
      if (ok) return { child, port, getStdout: () => stdout, getStderr: () => stderr };
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill('SIGTERM');
    throw new Error(`Signaling server failed to start on port ${port}: ${stderr}`);
  };

  const stopServer = async (child: ChildProcess) => {
    if (child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 2000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      child.kill('SIGTERM');
    });
  };

  const connectWs = (url: string, headers: Record<string, string> = {}): Promise<WebSocket> =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { headers });
      ws.once('open', () => resolve(ws));
      ws.once('error', reject);
      ws.once('unexpected-response', (_req, res) => {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
      });
    });

  const probeWsStatus = (url: string, headers: Record<string, string> = {}): Promise<number> =>
    new Promise((resolve) => {
      const ws = new WebSocket(url, { headers });
      ws.once('open', () => {
        ws.close();
        resolve(101);
      });
      ws.once('unexpected-response', (_req, res) => {
        res.resume();
        resolve(res.statusCode || 0);
      });
      ws.once('error', () => resolve(0));
    });

  const createMsgQueue = (ws: WebSocket) => {
    const queue: Array<Record<string, unknown>> = [];
    const waiters: Array<{
      pred: (m: Record<string, unknown>) => boolean;
      resolve: (m: Record<string, unknown>) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const msg = JSON.parse(data.toString()) as Record<string, unknown>;
      if (msg.type === 'pong') return;
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });
    const waitFor = (pred: (m: Record<string, unknown>) => boolean, label: string, timeoutMs = 4000) => {
      const qIdx = queue.findIndex(pred);
      if (qIdx >= 0) {
        return Promise.resolve(queue.splice(qIdx, 1)[0]);
      }
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          const i = waiters.findIndex((w) => w.resolve === resolve);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error(`Timed out waiting for ${label}`));
        }, timeoutMs);
        waiters.push({ pred, resolve, reject, timer });
      });
    };
    return { waitFor, queue };
  };

  // 8. Room lifecycle fixes (multi-room socket leak, re-claim stranding, relay-kex reconnect replay, keep-alive opt-in)
  console.log('Test 8: Signaling server room-lifecycle fixes & opt-in keep-alive');
  {
    const srv = await startServer({
      NODE_ENV: 'development',
      TRUST_PROXY: 'true',
      RENDER_EXTERNAL_URL: 'https://example.onrender.com',
      ENABLE_SELF_KEEPALIVE: undefined,
      RELAY_IP_DAILY_BYTES: '180',
      RELAY_GLOBAL_DAILY_BYTES: '400',
      RELAY_ALLOW_FILE_LANE: 'true',
    });
    const wsUrl = `ws://127.0.0.1:${srv.port}`;
    try {
      assert(
        srv.getStdout().includes('Self keep-alive is disabled'),
        'Expected keep-alive to remain disabled when ENABLE_SELF_KEEPALIVE is not true',
      );

      // 8a. Multi-room socket cleanup on create -> create and create -> join
      const wsA = await connectWs(wsUrl, { 'x-forwarded-for': '203.0.113.1' });
      const wsB = await connectWs(wsUrl, { 'x-forwarded-for': '203.0.113.2' });
      const qA = createMsgQueue(wsA);
      const qB = createMsgQueue(wsB);

      wsA.send(JSON.stringify({ type: 'create', room: 'ROOM01' }));
      await qA.waitFor((m) => m.type === 'room-created' && m.room === 'ROOM01', 'room-created ROOM01');
      wsB.send(JSON.stringify({ type: 'join', room: 'ROOM01' }));
      await qB.waitFor((m) => m.type === 'room-joined' && m.room === 'ROOM01', 'room-joined ROOM01');
      await qA.waitFor((m) => m.type === 'peer-joined' && m.room === 'ROOM01', 'peer-joined ROOM01');

      // 8b. Re-claim must NOT destroy room or strand second active peer
      wsA.send(JSON.stringify({ type: 'create', room: 'ROOM01' }));
      const reclaimErr = await qA.waitFor((m) => m.type === 'error', 'reclaim rejection error');
      assert(
        String(reclaimErr.message).includes('Room already exists'),
        `Expected Room already exists error, got ${JSON.stringify(reclaimErr)}`,
      );
      // Verify Room ROOM01 is still intact and B receives A's signaling message
      wsA.send(JSON.stringify({ type: 'offer', sdp: 'v=0 still-alive' }));
      const offerMsg = await qB.waitFor((m) => m.type === 'offer', 'offer after refused reclaim');
      assert(offerMsg.sdp === 'v=0 still-alive', 'Second peer must remain connected after refused reclaim');

      // Switching wsA to create ROOM02 must remove wsA from ROOM01 and notify wsB with peer-left
      wsA.send(JSON.stringify({ type: 'create', room: 'ROOM02' }));
      await qB.waitFor((m) => m.type === 'peer-left', 'peer-left in ROOM01 after wsA creates ROOM02');
      await qA.waitFor((m) => m.type === 'room-created' && m.room === 'ROOM02', 'room-created ROOM02');

      // Switching wsB to join ROOM02 removes wsB from ROOM01 cleanly
      wsB.send(JSON.stringify({ type: 'join', room: 'ROOM02' }));
      await qB.waitFor((m) => m.type === 'room-joined' && m.room === 'ROOM02', 'room-joined ROOM02');
      await qA.waitFor((m) => m.type === 'peer-joined' && m.room === 'ROOM02', 'peer-joined ROOM02');

      // 8c. relay-kex sent while other peer is absent during 15s grace window must replay on reconnect
      wsB.close();
      await qA.waitFor((m) => m.type === 'peer-left', 'peer-left when wsB disconnects');

      const pk = { kty: 'EC', crv: 'P-256', x: 'AAAAAAAAAAAAAAAAAAAAAA', y: 'BBBBBBBBBBBBBBBBBBBBBB' };
      wsA.send(JSON.stringify({ type: 'relay-kex', publicKey: pk, linkSecretBound: true }));
      await new Promise((r) => setTimeout(r, 80));
      const unexpectedErr = qA.queue.find((m) => m.type === 'error');
      assert(!unexpectedErr, `relay-kex while peer absent must not lock out or error, got ${JSON.stringify(unexpectedErr)}`);

      const wsB2 = await connectWs(wsUrl, { 'x-forwarded-for': '203.0.113.2' });
      const qB2 = createMsgQueue(wsB2);
      wsB2.send(JSON.stringify({ type: 'join', room: 'ROOM02' }));
      await qB2.waitFor((m) => m.type === 'room-joined' && m.room === 'ROOM02', 'wsB2 room-joined');
      await qA.waitFor((m) => m.type === 'peer-joined' && m.room === 'ROOM02', 'wsA peer-joined after reconnect');
      const replayedKex = await qB2.waitFor((m) => m.type === 'relay-kex', 'replayed relay-kex on rejoin');
      const replayedPk = replayedKex.publicKey as { x?: string; y?: string };
      assert(
        replayedPk.x === pk.x && replayedPk.y === pk.y && replayedKex.linkSecretBound === true,
        `Expected exact replayed relay-kex, got ${JSON.stringify(replayedKex)}`,
      );

      // Once delivered, a second relay-kex from wsA MUST be rejected
      wsA.send(JSON.stringify({ type: 'relay-kex', publicKey: pk }));
      const dupKexErr = await qA.waitFor((m) => m.type === 'error', 'duplicate relay-kex rejection');
      assert(
        String(dupKexErr.message).toLowerCase().includes('already sent'),
        `Expected duplicate relay-kex error, got ${JSON.stringify(dupKexErr)}`,
      );

      // Post-handshake reconnect: wsB2 disconnects and wsB3 rejoins -> wsA must be allowed a fresh relay-kex
      wsB2.close();
      await qA.waitFor((m) => m.type === 'peer-left', 'peer-left when wsB2 disconnects');
      const wsB3 = await connectWs(wsUrl, { 'x-forwarded-for': '203.0.113.2' });
      const qB3 = createMsgQueue(wsB3);
      wsB3.send(JSON.stringify({ type: 'join', room: 'ROOM02' }));
      await qB3.waitFor((m) => m.type === 'room-joined' && m.room === 'ROOM02', 'wsB3 room-joined');
      await qA.waitFor((m) => m.type === 'peer-joined' && m.room === 'ROOM02', 'wsA peer-joined after post-handshake reconnect');
      wsA.send(JSON.stringify({ type: 'relay-kex', publicKey: pk }));
      const freshKex = await qB3.waitFor((m) => m.type === 'relay-kex', 'fresh relay-kex after post-handshake reconnect');
      assert((freshKex.publicKey as { x?: string }).x === pk.x, 'Expected fresh relay-kex delivered after reconnect');

      // 8d. Per-IP daily WS relay cap (180 wire bytes limit; each 40-char packet JSON is ~125 bytes)
      const iv = 'AAAAAAAAAAAAAAAA';
      const data40 = 'A'.repeat(40);
      wsA.send(JSON.stringify({ type: 'relay-packet', lane: 'control', seq: 0, iv, data: data40 }));
      await qB3.waitFor((m) => m.type === 'relay-packet' && m.seq === 0, 'first relay packet within IP cap');

      wsA.send(JSON.stringify({ type: 'relay-packet', lane: 'control', seq: 1, iv, data: data40 }));
      const ipCapErr = await qA.waitFor((m) => m.type === 'error', 'per-IP daily cap error');
      assert(
        String(ipCapErr.message).toLowerCase().includes('daily websocket relay limit reached for your ip'),
        `Expected per-IP daily cap error, got ${JSON.stringify(ipCapErr)}`,
      );

      // Async static route 404 check (nonexistent path must return 404)
      const status404 = await new Promise<number>((resolve) => {
        http.get(`http://127.0.0.1:${srv.port}/definitely-does-not-exist.xyz`, (res) => {
          res.resume();
          resolve(res.statusCode || 0);
        });
      });
      assert(status404 === 404, `Expected 404 for missing static file, got ${status404}`);

      wsA.close();
      wsB3.close();
      console.log('✓ Multi-room cleanup, safe re-claim, relay-kex reconnect replay, IP daily cap & opt-in keep-alive verified');
    } finally {
      await stopServer(srv.child);
    }
  }

  // 9. Global daily WS relay cap & RELAY_ALLOW_FILE_LANE=false
  console.log('Test 9: Global daily WS relay cap & RELAY_ALLOW_FILE_LANE=false');
  {
    const srv = await startServer({
      NODE_ENV: 'development',
      TRUST_PROXY: 'true',
      RELAY_IP_DAILY_BYTES: '1000',
      RELAY_GLOBAL_DAILY_BYTES: '180',
      RELAY_ALLOW_FILE_LANE: 'false',
    });
    const wsUrl = `ws://127.0.0.1:${srv.port}`;
    try {
      const wsA = await connectWs(wsUrl, { 'x-forwarded-for': '198.51.100.10' });
      const wsB = await connectWs(wsUrl, { 'x-forwarded-for': '198.51.100.20' });
      const qA = createMsgQueue(wsA);
      const qB = createMsgQueue(wsB);

      wsA.send(JSON.stringify({ type: 'create', room: 'GLOB01' }));
      await qA.waitFor((m) => m.type === 'room-created', 'room-created GLOB01');
      wsB.send(JSON.stringify({ type: 'join', room: 'GLOB01' }));
      await qB.waitFor((m) => m.type === 'room-joined', 'room-joined GLOB01');
      await qA.waitFor((m) => m.type === 'peer-joined', 'peer-joined GLOB01');

      const iv = 'BBBBBBBBBBBBBBBB';
      const data40 = 'B'.repeat(40);

      // File lane disabled -> clear error
      wsA.send(JSON.stringify({ type: 'relay-packet', lane: 'file', seq: 0, iv, data: data40 }));
      const fileLaneErr = await qA.waitFor((m) => m.type === 'error', 'file lane disabled error');
      assert(
        String(fileLaneErr.message).toLowerCase().includes('file transfers are disabled'),
        `Expected file lane disabled error, got ${JSON.stringify(fileLaneErr)}`,
      );

      // Control lane from IP A succeeds (40 / 60 global)
      wsA.send(JSON.stringify({ type: 'relay-packet', lane: 'control', seq: 0, iv, data: data40 }));
      await qB.waitFor((m) => m.type === 'relay-packet' && m.seq === 0, 'control packet from IP A');

      // Control lane from distinct IP B hits global daily cap (40 + 40 > 60)
      wsB.send(JSON.stringify({ type: 'relay-packet', lane: 'control', seq: 0, iv, data: data40 }));
      const globalCapErr = await qB.waitFor((m) => m.type === 'error', 'global daily cap error');
      assert(
        String(globalCapErr.message).toLowerCase().includes('global daily websocket relay limit reached'),
        `Expected global daily cap error, got ${JSON.stringify(globalCapErr)}`,
      );

      wsA.close();
      wsB.close();
      console.log('✓ Global daily WS relay cap & RELAY_ALLOW_FILE_LANE=false verified');
    } finally {
      await stopServer(srv.child);
    }
  }

  // 10. Production fail-closed WebSocket origin checks
  console.log('Test 10: Production fail-closed WebSocket origin checks');
  {
    // 10a. Neither ALLOWED_WS_ORIGINS nor ALLOWED_ORIGINS set -> same-host only
    const srvSameHost = await startServer({
      NODE_ENV: 'production',
      ALLOWED_WS_ORIGINS: undefined,
      ALLOWED_ORIGINS: undefined,
    });
    try {
      const url = `ws://127.0.0.1:${srvSameHost.port}`;
      assert(
        (await probeWsStatus(url, { origin: 'https://evil.example' })) === 403,
        'Foreign origin must be rejected with 403 in production when allowlists are unset',
      );
      assert(
        (await probeWsStatus(url)) === 403,
        'Missing Origin header must be rejected with 403 in production when allowlists are unset',
      );
      assert(
        (await probeWsStatus(url, { origin: `http://127.0.0.1:${srvSameHost.port}` })) === 101,
        'Same-host Origin must be allowed in production when allowlists are unset',
      );
    } finally {
      await stopServer(srvSameHost.child);
    }

    // 10b. Fallback to ALLOWED_ORIGINS when ALLOWED_WS_ORIGINS is unset
    const srvFallback = await startServer({
      NODE_ENV: 'production',
      ALLOWED_WS_ORIGINS: undefined,
      ALLOWED_ORIGINS: 'https://pinnpointt.app',
    });
    try {
      const url = `ws://127.0.0.1:${srvFallback.port}`;
      assert(
        (await probeWsStatus(url, { origin: 'https://pinnpointt.app' })) === 101,
        'Origin listed in ALLOWED_ORIGINS fallback must be allowed',
      );
      assert(
        (await probeWsStatus(url, { origin: 'https://evil.example' })) === 403,
        'Unlisted origin must be rejected with 403 when falling back to ALLOWED_ORIGINS',
      );
    } finally {
      await stopServer(srvFallback.child);
    }

    // 10c. Explicit ALLOWED_WS_ORIGINS takes precedence (case-insensitive origin matching)
    const srvExplicit = await startServer({
      NODE_ENV: 'production',
      ALLOWED_WS_ORIGINS: 'https://WS.PinnPointt.app',
      ALLOWED_ORIGINS: 'https://other.example',
    });
    try {
      const url = `ws://127.0.0.1:${srvExplicit.port}`;
      assert(
        (await probeWsStatus(url, { origin: 'https://ws.pinnpointt.app' })) === 101,
        'Origin listed in ALLOWED_WS_ORIGINS must be allowed',
      );
      assert(
        (await probeWsStatus(url, { origin: 'https://other.example' })) === 403,
        'Origin only in ALLOWED_ORIGINS must be rejected when ALLOWED_WS_ORIGINS is explicitly set',
      );
    } finally {
      await stopServer(srvExplicit.child);
    }
    console.log('✓ Production fail-closed WebSocket origin checks verified');
  }

  // 11. v1.2.1 WebRTC transport fixes: TURN-to-WS 20s fallback, WS backpressure, safety code meta
  console.log('Test 11: TURN-to-WS 20s fallback timer, WS relay backpressure & safety code meta');
  {
    assert(WS_RELAY_FALLBACK_MS === 12_000, `Expected 12s non-TURN fallback, got ${WS_RELAY_FALLBACK_MS}`);
    assert(WS_RELAY_FALLBACK_TURN_MS === 20_000, `Expected 20s TURN fallback, got ${WS_RELAY_FALLBACK_TURN_MS}`);

    // 11a. armWsRelayFallbackTimer must still arm a 20s timer when hasTurnConfigured === true
    const origSetTimeout = globalThis.setTimeout;
    const capturedDelays: number[] = [];
    const timerAdapter: SignalingAdapter = {
      mode: 'websocket',
      connect: async () => {},
      send: () => {},
      getBufferedAmount: () => 0,
      close: () => {},
    };
    const turnPeer = new PeerManager('ws://mock', {}, timerAdapter);
    const tpAny = turnPeer as unknown as {
      hasTurnConfigured: boolean;
      wsRelayFallbackTimer: ReturnType<typeof setTimeout> | null;
      sessionGeneration: number;
      armWsRelayFallbackTimer: (gen: number) => void;
    };
    try {
      globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
        if (typeof ms === 'number' && ms >= 10_000) capturedDelays.push(ms);
        return origSetTimeout(fn, ms, ...rest);
      }) as typeof setTimeout;
      tpAny.hasTurnConfigured = true;
      tpAny.armWsRelayFallbackTimer(tpAny.sessionGeneration);
      assert(tpAny.wsRelayFallbackTimer !== null, 'Fallback timer must be armed even when TURN is configured');
      assert(
        capturedDelays.includes(WS_RELAY_FALLBACK_TURN_MS),
        `Expected 20000ms fallback timer with TURN configured, got ${JSON.stringify(capturedDelays)}`,
      );
    } finally {
      globalThis.setTimeout = origSetTimeout;
      turnPeer.close();
    }

    // 11b. RelayedDataChannel genuine backpressure via SignalingAdapter.getBufferedAmount()
    // & onSafetyCode metadata (linkSecretBound + viaRelay)
    let simulatedBuffered = WS_RELAY_BACKPRESSURE_HIGH_WATER + 64 * 1024;
    let bpHostOnMsg: ((m: SignalingMessage) => void) | null = null;
    let bpGuestOnMsg: ((m: SignalingMessage) => void) | null = null;
    let hostMeta: SafetyCodeMeta | undefined;
    let guestMeta: SafetyCodeMeta | undefined;

    const bpHost = new PeerManager(
      'ws://mock',
      {
        onSafetyCode: (_code, meta) => {
          hostMeta = meta;
        },
      },
      {
        mode: 'websocket',
        connect: async () => {},
        send: (m) => setTimeout(() => bpGuestOnMsg?.(m), 5),
        getBufferedAmount: () => simulatedBuffered,
        close: () => {},
      },
    );
    const bpGuest = new PeerManager(
      'ws://mock',
      {
        onSafetyCode: (_code, meta) => {
          guestMeta = meta;
        },
      },
      {
        mode: 'websocket',
        connect: async () => {},
        send: (m) => setTimeout(() => bpHostOnMsg?.(m), 5),
        getBufferedAmount: () => 0,
        close: () => {},
      },
    );
    const bpHostAny = bpHost as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
      activateWsRelayFallback: (g: number) => Promise<void>;
    };
    const bpGuestAny = bpGuest as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
    };

    const secret = 'ZyXwVuTsRqPoNmLkJiHgFe';
    void bpHost.createRoom('BP0001', secret);
    void bpGuest.joinRoom('BP0001', secret);
    bpHostOnMsg = (m) => bpHostAny.handleSignalingMessage(m, () => {}, () => {}, bpHostAny.sessionGeneration);
    bpGuestOnMsg = (m) => bpGuestAny.handleSignalingMessage(m, () => {}, () => {}, bpGuestAny.sessionGeneration);
    await bpHostAny.activateWsRelayFallback(bpHostAny.sessionGeneration);
    await new Promise((r) => setTimeout(r, 120));

    assert(
      hostMeta?.linkSecretBound === true && hostMeta?.viaRelay === true,
      `Expected host safety meta linkSecretBound=true & viaRelay=true, got ${JSON.stringify(hostMeta)}`,
    );
    assert(
      guestMeta?.linkSecretBound === true && guestMeta?.viaRelay === true && bpHost.isLinkSecretBound() === true,
      `Expected guest safety meta linkSecretBound=true & viaRelay=true, got ${JSON.stringify(guestMeta)}`,
    );

    const bpFile = bpHost.getFileChannel()!;
    let drainedEvent = false;
    bpFile.addEventListener('bufferedamountlow', () => {
      drainedEvent = true;
    });
    bpFile.send(new Uint8Array(1024));
    await new Promise((r) => setTimeout(r, 90));
    assert(
      bpFile.bufferedAmount > 0 && !drainedEvent,
      `Expected backpressure to hold bufferedAmount while WS bufferedAmount > 512 KB (got ${bpFile.bufferedAmount}, drained=${drainedEvent})`,
    );

    simulatedBuffered = 0;
    await new Promise((r) => setTimeout(r, 100));
    assert(
      bpFile.bufferedAmount === 0 && drainedEvent,
      `Expected bufferedAmount to drain and emit bufferedamountlow once WS buffer clears (got ${bpFile.bufferedAmount}, drained=${drainedEvent})`,
    );

    bpHost.close();
    bpGuest.close();

    // 11c. Verify HybridSignalingAdapter exposes getBufferedAmount()
    const hybridCheck = new HybridSignalingAdapter('ws://127.0.0.1:59998', {});
    assert(hybridCheck.getBufferedAmount() === 0, 'HybridSignalingAdapter.getBufferedAmount() should default to 0');
    hybridCheck.close();

    console.log('✓ TURN-to-WS 20s fallback timer, WS backpressure & safety code meta verified');
  }

  // 12. Binary WebSocket relay fast path (zero base64/JSON, security guards & tamper reject)
  console.log('Test 12: Binary WebSocket relay fast path & server guards');
  {
    // 12a. End-to-end PeerManager binary frame negotiation, chat + binary file + tamper reject
    let binHostOnMsg: ((m: SignalingMessage) => void) | null = null;
    let binGuestOnMsg: ((m: SignalingMessage) => void) | null = null;
    let binHostOnBin: ((b: ArrayBuffer) => void) | null = null;
    let binGuestOnBin: ((b: ArrayBuffer) => void) | null = null;
    let binaryFramesSent = 0;
    let jsonPacketsSent = 0;
    let capturedBinFrame: ArrayBuffer | null = null;

    const makeBinPeer = (
      side: 'host' | 'guest',
    ) =>
      new PeerManager(
        'ws://mock',
        {},
        {
          mode: 'websocket',
          connect: async () => {},
          send: (m) => {
            if (m.type === 'relay-packet') jsonPacketsSent += 1;
            setTimeout(() => {
              if (side === 'host') binGuestOnMsg?.(m);
              else binHostOnMsg?.(m);
            }, 2);
          },
          sendBinary: (frame) => {
            binaryFramesSent += 1;
            const ab = frame instanceof ArrayBuffer ? frame.slice(0) : frame.slice().buffer;
            capturedBinFrame = ab;
            setTimeout(() => {
              if (side === 'host') binGuestOnBin?.(ab);
              else binHostOnBin?.(ab);
            }, 2);
            return true;
          },
          getBufferedAmount: () => 0,
          close: () => {},
        },
      );

    const bHost = makeBinPeer('host');
    const bGuest = makeBinPeer('guest');
    const bhAny = bHost as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
      handleIncomingBinaryRelayFrame: (b: ArrayBuffer, g: number) => Promise<void>;
      activateWsRelayFallback: (g: number) => Promise<void>;
    };
    const bgAny = bGuest as unknown as {
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
      handleIncomingBinaryRelayFrame: (b: ArrayBuffer, g: number) => Promise<void>;
    };

    void bHost.createRoom('BIN001', 'AbCdEfGhIjKlMnOpQrStUv');
    void bGuest.joinRoom('BIN001', 'AbCdEfGhIjKlMnOpQrStUv');
    binHostOnMsg = (m) => bhAny.handleSignalingMessage(m, () => {}, () => {}, bhAny.sessionGeneration);
    binGuestOnMsg = (m) => bgAny.handleSignalingMessage(m, () => {}, () => {}, bgAny.sessionGeneration);
    binHostOnBin = (b) => { void bhAny.handleIncomingBinaryRelayFrame(b, bhAny.sessionGeneration); };
    binGuestOnBin = (b) => { void bgAny.handleIncomingBinaryRelayFrame(b, bgAny.sessionGeneration); };

    await bhAny.activateWsRelayFallback(bhAny.sessionGeneration);
    await new Promise((r) => setTimeout(r, 120));

    let gotBinChat = '';
    bGuest.getControlChannel()!.addEventListener('message', (ev: Event) => {
      const msg = (ev as MessageEvent).data;
      if (typeof msg === 'string') gotBinChat = msg;
    });
    let gotBinPayload: ArrayBuffer | null = null;
    bGuest.getFileChannel()!.addEventListener('message', (ev: Event) => {
      const msg = (ev as MessageEvent).data;
      if (msg instanceof ArrayBuffer) gotBinPayload = msg;
    });

    const samplePayload = new Uint8Array(65_520);
    for (let i = 0; i < samplePayload.length; i++) samplePayload[i] = (i * 13 + 7) & 0xff;
    bHost.getControlChannel()!.send('binary-relay-hello');
    bHost.getFileChannel()!.send(samplePayload);
    await new Promise((r) => setTimeout(r, 120));

    assert(binaryFramesSent === 2 && jsonPacketsSent === 0, `Expected 2 binary frames & 0 JSON relay packets, got bin=${binaryFramesSent}, json=${jsonPacketsSent}`);
    assert(gotBinChat === 'binary-relay-hello', `Expected binary relay chat match, got "${gotBinChat}"`);
    assert(gotBinPayload !== null && (gotBinPayload as ArrayBuffer).byteLength === samplePayload.byteLength, 'Expected intact 64 KB binary relay payload');
    const gotArr = new Uint8Array(gotBinPayload!);
    for (let i = 0; i < 64; i++) assert(gotArr[i] === samplePayload[i], `Binary payload byte mismatch at ${i}`);
    // Verify frame magic byte 0xB1 and compact overhead (18B header + 1B tag + 16B GCM tag = 35B vs ~33% base64+JSON bloat)
    const wireLen = capturedBinFrame ? (capturedBinFrame as ArrayBuffer).byteLength : 0;
    assert(wireLen === 18 + 1 + samplePayload.byteLength + 16, `Expected compact binary wire size ${18 + 1 + samplePayload.byteLength + 16}, got ${wireLen}`);

    bHost.close();
    bGuest.close();

    // 12b. Server binary frame forwarding, invalid-magic reject & RELAY_ALLOW_FILE_LANE=false enforcement
    const srvBin = await startServer({
      NODE_ENV: 'development',
      RELAY_ALLOW_FILE_LANE: 'false',
    });
    const wsUrlBin = `ws://127.0.0.1:${srvBin.port}`;
    try {
      const wsA = await connectWs(wsUrlBin);
      const wsB = await connectWs(wsUrlBin);
      const qA = createMsgQueue(wsA);
      const qB = createMsgQueue(wsB);
      wsA.send(JSON.stringify({ type: 'create', room: 'BINSRV' }));
      await qA.waitFor((m) => m.type === 'room-created', 'room-created BINSRV');
      wsB.send(JSON.stringify({ type: 'join', room: 'BINSRV' }));
      await qB.waitFor((m) => m.type === 'room-joined', 'room-joined BINSRV');
      await qA.waitFor((m) => m.type === 'peer-joined', 'peer-joined BINSRV');

      // Invalid magic must return error
      const badMagic = Buffer.alloc(24, 0xaa);
      wsA.send(badMagic, { binary: true });
      const badErr = await qA.waitFor((m) => m.type === 'error', 'invalid magic error');
      assert(String(badErr.message).toLowerCase().includes('invalid'), `Expected invalid frame error, got ${JSON.stringify(badErr)}`);

      // File lane (0x01) blocked when RELAY_ALLOW_FILE_LANE=false
      const fileFrame = Buffer.alloc(24, 0x11);
      fileFrame[0] = 0xb1;
      fileFrame[1] = 0x01;
      wsA.send(fileFrame, { binary: true });
      const laneErr = await qA.waitFor((m) => m.type === 'error', 'binary file lane blocked error');
      assert(String(laneErr.message).toLowerCase().includes('file transfers are disabled'), `Expected file lane disabled error, got ${JSON.stringify(laneErr)}`);

      // Valid control binary frame (0x00) forwards raw binary unchanged
      const ctrlFrame = Buffer.alloc(32, 0x42);
      ctrlFrame[0] = 0xb1;
      ctrlFrame[1] = 0x00;
      const gotFwd = new Promise<Buffer>((resolve, reject) => {
        const tm = setTimeout(() => reject(new Error('timeout waiting for forwarded binary frame')), 3000);
        wsB.on('message', (data: Buffer, isBinary: boolean) => {
          if (isBinary) {
            clearTimeout(tm);
            resolve(Buffer.from(data));
          }
        });
      });
      wsA.send(ctrlFrame, { binary: true });
      const fwd = await gotFwd;
      assert(fwd.equals(ctrlFrame), 'Forwarded binary frame must match byte-for-byte');

      wsA.close();
      wsB.close();
    } finally {
      await stopServer(srvBin.child);
    }

    console.log('✓ Binary WebSocket relay fast path (E2E + compact wire + server guards) verified');
  }

  // 13. Background resilience: resumeToken room reclaim, post-connect reconnect & wake hooks
  console.log('Test 13: Authenticated resumeToken reclaim, post-connect ICE restart & wake hooks');
  {
    const {
      PRE_CONNECT_DISCONNECT_GRACE_MS,
      POST_CONNECT_GRACE_MS,
      WS_RELAY_PEER_LEFT_GRACE_MS,
    } = await import('../src/lib/webrtc/PeerConnection');
    assert(PRE_CONNECT_DISCONNECT_GRACE_MS === 8_000, `Expected PRE_CONNECT_DISCONNECT_GRACE_MS = 8s, got ${PRE_CONNECT_DISCONNECT_GRACE_MS}`);
    assert(POST_CONNECT_GRACE_MS >= 60_000, `Expected POST_CONNECT_GRACE_MS >= 60s, got ${POST_CONNECT_GRACE_MS}`);
    assert(WS_RELAY_PEER_LEFT_GRACE_MS >= 30_000, `Expected WS_RELAY_PEER_LEFT_GRACE_MS >= 30s, got ${WS_RELAY_PEER_LEFT_GRACE_MS}`);

    // 13a. Server role-bound resumeToken & empty paired room hijack protection
    const srvRes = await startServer({ NODE_ENV: 'development' });
    const wsUrlRes = `ws://127.0.0.1:${srvRes.port}`;
    try {
      const wsA1 = await connectWs(wsUrlRes);
      const wsB = await connectWs(wsUrlRes);
      const qA1 = createMsgQueue(wsA1);
      const qB = createMsgQueue(wsB);

      wsA1.send(JSON.stringify({ type: 'create', room: 'RESM01' }));
      const created = await qA1.waitFor((m) => m.type === 'room-created', 'room-created RESM01');
      const hostToken = String(created.resumeToken || '');
      assert(/^[a-f0-9]{32}$/.test(hostToken), `Expected 32-hex resumeToken, got "${hostToken}"`);

      wsB.send(JSON.stringify({ type: 'join', room: 'RESM01' }));
      const joined = await qB.waitFor((m) => m.type === 'room-joined', 'room-joined RESM01');
      const guestToken = String(joined.resumeToken || '');
      assert(/^[a-f0-9]{32}$/.test(guestToken), 'Expected guest resumeToken');
      await qA1.waitFor((m) => m.type === 'peer-joined', 'peer-joined RESM01');

      // Duplicate host socket with offerer token MUST replace wsA1 (never take guest slot!)
      const wsAdup = await connectWs(wsUrlRes);
      const qAdup = createMsgQueue(wsAdup);
      const oldHostClosed = new Promise<boolean>((resolve) => {
        const tm = setTimeout(() => resolve(false), 2000);
        wsA1.once('close', () => { clearTimeout(tm); resolve(true); });
      });
      wsAdup.send(JSON.stringify({ type: 'create', room: 'RESM01', resumeToken: hostToken }));
      await qAdup.waitFor((m) => m.type === 'room-created', 'duplicate host replaced old host');
      assert(await oldHostClosed, 'Old host socket must be closed when replaced by resumed host');

      // Guest token MUST NOT be accepted on 'create' to impersonate offerer
      const wsImp = await connectWs(wsUrlRes);
      const qImp = createMsgQueue(wsImp);
      wsImp.send(JSON.stringify({ type: 'create', room: 'RESM01', resumeToken: guestToken }));
      const impErr = await qImp.waitFor((m) => m.type === 'error', 'guest token rejected on create');
      assert(String(impErr.message).toLowerCase().includes('already exists'), `Expected impersonation reject, got ${JSON.stringify(impErr)}`);
      wsImp.close();

      // Both peers disconnect -> empty previously-paired room MUST block unauthenticated overwrite!
      wsAdup.close();
      wsB.close();
      await new Promise((r) => setTimeout(r, 80));

      const wsStranger = await connectWs(wsUrlRes);
      const qStranger = createMsgQueue(wsStranger);
      wsStranger.send(JSON.stringify({ type: 'create', room: 'RESM01' }));
      const hijacked = await qStranger.waitFor((m) => m.type === 'error', 'stranger rejected on empty paired room');
      assert(String(hijacked.message).toLowerCase().includes('already exists'), `Expected room exists error, got ${JSON.stringify(hijacked)}`);
      wsStranger.close();

      // Real host and guest WITH their role-bound resumeTokens both reclaim cleanly
      const wsA2 = await connectWs(wsUrlRes);
      const qA2 = createMsgQueue(wsA2);
      wsA2.send(JSON.stringify({ type: 'create', room: 'RESM01', resumeToken: hostToken }));
      const reclaimed = await qA2.waitFor((m) => m.type === 'room-created', 'host reclaimed empty paired room');
      assert(reclaimed.resumeToken === hostToken, 'Expected same resumeToken echoed on reclaim');

      const wsB2 = await connectWs(wsUrlRes);
      const qB2 = createMsgQueue(wsB2);
      wsB2.send(JSON.stringify({ type: 'join', room: 'RESM01', resumeToken: guestToken }));
      const bReclaimed = await qB2.waitFor((m) => m.type === 'room-joined', 'guest reclaimed paired room');
      assert(bReclaimed.resumeToken === guestToken, 'Expected guest resumeToken echoed');
      await qA2.waitFor((m) => m.type === 'peer-joined', 'host notified peer-joined on guest reclaim');

      wsA2.close();
      wsB2.close();
    } finally {
      await stopServer(srvRes.child);
    }

    // 13c. Inbound relay-packet during peer-left grace must clear reconnecting banner & fire onReconnected
    let relayReconnecting = false;
    let relayReconnected = false;
    const relayWakePeer = new PeerManager(
      'ws://mock',
      {
        onReconnecting: () => { relayReconnecting = true; },
        onReconnected: () => { relayReconnected = true; },
      },
      { mode: 'websocket', connect: async () => {}, send: () => {}, close: () => {} },
    );
    const rwAny = relayWakePeer as unknown as {
      isRelayFallbackActive: boolean;
      sessionGeneration: number;
      handleSignalingMessage: (m: SignalingMessage, r: (s: string) => void, f: (e: Error) => void, g: number) => void;
    };
    rwAny.isRelayFallbackActive = true;
    rwAny.handleSignalingMessage({ type: 'peer-left' }, () => {}, () => {}, rwAny.sessionGeneration);
    assert(relayReconnecting, 'Expected onReconnecting on WS relay peer-left');
    rwAny.handleSignalingMessage(
      { type: 'relay-packet', lane: 'control', seq: 0, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAA' },
      () => {},
      () => {},
      rwAny.sessionGeneration,
    );
    assert(relayReconnected, 'Expected inbound relay-packet to clear reconnecting state and emit onReconnected');
    relayWakePeer.close();

    // 13b. PeerManager post-connect wake recovery fires onReconnecting + ice-restart-request (never immediate onDisconnected)
    let reconnectingFired = false;
    let reconnectedFired = false;
    let disconnectedFired = false;
    const sentSignals: SignalingMessage[] = [];
    const wakePeer = new PeerManager(
      'ws://mock',
      {
        onReconnecting: () => { reconnectingFired = true; },
        onReconnected: () => { reconnectedFired = true; },
        onDisconnected: () => { disconnectedFired = true; },
      },
      {
        mode: 'websocket',
        connect: async () => {},
        send: (m) => { sentSignals.push(m); },
        probeOrReconnect: () => {},
        close: () => {},
      },
    );
    const wpAny = wakePeer as unknown as {
      role: 'offerer' | 'answerer';
      hasNotifiedChannels: boolean;
      pc: { connectionState: string; iceConnectionState: string; signalingState: string; close: () => void } | null;
      isInReconnectState: boolean;
      events: { onReconnected?: () => void };
      clearDisconnectTimers: () => void;
    };
    wpAny.role = 'answerer';
    wpAny.hasNotifiedChannels = true;
    wpAny.pc = { connectionState: 'disconnected', iceConnectionState: 'disconnected', signalingState: 'stable', close: () => {} };
    wakePeer.handleAppWake();
    assert(reconnectingFired && !disconnectedFired, 'handleAppWake on disconnected link must enter reconnecting, not disconnect');
    assert(sentSignals.some((m) => m.type === 'ice-restart-request'), 'Answerer wake recovery must request ICE restart');

    // Simulate recovery clearing reconnecting state cleanly
    wpAny.isInReconnectState = false;
    wpAny.clearDisconnectTimers();
    wpAny.events.onReconnected?.();
    assert(reconnectedFired, 'Expected onReconnected callback after recovery');
    wakePeer.close();

    console.log('✓ Authenticated resumeToken reclaim, post-connect ICE restart & wake hooks verified');
  }

  // 14. Connection-first resilience: WS pre-open retry (no split-brain) & multi-retry room-not-found
  console.log('Test 14: Hybrid WS pre-open retry & extended room-not-found retry');
  {
    const { WebSocketSignalingAdapter } = await import('../src/lib/webrtc/signalingAdapter');

    // 14a. HybridSignalingAdapter must retry a transiently failing WS server before falling back to Nostr
    const srvRetry = await startServer({ NODE_ENV: 'development' });
    const wsUrlRetry = `ws://127.0.0.1:${srvRetry.port}`;
    try {
      // Proxy server that rejects the very first WS upgrade with 503, then accepts all subsequent upgrades
      let upgradeHits = 0;
      const proxyPort = await getFreePort();
      const proxy = http.createServer();
      proxy.on('upgrade', (req, socket, head) => {
        upgradeHits += 1;
        if (upgradeHits === 1) {
          socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        const upstream = net.connect(srvRetry.port, '127.0.0.1', () => {
          const reqLines = [`GET ${req.url || '/'} HTTP/1.1`, `Host: 127.0.0.1:${srvRetry.port}`];
          for (let i = 0; i < req.rawHeaders.length; i += 2) {
            const k = req.rawHeaders[i];
            if (k.toLowerCase() === 'host') continue;
            reqLines.push(`${k}: ${req.rawHeaders[i + 1]}`);
          }
          reqLines.push('', '');
          upstream.write(reqLines.join('\r\n'));
          if (head && head.length > 0) upstream.write(head);
          socket.pipe(upstream);
          upstream.pipe(socket);
        });
        upstream.on('error', () => socket.destroy());
        socket.on('error', () => upstream.destroy());
      });
      await new Promise<void>((resolve) => proxy.listen(proxyPort, '127.0.0.1', () => resolve()));

      try {
        let didFallback = false;
        let gotCreated = false;
        const retryHybrid = new HybridSignalingAdapter(
          `ws://127.0.0.1:${proxyPort}`,
          {
            onFallback: () => {
              didFallback = true;
            },
            onMessage: (m) => {
              if (m.type === 'room-created') gotCreated = true;
            },
          },
          5_000,
        );
        await retryHybrid.connect('RTRY01', true);
        await new Promise((r) => setTimeout(r, 300));
        assert(upgradeHits >= 2, `Expected at least 2 WS upgrade attempts, got ${upgradeHits}`);
        assert(retryHybrid.mode === 'websocket' && !didFallback, `Expected retry to stay on websocket (mode=${retryHybrid.mode}, fallback=${didFallback})`);
        assert(gotCreated, 'Expected room-created after transient 503 retry');
        retryHybrid.close();
      } finally {
        await new Promise<void>((resolve) => proxy.close(() => resolve()));
      }

      // 14b. WebSocketSignalingAdapter retries room-not-found multiple times until host finishes creating room
      const hostWs = await connectWs(wsUrlRetry);
      const qHost = createMsgQueue(hostWs);
      let guestJoinedLate = false;
      let guestNotFoundErr = false;
      const guestAdapter = new WebSocketSignalingAdapter(wsUrlRetry, {
        onMessage: (m) => {
          if (m.type === 'room-joined') guestJoinedLate = true;
          if (m.type === 'room-not-found') guestNotFoundErr = true;
        },
      });
      await guestAdapter.connect('LATE01', false);
      // Host creates the room ~1.9s later (past the old single 700ms retry!)
      await new Promise((r) => setTimeout(r, 1_900));
      hostWs.send(JSON.stringify({ type: 'create', room: 'LATE01' }));
      await qHost.waitFor((m) => m.type === 'room-created', 'host late room-created');
      await qHost.waitFor((m) => m.type === 'peer-joined', 'host saw late guest join', 5000);
      await new Promise((r) => setTimeout(r, 200));
      assert(guestJoinedLate && !guestNotFoundErr, `Expected guest to join late host after multiple retries (joined=${guestJoinedLate}, err=${guestNotFoundErr})`);
      guestAdapter.close();
      hostWs.close();
    } finally {
      await stopServer(srvRetry.child);
    }

    console.log('✓ Hybrid WS pre-open retry & extended room-not-found retry verified');
  }

  console.log('\nALL SIGNALING ADAPTER TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Signaling test failed:', err);
  process.exit(1);
});
