/**
 * WebRTC PeerConnection wrapper with WebSocket-based signaling.
 *
 * Manages the full lifecycle of a peer-to-peer connection:
 *   1. Connects to the signaling server via WebSocket
 *   2. Creates or joins a room
 *   3. Negotiates SDP offer/answer
 *   4. Exchanges ICE candidates
 *   5. Establishes a reliable RTCDataChannel
 */

import { generateRoomCode } from '../crypto';
import {
  type SignalingAdapter,
  type SignalingMessage,
  type SignalingMode,
  HybridSignalingAdapter,
} from './signalingAdapter';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PeerRole = 'offerer' | 'answerer';

export type PeerConnectionStage =
  | 'connecting-server'
  | 'joining-room'
  | 'negotiating'
  | 'opening-channels';

export interface PeerTelemetry {
  iceConnectionState: string;
  openDataChannels: number;
  localCandidateTypes: string[];
  remoteCandidateTypes: string[];
}

export interface PeerEvents {
  onConnected?: () => void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
  onStageChange?: (stage: PeerConnectionStage, label: string) => void;
  onTelemetry?: (line: string, data: PeerTelemetry) => void;
}

// ---------------------------------------------------------------------------
// Constants & ICE / TURN Configuration
// ---------------------------------------------------------------------------

/**
 * Returns a resilient RTCConfiguration combining fast STUN hole-punching
 * with OpenRelay TURN fallbacks (UDP + TCP 443 / TLS) for symmetric CGNAT,
 * mobile cellular data, VPNs, and enterprise firewalls.
 * Optional VITE_TURN_URL / VITE_TURN_USERNAME / VITE_TURN_CREDENTIAL env vars
 * can supply a custom TURN relay without code changes.
 */
