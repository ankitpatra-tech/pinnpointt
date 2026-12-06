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

export type ActiveConnectionType = 'direct' | 'relayed' | 'unknown';

export const CUSTOM_ICE_STORAGE_KEY = 'pinnpointt_custom_ice';

export interface CustomIceSettings {
  meteredAppName?: string;
  meteredApiKey?: string;
  turnUrl?: string;
  turnUsername?: string;
  turnCredential?: string;
  cachedIceServers?: RTCIceServer[];
  cachedAt?: number;
}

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
  connectionType?: ActiveConnectionType;
}

export interface PeerEvents {
  onConnected?: () => void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
  onStageChange?: (stage: PeerConnectionStage, label: string) => void;
  onTelemetry?: (line: string, data: PeerTelemetry) => void;
  onConnectionTypeChange?: (connectionType: ActiveConnectionType, usingCustomRelay: boolean) => void;
}

// ---------------------------------------------------------------------------
// Constants & ICE / TURN Configuration
// ---------------------------------------------------------------------------

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export function readCustomIceSettings(): CustomIceSettings | null {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
    const raw = window.localStorage.getItem(CUSTOM_ICE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CustomIceSettings;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function buildDirectTurnServers(settings: CustomIceSettings | null): RTCIceServer[] {
  if (!settings?.turnUrl?.trim()) return [];
  const urls = settings.turnUrl
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (urls.length === 0) return [];
  const server: RTCIceServer = { urls };
  if (settings.turnUsername?.trim()) server.username = settings.turnUsername.trim();
  if (settings.turnCredential?.trim()) server.credential = settings.turnCredential.trim();
  return [server];
}

export function getCustomIceServersFromStorage(): { servers: RTCIceServer[]; usingCustomRelay: boolean } {
  const settings = readCustomIceSettings();
  if (!settings) return { servers: [], usingCustomRelay: false };
  const servers: RTCIceServer[] = [...buildDirectTurnServers(settings)];
  if (settings.meteredAppName?.trim() && settings.meteredApiKey?.trim() && Array.isArray(settings.cachedIceServers)) {
    for (const srv of settings.cachedIceServers) {
      if (srv?.urls) servers.push(srv);
    }
  }
  const usingCustomRelay =
    servers.length > 0 || Boolean(settings.meteredAppName?.trim() && settings.meteredApiKey?.trim());
  return { servers, usingCustomRelay };
}

export async function resolveAndCacheCustomIceServers(
  settingsOverride?: CustomIceSettings | null,
): Promise<{ servers: RTCIceServer[]; usingCustomRelay: boolean }> {
  const settings = settingsOverride !== undefined ? settingsOverride : readCustomIceSettings();
  if (!settings) return { servers: [], usingCustomRelay: false };

  const directServers = buildDirectTurnServers(settings);
  const appName = settings.meteredAppName?.trim() || '';
  const apiKey = settings.meteredApiKey?.trim() || '';
  let meteredServers: RTCIceServer[] = Array.isArray(settings.cachedIceServers) ? settings.cachedIceServers : [];

  const isCacheFresh =
    Boolean(settings.cachedAt) &&
    Date.now() - (settings.cachedAt || 0) < 5 * 60_000 &&
    meteredServers.length > 0;

  if (appName && apiKey && (!isCacheFresh || settingsOverride !== undefined)) {
    try {
      const resp = await fetch(
        `https://${encodeURIComponent(appName)}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(2500) },
      );
      if (resp.ok) {
        const data = (await resp.json()) as RTCIceServer[];
        const filtered = Array.isArray(data)
          ? data.filter((s) => {
              const u = Array.isArray(s.urls) ? s.urls.join(',') : String(s.urls || '');
              return u.includes('turn:') || u.includes('turns:');
            })
          : [];
        if (filtered.length > 0) {
          meteredServers = filtered;
          try {
            if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
              window.localStorage.setItem(
                CUSTOM_ICE_STORAGE_KEY,
                JSON.stringify({
                  ...settings,
                  meteredAppName: appName,
                  meteredApiKey: apiKey,
                  cachedIceServers: filtered,
                  cachedAt: Date.now(),
                }),
              );
            }
          } catch {
            // Ignore storage quota errors
          }
        }
      }
    } catch {
      // Keep any previously cached servers if network fetch fails
    }
  }

  const servers = [...directServers, ...meteredServers];
  const usingCustomRelay = servers.length > 0 || Boolean(appName && apiKey);
  return { servers, usingCustomRelay };
}

/**
 * Returns baseline RTCConfiguration using verified live STUN servers
 * plus optional user BYO-Relay servers ahead of server/build-time TURN relays.
 */
export const getRtcConfiguration = (
  extraTurnServers: RTCIceServer[] = [],
  customTurnServers?: RTCIceServer[],
): RTCConfiguration => {
  const env = (
    import.meta as unknown as {
      env?: {
        VITE_TURN_URL?: string;
        VITE_TURN_USERNAME?: string;
        VITE_TURN_CREDENTIAL?: string;
      };
    }
  )?.env;

  const iceServers: RTCIceServer[] = DEFAULT_STUN_SERVERS.map((s) => ({ ...s }));
  const resolvedCustom = customTurnServers ?? getCustomIceServersFromStorage().servers;

  for (const srv of resolvedCustom) {
    if (srv?.urls) {
      iceServers.push(srv);
    }
  }

  for (const srv of extraTurnServers) {
    if (srv?.urls) {
      iceServers.push(srv);
    }
  }

  if (env?.VITE_TURN_URL) {
    iceServers.push({
      urls: env.VITE_TURN_URL.split(',').map((u) => u.trim()).filter(Boolean),
      username: env.VITE_TURN_USERNAME,
      credential: env.VITE_TURN_CREDENTIAL,
    });
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
    iceTransportPolicy: 'all',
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
  private sessionGeneration = 0;
  private signalingQueue: Promise<void> = Promise.resolve();
  private disconnectGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private iceFailureTimer: ReturnType<typeof setTimeout> | null = null;
  private iceRestartAttempts = 0;
  private lastRestartRequestedAt = 0;
  private runtimeTurnServers: RTCIceServer[] = [];
  private customTurnServers: RTCIceServer[] = [];
  private usingCustomRelay = false;
  private hasTurnConfigured = false;
  private connectionType: ActiveConnectionType = 'unknown';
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

  getConnectionType(): ActiveConnectionType {
    return this.connectionType;
  }

  isUsingCustomRelay(): boolean {
    return this.usingCustomRelay;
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
    this.sessionGeneration += 1;
    this.signalingQueue = Promise.resolve();
    this.role = 'offerer';
    this.roomCode = (code || generateRoomCode()).replace(/\s+/g, '').toUpperCase();
    this.isClosedManually = false;
    this.pendingCandidates = [];

    return new Promise<string>((resolve, reject) => {
      this.setupSignaling(true, resolve, reject, this.sessionGeneration);
    });
  }

  /**
   * Joins an existing room.
   * The caller becomes the **answerer** — they will receive the SDP offer and
   * respond with an answer.
   */
  joinRoom(code: string): Promise<void> {
    this.sessionGeneration += 1;
    this.signalingQueue = Promise.resolve();
    this.role = 'answerer';
    this.roomCode = code.replace(/\s+/g, '').toUpperCase();
    this.isClosedManually = false;
    this.pendingCandidates = [];

    return new Promise<void>((resolve, reject) => {
      this.setupSignaling(false, () => resolve(), reject, this.sessionGeneration);
    });
  }

  /** Tear down the connection and all resources. */
  close(): void {
    this.isClosedManually = true;
    this.sessionGeneration += 1;
    this.signalingQueue = Promise.resolve();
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
    this.connectionType = 'unknown';
  }

  // -----------------------------------------------------------------------
  // Signaling (Serialized & Generation-Guarded)
  // -----------------------------------------------------------------------

  private isActiveGeneration(gen: number): boolean {
    return !this.isClosedManually && gen === this.sessionGeneration;
  }

  private enqueueSignaling(
    gen: number,
    task: () => Promise<void>,
    onTaskError?: (err: Error) => void,
  ): Promise<void> {
    const run = this.signalingQueue.then(async () => {
      if (!this.isActiveGeneration(gen)) return;
      await task();
    });
    this.signalingQueue = run.catch((err) => {
      if (this.isActiveGeneration(gen) && onTaskError) {
        onTaskError(err instanceof Error ? err : new Error(String(err)));
      }
    });
    return run.catch(() => {});
  }

  private hasBuildTimeTurn(): boolean {
    const env = (import.meta as unknown as { env?: { VITE_TURN_URL?: string } })?.env;
    return Boolean(env?.VITE_TURN_URL?.trim());
  }

  private setupSignaling(
    isCreate: boolean,
    onRoomReady: (code: string) => void,
    onFail: (err: Error) => void,
    gen: number,
  ): void {
    if (!this.isActiveGeneration(gen)) return;
    this.events.onStageChange?.('connecting-server', 'Connecting to server...');

    if (!this.adapter) {
      this.adapter = new HybridSignalingAdapter(this.signalingUrl, {
        onOpen: () => {
          if (!this.isActiveGeneration(gen)) return;
          this.events.onStageChange?.('joining-room', 'Joining room...');
        },
        onMessage: (msg: SignalingMessage) => {
          if (!this.isActiveGeneration(gen)) return;
          this.handleSignalingMessage(msg, onRoomReady, onFail, gen);
        },
        onError: (err: Error) => {
          if (!this.isActiveGeneration(gen)) return;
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
          if (!this.isActiveGeneration(gen)) return;
          console.log('[PeerConnection] Signaling closed. WebRTC connectionState:', this.pc?.connectionState);
          // Signaling socket closure should NEVER terminate an active P2P session or an ongoing WebRTC ICE negotiation!
        },
        onFallback: (reason, mode) => {
          if (!this.isActiveGeneration(gen)) return;
          console.log(`[PeerConnection] Hybrid signaling fallback: ${reason} (mode: ${mode})`);
        },
      });
    }

    this.adapter
      .connect(this.roomCode, isCreate)
      .catch((err) => {
        if (!this.isActiveGeneration(gen)) return;
        onFail(err instanceof Error ? err : new Error(String(err)));
      });
  }

  private handleSignalingMessage(
    msg: SignalingMessage,
    onRoomReady: (code: string) => void,
    onFail: (err: Error) => void,
    gen: number,
  ): void {
    if (!this.isActiveGeneration(gen)) return;

    switch (msg.type) {
      case 'room-created':
        if (Array.isArray(msg.iceServers) && msg.iceServers.length > 0) {
          this.runtimeTurnServers = msg.iceServers;
          this.hasTurnConfigured = true;
        } else {
          this.hasTurnConfigured = Boolean(msg.hasTurn || this.hasBuildTimeTurn());
        }
        onRoomReady(msg.room ?? this.roomCode);
        break;

      case 'room-joined':
        if (Array.isArray(msg.iceServers) && msg.iceServers.length > 0) {
          this.runtimeTurnServers = msg.iceServers;
          this.hasTurnConfigured = true;
        } else {
          this.hasTurnConfigured = Boolean(msg.hasTurn || this.hasBuildTimeTurn());
        }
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
        if (
          this.pc &&
          (this.pc.connectionState === 'connected' ||
            this.pc.connectionState === 'connecting' ||
            this.pc.iceConnectionState === 'checking' ||
            this.pc.iceConnectionState === 'connected' ||
            this.pc.iceConnectionState === 'completed')
        ) {
          return;
        }
        if (this.pc && this.pc.signalingState !== 'stable' && this.pc.signalingState !== 'closed') {
          return;
        }
        this.events.onStageChange?.('negotiating', 'Peer found, negotiating link...');
        // A peer joined. If we are the offerer, start or restart the WebRTC handshake sequentially.
        if (this.role === 'offerer') {
          if (this.pc && this.pc.signalingState !== 'closed') {
            void this.enqueueSignaling(gen, () => this.performIceRestart(gen));
          } else {
            void this.enqueueSignaling(
              gen,
              () => this.startAsOfferer(gen),
              (err) => {
                this.events.onError?.(err);
                onFail(err);
              },
            );
          }
        }
        break;

      case 'offer':
        this.events.onStageChange?.('negotiating', 'Peer found, negotiating link...');
        if (this.role === 'answerer' && msg.sdp) {
          const sdp = msg.sdp;
          void this.enqueueSignaling(
            gen,
            () => this.handleOffer(sdp, onRoomReady, gen),
            (err) => {
              this.events.onError?.(err);
              onFail(err);
            },
          );
        }
        break;

      case 'ice-restart-request':
        if (this.role === 'offerer' && this.pc && this.pc.signalingState !== 'closed') {
          void this.enqueueSignaling(gen, () => this.performIceRestart(gen));
        }
        break;

      case 'answer':
        if (this.role === 'offerer' && msg.sdp) {
          const sdp = msg.sdp;
          void this.enqueueSignaling(
            gen,
            () => this.handleAnswer(sdp, gen),
            (err) => {
              this.events.onError?.(err);
            },
          );
        }
        break;

      case 'ice-candidate':
        if (msg.candidate) {
          const candidate = msg.candidate;
          void this.enqueueSignaling(gen, async () => {
            await this.addIceCandidate(candidate, gen);
          });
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
      connectionType: this.connectionType,
    });
  }

  private async inspectActiveCandidatePair(pc: RTCPeerConnection, gen: number): Promise<void> {
    if (!this.isActiveGeneration(gen) || this.pc !== pc || typeof pc.getStats !== 'function') return;
    try {
      const stats = await pc.getStats();
      if (!this.isActiveGeneration(gen) || this.pc !== pc) return;

      let selectedPairId: string | null = null;
      let nominatedPair: Record<string, unknown> | null = null;

      stats.forEach((report: Record<string, unknown>) => {
        if (report.type === 'transport' && typeof report.selectedCandidatePairId === 'string') {
          selectedPairId = report.selectedCandidatePairId;
        }
      });

      if (selectedPairId && stats.has(selectedPairId)) {
        nominatedPair = stats.get(selectedPairId) as Record<string, unknown>;
      } else {
        stats.forEach((report: Record<string, unknown>) => {
          if (
            !nominatedPair &&
            report.type === 'candidate-pair' &&
            (report.nominated === true || report.state === 'succeeded')
          ) {
            nominatedPair = report;
          }
        });
      }

      if (!nominatedPair) return;
      const localCand =
        typeof nominatedPair.localCandidateId === 'string'
          ? (stats.get(nominatedPair.localCandidateId) as Record<string, unknown> | undefined)
          : undefined;
      const remoteCand =
        typeof nominatedPair.remoteCandidateId === 'string'
          ? (stats.get(nominatedPair.remoteCandidateId) as Record<string, unknown> | undefined)
          : undefined;

      const localType = typeof localCand?.candidateType === 'string' ? localCand.candidateType : '';
      const remoteType = typeof remoteCand?.candidateType === 'string' ? remoteCand.candidateType : '';

      let nextType: ActiveConnectionType = 'unknown';
      if (localType === 'relay' || remoteType === 'relay') {
        nextType = 'relayed';
      } else if (localType || remoteType) {
        nextType = 'direct';
      }

      if (nextType !== 'unknown' && nextType !== this.connectionType) {
        this.connectionType = nextType;
        this.emitTelemetry();
        this.events.onConnectionTypeChange?.(nextType, this.usingCustomRelay);
      }
    } catch {
      // Non-fatal — browser may restrict stats in isolated contexts
    }
  }

  private clearIceFailureTimer(): void {
    if (this.iceFailureTimer) {
      clearTimeout(this.iceFailureTimer);
      this.iceFailureTimer = null;
    }
  }

  private createPeerConnection(gen: number): RTCPeerConnection {
    this.remoteDescriptionSet = false;
    this.iceRestartAttempts = 0;
    this.lastRestartRequestedAt = 0;
    this.connectionType = 'unknown';
    this.localCandidateTypes.clear();
    this.remoteCandidateTypes.clear();
    this.clearIceFailureTimer();

    const storedCustom = getCustomIceServersFromStorage();
    const customServers =
      this.customTurnServers.length > 0 ? this.customTurnServers : storedCustom.servers;
    this.usingCustomRelay = this.usingCustomRelay || storedCustom.usingCustomRelay;

    const rtcConfig = getRtcConfiguration(this.runtimeTurnServers, customServers);
    this.hasTurnConfigured =
      customServers.length > 0 ||
      this.runtimeTurnServers.length > 0 ||
      this.hasBuildTimeTurn();

    const pc = new RTCPeerConnection(rtcConfig);

    const scheduleFailureError = () => {
      if (this.iceFailureTimer || !this.isActiveGeneration(gen)) return;
      // Allow up to 12s for mobile/cross-network ICE restart & candidate checks before reporting error.
      this.iceFailureTimer = setTimeout(() => {
        this.iceFailureTimer = null;
        if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
        const st = pc.connectionState;
        const iceSt = pc.iceConnectionState;
        if (st === 'failed' || iceSt === 'failed') {
          const msg = this.hasTurnConfigured
            ? 'Connection could not be established even with TURN relay. Try switching networks, disabling strict VPN/firewall rules, or connecting both devices to the same Wi-Fi.'
            : 'Direct P2P connection was blocked by network NAT or firewall (mobile cellular CGNAT / VPN / isolated Wi-Fi). Connect both devices to the same Wi-Fi or hotspot, or configure a Cloudflare/Metered TURN relay.';
          this.events.onError?.(new Error(msg));
        }
      }, 12000);
    };

    const handleIceFailureTransition = () => {
      const now = Date.now();
      // Coalesce duplicate connectionstatechange + iceconnectionstatechange 'failed' events within 1s
      if (now - this.lastRestartRequestedAt < 1000) {
        return;
      }
      if (this.iceRestartAttempts < 2) {
        this.lastRestartRequestedAt = now;
        if (this.role === 'offerer') {
          void this.enqueueSignaling(gen, () => this.performIceRestart(gen));
        } else {
          this.iceRestartAttempts += 1;
          this.remoteDescriptionSet = false;
          this.send({ type: 'ice-restart-request' });
          scheduleFailureError();
        }
      } else {
        scheduleFailureError();
      }
    };

    pc.addEventListener('icecandidate', (event) => {
      if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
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
      if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
      console.log(`[PeerConnection] Connection state: ${pc.connectionState}`);
      switch (pc.connectionState) {
        case 'connecting':
          this.clearIceFailureTimer();
          this.events.onStageChange?.('opening-channels', 'Opening data channels...');
          this.emitTelemetry();
          break;
        case 'connected':
          this.clearIceFailureTimer();
          if (this.disconnectGraceTimer) {
            clearTimeout(this.disconnectGraceTimer);
            this.disconnectGraceTimer = null;
          }
          this.emitTelemetry();
          void this.inspectActiveCandidatePair(pc, gen);
          this.maybeNotifyConnected();
          break;
        case 'disconnected':
          this.emitTelemetry();
          if (!this.disconnectGraceTimer) {
            this.disconnectGraceTimer = setTimeout(() => {
              this.disconnectGraceTimer = null;
              if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
              if (pc.connectionState === 'disconnected') {
                console.log('[PeerConnection] Connection remained disconnected after grace period');
                this.events.onDisconnected?.();
              }
            }, 8000);
          }
          break;
        case 'failed':
          this.emitTelemetry();
          handleIceFailureTransition();
          break;
        case 'closed':
          this.clearIceFailureTimer();
          if (this.disconnectGraceTimer) {
            clearTimeout(this.disconnectGraceTimer);
            this.disconnectGraceTimer = null;
          }
          this.events.onDisconnected?.();
          break;
      }
    });

    pc.addEventListener('iceconnectionstatechange', () => {
      if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
      this.emitTelemetry();
      if (
        pc.iceConnectionState === 'checking' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed'
      ) {
        this.clearIceFailureTimer();
        if (
          (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') &&
          this.connectionType === 'unknown'
        ) {
          void this.inspectActiveCandidatePair(pc, gen);
        }
      } else if (pc.iceConnectionState === 'failed') {
        handleIceFailureTransition();
      }
    });

    this.pc = pc;
    this.emitTelemetry();
    return pc;
  }

  private async performIceRestart(gen: number): Promise<void> {
    if (!this.isActiveGeneration(gen) || !this.pc) return;
    const pc = this.pc;
    if (pc.signalingState === 'closed' || pc.signalingState !== 'stable') return;
    if (this.iceRestartAttempts >= 2) return;
    this.clearIceFailureTimer();
    this.iceRestartAttempts += 1;
    console.warn(`[PeerConnection] Attempting ICE restart (#${this.iceRestartAttempts})...`);
    try {
      pc.restartIce();
      const offer = await pc.createOffer({ iceRestart: true });
      if (!this.isActiveGeneration(gen) || this.pc !== pc || pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
      // Buffer new-ufrag remote candidates until the peer's restarted answer arrives.
      this.remoteDescriptionSet = false;
      if (pc.localDescription) {
        this.send({ type: 'offer', sdp: pc.localDescription.sdp });
      }
    } catch {
      // Errors handled by connectionstatechange / watchdog
    }
  }

  /** Offerer: create dedicated control (ordered) & file (unordered reliable) channels -> create offer. */
  private async startAsOfferer(gen: number): Promise<void> {
    if (!this.isActiveGeneration(gen)) return;
    const custom = await resolveAndCacheCustomIceServers();
    if (!this.isActiveGeneration(gen)) return;
    this.customTurnServers = custom.servers;
    this.usingCustomRelay = custom.usingCustomRelay;
    this.hasNotifiedChannels = false;
    const pc = this.createPeerConnection(gen);

    // Lane 1: Control channel (ordered JSON only — chat, offers, pause/resume/cancel, done)
    const controlDc = pc.createDataChannel(CONTROL_CHANNEL_LABEL, { ordered: true });
    this.setupControlChannel(controlDc);

    // Lane 2: File channel (reliable unordered binary chunks — do NOT set maxRetransmits/maxPacketLifeTime)
    const fileDc = pc.createDataChannel(FILE_CHANNEL_LABEL, { ordered: false });
    this.setupFileChannel(fileDc);

    const offer = await pc.createOffer();
    if (!this.isActiveGeneration(gen) || this.pc !== pc || pc.signalingState !== 'stable') return;
    await pc.setLocalDescription(offer);
    if (!this.isActiveGeneration(gen) || this.pc !== pc || !pc.localDescription) return;

    this.send({ type: 'offer', sdp: pc.localDescription.sdp });
  }

  /** Answerer: receive offer -> reuse existing PeerConnection on ICE restart or attach channels -> send answer. */
  private async handleOffer(
    sdp: string,
    onReady: (code: string) => void,
    gen: number,
  ): Promise<void> {
    if (!this.isActiveGeneration(gen)) return;
    const isRenegotiation = Boolean(
      this.pc &&
        this.pc.signalingState !== 'closed' &&
        (this.remoteDescriptionSet || Boolean(this.pc.remoteDescription)),
    );
    if (!isRenegotiation) {
      const custom = await resolveAndCacheCustomIceServers();
      if (!this.isActiveGeneration(gen)) return;
      this.customTurnServers = custom.servers;
      this.usingCustomRelay = custom.usingCustomRelay;
    }
    const pc = isRenegotiation ? this.pc! : this.createPeerConnection(gen);
    if (pc.signalingState === 'closed') return;

    if (!isRenegotiation) {
      this.hasNotifiedChannels = false;
      pc.addEventListener('datachannel', (event) => {
        if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
        if (event.channel.label === CONTROL_CHANNEL_LABEL) {
          this.setupControlChannel(event.channel);
          onReady(this.roomCode);
        } else if (event.channel.label === FILE_CHANNEL_LABEL) {
          this.setupFileChannel(event.channel);
        }
      });
    }

    if (pc.signalingState === 'have-local-offer') {
      console.warn('[PeerConnection] Recovering from offer glare via rollback before applying remote offer.');
      await pc.setLocalDescription({ type: 'rollback' });
      if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
    } else if (pc.signalingState !== 'stable') {
      console.warn(`[PeerConnection] Ignoring remote offer in state "${pc.signalingState}".`);
      return;
    }

    await pc.setRemoteDescription({ type: 'offer', sdp });
    if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
    this.clearIceFailureTimer();
    this.remoteDescriptionSet = true;

    const answer = await pc.createAnswer();
    if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
    await pc.setLocalDescription(answer);
    if (!this.isActiveGeneration(gen) || this.pc !== pc || !pc.localDescription) return;

    this.send({ type: 'answer', sdp: pc.localDescription.sdp });
    await this.flushPendingCandidates(gen);
  }

  /** Offerer: receive the answer and set it as remote description only in have-local-offer state. */
  private async handleAnswer(sdp: string, gen: number): Promise<void> {
    if (!this.isActiveGeneration(gen) || !this.pc) return;
    const pc = this.pc;

    if (pc.signalingState === 'closed') {
      console.warn('[PeerConnection] Ignoring remote answer: peer connection is closed.');
      return;
    }

    if (pc.signalingState !== 'have-local-offer') {
      console.warn(
        `[PeerConnection] Ignoring stale or duplicate remote answer in state "${pc.signalingState}".`,
      );
      return;
    }

    await pc.setRemoteDescription({ type: 'answer', sdp });
    if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
    this.clearIceFailureTimer();
    this.remoteDescriptionSet = true;
    await this.flushPendingCandidates(gen);
  }

  // -----------------------------------------------------------------------
  // ICE candidates
  // -----------------------------------------------------------------------

  private async addIceCandidate(candidate: RTCIceCandidateInit, gen: number): Promise<void> {
    if (!this.isActiveGeneration(gen)) return;
    const typ = extractCandidateType(candidate.candidate);
    if (typ) {
      this.remoteCandidateTypes.add(typ);
      this.emitTelemetry();
    }
    const pc = this.pc;
    if (
      !pc ||
      pc.signalingState === 'closed' ||
      !this.remoteDescriptionSet ||
      !pc.remoteDescription ||
      (this.role === 'answerer' && !pc.localDescription)
    ) {
      this.pendingCandidates.push(candidate);
      return;
    }
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Non-fatal — candidate may arrive for an already-completed negotiation.
    }
  }

  private async flushPendingCandidates(gen: number): Promise<void> {
    if (!this.isActiveGeneration(gen) || !this.pc || this.pc.signalingState === 'closed') {
      this.pendingCandidates = [];
      return;
    }
    const queued = [...this.pendingCandidates];
    this.pendingCandidates = [];
    for (const c of queued) {
      if (
        !this.isActiveGeneration(gen) ||
        !this.pc ||
        (this.pc.signalingState as RTCSignalingState) === 'closed'
      ) {
        break;
      }
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // Ignore stale candidates
      }
    }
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