export const getRtcConfiguration = (): RTCConfiguration => {
  const env = (
    import.meta as unknown as {
      env?: {
        VITE_TURN_URL?: string;
        VITE_TURN_USERNAME?: string;
        VITE_TURN_CREDENTIAL?: string;
      };
    }
  )?.env;

  const iceServers: RTCIceServer[] = [
    // STUN servers for direct P2P when endpoints allow hole-punching
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun.cloudflare.com:3478',
      ],
    },
  ];

  if (env?.VITE_TURN_URL) {
    iceServers.push({
      urls: env.VITE_TURN_URL.split(',').map((u) => u.trim()).filter(Boolean),
      username: env.VITE_TURN_USERNAME,
      credential: env.VITE_TURN_CREDENTIAL,
    });
  }

  // Free OpenRelay TURN servers for fallback when direct P2P is blocked
  iceServers.push({
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
      'turns:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  });

  return {
    iceServers,
    iceCandidatePoolSize: 10,
    iceTransportPolicy: 'all', // Allows both direct host/srflx candidates and TURN relay
    bundlePolicy: 'max-bundle',
  };
};

function extractCandidateType(candidateStr?: string): string | null {
  if (!candidateStr) return null;
  const match = candidateStr.match(/\btyp\s+(\S+)/);
  return match ? match[1] : null;
}

const CONTROL_CHANNEL_LABEL = 'control';
const FILE_CHANNEL_LABEL = 'file';

// ---------------------------------------------------------------------------
// PeerManager
// ---------------------------------------------------------------------------

export class PeerManager {
  private readonly signalingUrl: string;
  private roomCode: string = '';

  private adapter: SignalingAdapter | null = null;
  private pc: RTCPeerConnection | null = null;
  private controlChannel: RTCDataChannel | null = null;
  private fileChannel: RTCDataChannel | null = null;
  public role: PeerRole | null = null;

  private dataChannelCallback: ((channel: RTCDataChannel) => void) | null = null;
  private channelsReadyCallback: ((control: RTCDataChannel, file: RTCDataChannel) => void) | null = null;
  private hasNotifiedChannels = false;
  private events: PeerEvents = {};

  /** Queues ICE candidates that arrive before the remote description is set. */
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private remoteDescriptionSet = false;
  private isClosedManually = false;
  private disconnectGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private iceFailureTimer: ReturnType<typeof setTimeout> | null = null;
  private iceRestartAttempts = 0;
  private localCandidateTypes = new Set<string>();
  private remoteCandidateTypes = new Set<string>();

  constructor(signalingUrl: string, events?: PeerEvents, adapter?: SignalingAdapter) {
    this.signalingUrl = signalingUrl;
    if (events) {
      this.events = events;
    }
    if (adapter) {
      this.adapter = adapter;
    }
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /** Sets or updates event callbacks. */
  setEvents(events: PeerEvents): void {
    this.events = { ...this.events, ...events };
  }

  /** Gets active signaling mode ('websocket' or 'serverless'). */
  getSignalingMode(): SignalingMode | null {
    return this.adapter?.mode ?? null;
  }

  /** Register a handler for when the control channel is established (legacy compat). */
  onDataChannel(callback: (channel: RTCDataChannel) => void): void {
    this.dataChannelCallback = callback;
    if (this.controlChannel && this.controlChannel.readyState === 'open') {
      callback(this.controlChannel);
    }
  }

  /** Register a handler for when both dedicated control and file channels are open. */
  onChannelsReady(callback: (control: RTCDataChannel, file: RTCDataChannel) => void): void {
    this.channelsReadyCallback = callback;
    if (
      this.controlChannel &&
      this.controlChannel.readyState === 'open' &&
      this.fileChannel &&
      this.fileChannel.readyState === 'open'
    ) {
      callback(this.controlChannel, this.fileChannel);
    }
  }

  /** Returns the control JSON DataChannel, or null if not yet established. */
  getDataChannel(): RTCDataChannel | null {
    return this.controlChannel;
  }

  getControlChannel(): RTCDataChannel | null {
    return this.controlChannel;
  }

  getFileChannel(): RTCDataChannel | null {
    return this.fileChannel;
  }

  getPeerConnection(): RTCPeerConnection | null {
    return this.pc;
  }

  /** Returns the current room code. */
  getRoomCode(): string {
    return this.roomCode;
  }

  /**
   * Creates a room on the signaling adapter.
   * The caller becomes the **offerer** — they will create the SDP offer once a
   * peer joins.
   */
  createRoom(code?: string): Promise<string> {
    this.role = 'offerer';
    this.roomCode = (code || generateRoomCode()).replace(/\s+/g, '').toUpperCase();
    this.isClosedManually = false;
    this.pendingCandidates = [];

    return new Promise<string>((resolve, reject) => {
      this.setupSignaling(true, resolve, reject);
    });
  }

  /**
   * Joins an existing room.
   * The caller becomes the **answerer** — they will receive the SDP offer and
   * respond with an answer.
   */
  joinRoom(code: string): Promise<void> {
    this.role = 'answerer';
    this.roomCode = code.replace(/\s+/g, '').toUpperCase();
    this.isClosedManually = false;
    this.pendingCandidates = [];

    return new Promise<void>((resolve, reject) => {
      this.setupSignaling(false, () => resolve(), reject);
    });
  }

  /** Tear down the connection and all resources. */
  close(): void {
    this.isClosedManually = true;
    this.events = {}; // Detach event callbacks to prevent error transitions on intentional closure

    if (this.disconnectGraceTimer) {
      clearTimeout(this.disconnectGraceTimer);
      this.disconnectGraceTimer = null;
    }
    if (this.iceFailureTimer) {
      clearTimeout(this.iceFailureTimer);
      this.iceFailureTimer = null;
    }

    try {
      this.controlChannel?.close();
    } catch {}
    this.controlChannel = null;

    try {
      this.fileChannel?.close();
    } catch {}
    this.fileChannel = null;
    this.hasNotifiedChannels = false;

    this.pc?.close();
    this.pc = null;

    if (this.adapter) {
      try {
        this.adapter.close();
      } catch {}
      this.adapter = null;
    }

    this.remoteDescriptionSet = false;
    this.pendingCandidates = [];
  }

  // -----------------------------------------------------------------------
  // Signaling
  // -----------------------------------------------------------------------

  private setupSignaling(
    isCreate: boolean,
    onRoomReady: (code: string) => void,
    onFail: (err: Error) => void,
  ): void {
    this.events.onStageChange?.('connecting-server', 'Connecting to server...');

    if (!this.adapter) {
      this.adapter = new HybridSignalingAdapter(this.signalingUrl, {
        onOpen: () => {
          this.events.onStageChange?.('joining-room', 'Joining room...');
        },
        onMessage: (msg: SignalingMessage) => {
          this.handleSignalingMessage(msg, onRoomReady, onFail);
        },
        onError: (err: Error) => {
          if (this.controlChannel && this.controlChannel.readyState === 'open') {
            console.log('[PeerConnection] Signaling error, but P2P WebRTC DataChannel is active.');
            return;
          }
          console.warn('[PeerConnection] Signaling error:', err.message);
          if (!this.pc || this.pc.connectionState === 'new') {
            const mapped =
              err.message.toLowerCase().includes('websocket') ||
              err.message.toLowerCase().includes('failed to fetch')
                ? new Error('Cannot reach pairing server')
                : err;
            this.events.onError?.(mapped);
            onFail(mapped);
          }
        },
        onClose: () => {
          console.log('[PeerConnection] Signaling closed. WebRTC connectionState:', this.pc?.connectionState);
          // Signaling socket closure should NEVER terminate an active P2P session or an ongoing WebRTC ICE negotiation!
        },
        onFallback: (reason, mode) => {
          console.log(`[PeerConnection] Hybrid signaling fallback: ${reason} (mode: ${mode})`);
        },
      });
    }

    this.adapter
      .connect(this.roomCode, isCreate)
      .catch((err) => {
        onFail(err instanceof Error ? err : new Error(String(err)));
      });
  }

  private handleSignalingMessage(
    msg: SignalingMessage,
    onRoomReady: (code: string) => void,
    onFail: (err: Error) => void,
  ): void {
    switch (msg.type) {
      case 'room-created':
        onRoomReady(msg.room ?? this.roomCode);
        break;

      case 'room-joined':
        this.events.onStageChange?.('joining-room', 'Joining room...');
        break;

      case 'room-not-found': {
        const err = new Error(
          'Room not found. Check the code and ensure the other device is still open.',
        );
        this.events.onError?.(err);
        onFail(err);
        break;
      }

      case 'peer-joined':
        // Avoid tearing down an active or in-progress connection if WS signaling reconnected mid-session.
        if (this.pc && (this.pc.connectionState === 'connected' || this.pc.connectionState === 'connecting')) {
          return;
        }
        this.events.onStageChange?.('negotiating', 'Peer found, negotiating link...');
        // A peer joined. If we are the offerer, start the WebRTC handshake.
        if (this.role === 'offerer') {
          if (this.pc && this.pc.signalingState !== 'closed') {
            void this.performIceRestart();
          } else {
            this.startAsOfferer().catch((e) => {
              const err = e instanceof Error ? e : new Error(String(e));
              this.events.onError?.(err);
              onFail(err);
            });
          }
        }
        break;

      case 'offer':
        this.events.onStageChange?.('negotiating', 'Peer found, negotiating link...');
        if (this.role === 'answerer' && msg.sdp) {
          this.handleOffer(msg.sdp, onRoomReady).catch((e) => {
            const err = e instanceof Error ? e : new Error(String(e));
            this.events.onError?.(err);
            onFail(err);
          });
        }
        break;

      case 'ice-restart-request':
        if (this.role === 'offerer' && this.pc && this.pc.signalingState !== 'closed') {
          void this.performIceRestart();
        }
        break;

      case 'answer':
        if (this.role === 'offerer' && msg.sdp) {
          this.handleAnswer(msg.sdp).catch((e) => {
            const err = e instanceof Error ? e : new Error(String(e));
            this.events.onError?.(err);
          });
        }
        break;

      case 'ice-candidate':
        if (msg.candidate) {
          this.addIceCandidate(msg.candidate);
        }
        break;

      case 'peer-left':
        if (this.controlChannel && this.controlChannel.readyState === 'open') {
          console.log('[PeerConnection] Signaling peer-left received, but P2P WebRTC DataChannel is still active.');
          return;
        }
        if (this.pc && (this.pc.connectionState === 'connected' || this.pc.connectionState === 'connecting')) {
          console.log('[PeerConnection] Signaling peer-left received, but WebRTC connectionState is active.');
          return;
        }
        this.events.onDisconnected?.();
        break;

      case 'pong':
        // Heartbeat acknowledged by signaling relay
        break;

      case 'error': {
        const err = new Error(msg.message ?? 'Signaling error');
        this.events.onError?.(err);
        onFail(err);
        break;
      }
    }
  }

  // -----------------------------------------------------------------------
  // WebRTC negotiation
  // -----------------------------------------------------------------------

  private emitTelemetry(): void {
    const iceConnectionState = this.pc?.iceConnectionState || 'new';
    const openDataChannels =
      (this.controlChannel?.readyState === 'open' ? 1 : 0) +
      (this.fileChannel?.readyState === 'open' ? 1 : 0);
    const localTypes = Array.from(this.localCandidateTypes);
    const remoteTypes = Array.from(this.remoteCandidateTypes);
    const line = `ICE: ${iceConnectionState} · DC: ${openDataChannels}/2 · Local: ${
      localTypes.length > 0 ? localTypes.join(',') : 'none'
    } · Remote: ${remoteTypes.length > 0 ? remoteTypes.join(',') : 'none'}`;
    this.events.onTelemetry?.(line, {
      iceConnectionState,
      openDataChannels,
      localCandidateTypes: localTypes,
      remoteCandidateTypes: remoteTypes,
    });
  }

  private createPeerConnection(): RTCPeerConnection {
    this.remoteDescriptionSet = false;
    this.iceRestartAttempts = 0;
    this.localCandidateTypes.clear();
    this.remoteCandidateTypes.clear();

    const pc = new RTCPeerConnection(getRtcConfiguration());

    const clearFailureTimers = () => {
      if (this.iceFailureTimer) {
        clearTimeout(this.iceFailureTimer);
        this.iceFailureTimer = null;
      }
    };

    const scheduleFailureError = () => {
      if (this.iceFailureTimer || this.isClosedManually) return;
      // Allow up to 6s for TURN relay allocation / peer ICE restart before reporting failure.
      this.iceFailureTimer = setTimeout(() => {
        this.iceFailureTimer = null;
        if (this.isClosedManually || !this.pc) return;
        const st = this.pc.connectionState;
        const iceSt = this.pc.iceConnectionState;
        if (st === 'failed' || iceSt === 'failed') {
          this.events.onError?.(
            new Error(
              'Connection could not be established even with TURN relay. Try switching networks, disabling strict VPN/firewall rules, or connecting both devices to the same Wi-Fi.',
            ),
          );
        }
      }, 6000);
    };

    pc.addEventListener('icecandidate', (event) => {
      if (event.candidate) {
        const typ = extractCandidateType(event.candidate.candidate);
        if (typ) {
          this.localCandidateTypes.add(typ);
          this.emitTelemetry();
        }
        this.send({ type: 'ice-candidate', candidate: event.candidate.toJSON() });
      }
    });

    pc.addEventListener('connectionstatechange', () => {
      console.log(`[PeerConnection] Connection state: ${pc.connectionState}`);
      switch (pc.connectionState) {
        case 'connecting':
          clearFailureTimers();
          this.events.onStageChange?.('opening-channels', 'Opening data channels...');
          this.emitTelemetry();
          break;
        case 'connected':
          clearFailureTimers();
          if (this.disconnectGraceTimer) {
            clearTimeout(this.disconnectGraceTimer);
            this.disconnectGraceTimer = null;
          }
          this.emitTelemetry();
          this.maybeNotifyConnected();
          break;
        case 'disconnected':
          this.emitTelemetry();
          if (!this.disconnectGraceTimer) {
            this.disconnectGraceTimer = setTimeout(() => {
              this.disconnectGraceTimer = null;
              if (this.pc && this.pc.connectionState === 'disconnected') {
                console.log('[PeerConnection] Connection remained disconnected after grace period');
                this.events.onDisconnected?.();
              }
            }, 8000);
          }
          break;
        case 'failed':
          this.emitTelemetry();
          if (this.iceRestartAttempts < 2) {
            if (this.role === 'offerer') {
              void this.performIceRestart();
            } else {
              // Answerer asks offerer to renegotiate ICE with relay fallback instead of dying immediately
              this.iceRestartAttempts += 1;
              this.send({ type: 'ice-restart-request' });
              scheduleFailureError();
            }
          } else {
            scheduleFailureError();
          }
          break;
        case 'closed':
          clearFailureTimers();
          if (this.disconnectGraceTimer) {
            clearTimeout(this.disconnectGraceTimer);
            this.disconnectGraceTimer = null;
          }
          this.events.onDisconnected?.();
          break;
      }
    });

    pc.addEventListener('iceconnectionstatechange', () => {
      this.emitTelemetry();
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        clearFailureTimers();
      } else if (pc.iceConnectionState === 'failed') {
        if (this.iceRestartAttempts < 2) {
          if (this.role === 'offerer') {
            void this.performIceRestart();
          } else {
            this.iceRestartAttempts += 1;
            this.send({ type: 'ice-restart-request' });
            scheduleFailureError();
          }
        } else {
          scheduleFailureError();
        }
      }
    });

    this.pc = pc;
    this.emitTelemetry();
    return pc;
  }

  private async performIceRestart(): Promise<void> {
    if (this.isClosedManually || !this.pc || this.pc.signalingState === 'closed') return;
    if (this.iceRestartAttempts >= 2) return;
    this.iceRestartAttempts += 1;
    console.warn(`[PeerConnection] Attempting ICE restart (#${this.iceRestartAttempts}) with TURN fallback...`);
    try {
      this.pc.restartIce();
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      if (this.pc?.localDescription) {
        this.send({ type: 'offer', sdp: this.pc.localDescription.sdp });
      }
    } catch {
      // Errors handled by connectionstatechange / watchdog
    }
  }

  /** Offerer: create dedicated control (ordered) & file (unordered reliable) channels -> create offer. */
  private async startAsOfferer(): Promise<void> {
    this.hasNotifiedChannels = false;
    const pc = this.createPeerConnection();

    // Lane 1: Control channel (ordered JSON only — chat, offers, pause/resume/cancel, done)
    const controlDc = pc.createDataChannel(CONTROL_CHANNEL_LABEL, { ordered: true });
    this.setupControlChannel(controlDc);

    // Lane 2: File channel (reliable unordered binary chunks — do NOT set maxRetransmits/maxPacketLifeTime)
    const fileDc = pc.createDataChannel(FILE_CHANNEL_LABEL, { ordered: false });
    this.setupFileChannel(fileDc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    this.send({ type: 'offer', sdp: pc.localDescription!.sdp });
  }

  /** Answerer: receive offer -> reuse existing PeerConnection on ICE restart or attach channels -> send answer. */
  private async handleOffer(
    sdp: string,
    onReady: (code: string) => void,
  ): Promise<void> {
    const isRenegotiation = Boolean(this.pc && this.pc.signalingState !== 'closed' && this.remoteDescriptionSet);
    const pc = isRenegotiation ? this.pc! : this.createPeerConnection();

    if (!isRenegotiation) {
      this.hasNotifiedChannels = false;
      pc.addEventListener('datachannel', (event) => {
        if (event.channel.label === CONTROL_CHANNEL_LABEL) {
          this.setupControlChannel(event.channel);
          onReady(this.roomCode);
        } else if (event.channel.label === FILE_CHANNEL_LABEL) {
          this.setupFileChannel(event.channel);
        }
      });
    }

    await pc.setRemoteDescription({ type: 'offer', sdp });
    this.remoteDescriptionSet = true;

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.flushPendingCandidates();

    this.send({ type: 'answer', sdp: pc.localDescription!.sdp });
  }

  /** Offerer: receive the answer and set it as remote description. */
  private async handleAnswer(sdp: string): Promise<void> {
    if (!this.pc) return;
    await this.pc.setRemoteDescription({ type: 'answer', sdp });
    this.remoteDescriptionSet = true;
    this.flushPendingCandidates();
  }

  // -----------------------------------------------------------------------
  // ICE candidates
  // -----------------------------------------------------------------------

  private addIceCandidate(candidate: RTCIceCandidateInit): void {
    const typ = extractCandidateType(candidate.candidate);
    if (typ) {
      this.remoteCandidateTypes.add(typ);
      this.emitTelemetry();
    }
    if (!this.pc || !this.remoteDescriptionSet || (this.role === 'answerer' && !this.pc.localDescription)) {
      this.pendingCandidates.push(candidate);
      return;
    }
    this.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {
      // Non-fatal — candidate may arrive for an already-completed negotiation.
    });
  }

  private flushPendingCandidates(): void {
    for (const c of this.pendingCandidates) {
      this.pc?.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
    this.pendingCandidates = [];
  }

  // -----------------------------------------------------------------------
  // Dedicated Control & File DataChannels
  // -----------------------------------------------------------------------

  private maybeNotifyConnected(): void {
    if (this.hasNotifiedChannels) return;
    if (
      this.controlChannel &&
      this.controlChannel.readyState === 'open' &&
      this.fileChannel &&
      this.fileChannel.readyState === 'open'
    ) {
      this.hasNotifiedChannels = true;
      this.events.onConnected?.();
      this.dataChannelCallback?.(this.controlChannel);
      this.channelsReadyCallback?.(this.controlChannel, this.fileChannel);
    }
  }

  private setupControlChannel(dc: RTCDataChannel): void {
    dc.binaryType = 'arraybuffer';
    this.controlChannel = dc;

    const onOpen = () => {
      this.controlChannel = dc;
      this.emitTelemetry();
      this.maybeNotifyConnected();
    };

    if (dc.readyState === 'open') {
      onOpen();
    } else {
      dc.addEventListener('open', onOpen);
    }

    dc.addEventListener('close', () => {
      console.log('[PeerConnection] Control DataChannel closed');
      if (this.controlChannel === dc) {
        this.controlChannel = null;
      }
      this.emitTelemetry();
      if (!this.isClosedManually) {
        this.events.onDisconnected?.();
      }
    });

    dc.addEventListener('error', (event) => {
      const errorEvent = event as RTCErrorEvent;
      console.warn('[PeerConnection] Control DataChannel error:', errorEvent.error || event);
      this.events.onError?.(
        errorEvent.error instanceof Error
          ? errorEvent.error
          : new Error('Control channel error'),
      );
    });
  }

  private setupFileChannel(dc: RTCDataChannel): void {
    dc.binaryType = 'arraybuffer';
    this.fileChannel = dc;

    const onOpen = () => {
      this.fileChannel = dc;
      this.emitTelemetry();
      this.maybeNotifyConnected();
    };

    if (dc.readyState === 'open') {
      onOpen();
    } else {
      dc.addEventListener('open', onOpen);
    }

    dc.addEventListener('close', () => {
      console.log('[PeerConnection] File DataChannel closed');
      if (this.fileChannel === dc) {
        this.fileChannel = null;
      }
      this.emitTelemetry();
      if (!this.isClosedManually) {
        this.events.onDisconnected?.();
      }
    });

    dc.addEventListener('error', (event) => {
      const errorEvent = event as RTCErrorEvent;
      console.warn('[PeerConnection] File DataChannel error:', errorEvent.error || event);
      this.events.onError?.(
        errorEvent.error instanceof Error
          ? errorEvent.error
          : new Error('File channel error'),
      );
    });
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  private send(msg: SignalingMessage): void {
    if (this.adapter) {
      this.adapter.send(msg);
    }
  }
}
