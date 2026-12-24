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

import { deriveSafetyCode, extractDtlsFingerprint, generateRoomCode } from '../crypto';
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

export interface SafetyCodeMeta {
  linkSecretBound: boolean;
  viaRelay: boolean;
}

export interface PeerEvents {
  onConnected?: () => void;
  onReconnecting?: (reason: string) => void;
  onReconnected?: () => void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
  onStageChange?: (stage: PeerConnectionStage, label: string) => void;
  onTelemetry?: (line: string, data: PeerTelemetry) => void;
  onConnectionTypeChange?: (connectionType: ActiveConnectionType, usingCustomRelay: boolean) => void;
  onSafetyCode?: (safetyCode: string, meta?: SafetyCodeMeta) => void;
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

function isSafeIceUrl(url: string): boolean {
  return /^(turns?|stun):[^\s]+$/i.test(url);
}

function buildDirectTurnServers(settings: CustomIceSettings | null): RTCIceServer[] {
  if (!settings?.turnUrl?.trim()) return [];
  const urls = settings.turnUrl
    .split(',')
    .map((u) => u.trim())
    .filter((u) => Boolean(u) && isSafeIceUrl(u));
  if (urls.length === 0) return [];
  const server: RTCIceServer = { urls };
  if (settings.turnUsername?.trim()) server.username = settings.turnUsername.trim();
  if (settings.turnCredential?.trim()) server.credential = settings.turnCredential.trim();
  return [server];
}

function filterSafeIceServers(raw: unknown): RTCIceServer[] {
  if (!Array.isArray(raw)) return [];
  const safe: RTCIceServer[] = [];
  for (const srv of raw) {
    if (!srv || typeof srv !== 'object') continue;
    const entry = srv as RTCIceServer;
    const rawUrls = Array.isArray(entry.urls) ? entry.urls : typeof entry.urls === 'string' ? [entry.urls] : [];
    const validUrls = rawUrls
      .filter((u): u is string => typeof u === 'string' && isSafeIceUrl(u.trim()))
      .map((u) => u.trim());
    if (validUrls.length === 0) continue;
    const clean: RTCIceServer = { urls: validUrls.length === 1 ? validUrls[0] : validUrls };
    if (typeof entry.username === 'string' && entry.username.trim()) clean.username = entry.username.trim();
    if (typeof entry.credential === 'string' && entry.credential.trim()) clean.credential = entry.credential.trim();
    safe.push(clean);
  }
  return safe;
}

export function getCustomIceServersFromStorage(): { servers: RTCIceServer[]; usingCustomRelay: boolean } {
  const settings = readCustomIceSettings();
  if (!settings) return { servers: [], usingCustomRelay: false };
  const servers: RTCIceServer[] = [...buildDirectTurnServers(settings)];
  if (settings.meteredAppName?.trim() && settings.meteredApiKey?.trim() && Array.isArray(settings.cachedIceServers)) {
    servers.push(...filterSafeIceServers(settings.cachedIceServers));
  }
  const usingCustomRelay = servers.length > 0;
  return { servers, usingCustomRelay };
}

export async function resolveAndCacheCustomIceServers(
  settingsOverride?: CustomIceSettings | null,
  shouldPersist?: () => boolean,
): Promise<{ servers: RTCIceServer[]; usingCustomRelay: boolean }> {
  const settings = settingsOverride !== undefined ? settingsOverride : readCustomIceSettings();
  if (!settings) return { servers: [], usingCustomRelay: false };

  const directServers = buildDirectTurnServers(settings);
  const appName = settings.meteredAppName?.trim() || '';
  const apiKey = settings.meteredApiKey?.trim() || '';
  let meteredServers: RTCIceServer[] = Array.isArray(settings.cachedIceServers)
    ? filterSafeIceServers(settings.cachedIceServers)
    : [];

  const isCacheFresh =
    Boolean(settings.cachedAt) &&
    Date.now() - (settings.cachedAt || 0) < 5 * 60_000 &&
    meteredServers.length > 0;

  if (appName && /^[a-z0-9-]+$/i.test(appName) && apiKey && (!isCacheFresh || settingsOverride !== undefined)) {
    try {
      const resp = await fetch(
        `https://${encodeURIComponent(appName)}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(2500) },
      );
      if (resp.ok) {
        const data = (await resp.json()) as unknown;
        const filtered = filterSafeIceServers(data).filter((s) => {
          const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
          return urls.some((u) => /^turns?:/i.test(u));
        });
        if (filtered.length > 0) {
          meteredServers = filtered;
          if (!shouldPersist || shouldPersist()) {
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
      }
    } catch {
      // Keep any previously cached servers if network fetch fails
    }
  }

  const servers = [...directServers, ...meteredServers];
  const usingCustomRelay = servers.length > 0;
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
export const WS_RELAY_FALLBACK_MS = 12000;
export const WS_RELAY_FALLBACK_TURN_MS = 20000;
export const WS_RELAY_BACKPRESSURE_HIGH_WATER = 512 * 1024;
export const PRE_CONNECT_DISCONNECT_GRACE_MS = 8_000;
export const POST_CONNECT_GRACE_MS = 60_000;
export const POST_CONNECT_RESTART_DELAY_MS = 2_500;
export const WS_RELAY_PEER_LEFT_GRACE_MS = 30_000;
const MAX_POST_CONNECT_ICE_RESTARTS = 4;
const WS_RELAY_BACKPRESSURE_POLL_MS = 5;
const BINARY_RELAY_MAGIC = 0xb1;
const BINARY_RELAY_HEADER_BYTES = 18; // 1B magic + 1B lane + 4B seq + 12B IV
const MAX_BINARY_RELAY_BYTES = 192 * 1024;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const MAX_RELAY_CIPHERTEXT_CHARS = 250_000;
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  let out = '';
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      B64_ALPHABET[(n >>> 18) & 63] +
      B64_ALPHABET[(n >>> 12) & 63] +
      B64_ALPHABET[(n >>> 6) & 63] +
      B64_ALPHABET[n & 63];
  }
  if (i < len) {
    const rem = len - i;
    const n = (bytes[i] << 16) | (rem === 2 ? bytes[i + 1] << 8 : 0);
    out += B64_ALPHABET[(n >>> 18) & 63] + B64_ALPHABET[(n >>> 12) & 63];
    out += rem === 2 ? `${B64_ALPHABET[(n >>> 6) & 63]}=` : '==';
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Lightweight RTCDataChannel-compatible adapter layered over E2E-encrypted
 * WebSocket relay frames (ECDH P-256 + AES-256-GCM) when direct P2P ICE is blocked.
 */
class RelayedDataChannel {
  readonly label: 'control' | 'file';
  binaryType: BinaryType = 'arraybuffer';
  bufferedAmountLowThreshold = 0;
  private _readyState: RTCDataChannelState = 'connecting';
  private _bufferedBytes = 0;
  private sendChain: Promise<void> = Promise.resolve();
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(
    label: 'control' | 'file',
    private readonly dispatchEncrypted: (
      lane: 'control' | 'file',
      payload: Uint8Array<ArrayBuffer>,
      byteSize: number,
      onFlushed: () => void,
    ) => Promise<void>,
  ) {
    this.label = label;
  }

  get readyState(): RTCDataChannelState {
    return this._readyState;
  }

  get bufferedAmount(): number {
    return this._bufferedBytes;
  }

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void {
    const fn =
      typeof listener === 'function'
        ? (listener as (e: unknown) => void)
        : (e: unknown) => listener.handleEvent(e as Event);
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const once = typeof options === 'object' && Boolean(options?.once);
    if (once) {
      const wrapper = (ev: unknown) => {
        this.listeners.get(type)?.delete(wrapper);
        fn(ev);
      };
      set.add(wrapper);
    } else {
      set.add(fn);
    }
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    const set = this.listeners.get(type);
    if (!set) return;
    set.delete(listener as (e: unknown) => void);
  }

  private emit(type: string, eventObj: unknown = {}): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      try {
        fn(eventObj);
      } catch {
        // Isolate listener errors
      }
    }
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this._readyState !== 'open') {
      throw new Error(`RelayedDataChannel "${this.label}" is not open`);
    }

    let tagged: Uint8Array<ArrayBuffer>;
    if (typeof data === 'string') {
      const encoded = new TextEncoder().encode(data);
      tagged = new Uint8Array(new ArrayBuffer(1 + encoded.length));
      tagged[0] = 0x01;
      tagged.set(encoded, 1);
    } else {
      const raw =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      tagged = new Uint8Array(new ArrayBuffer(1 + raw.length));
      tagged[0] = 0x02;
      tagged.set(raw, 1);
    }

    const byteSize = tagged.length;
    this._bufferedBytes += byteSize;

    this.sendChain = this.sendChain
      .then(() =>
        this.dispatchEncrypted(this.label, tagged, byteSize, () => {
          const prev = this._bufferedBytes;
          this._bufferedBytes = Math.max(0, this._bufferedBytes - byteSize);
          if (prev > this.bufferedAmountLowThreshold && this._bufferedBytes <= this.bufferedAmountLowThreshold) {
            this.emit('bufferedamountlow', {});
          }
        }),
      )
      .catch((err) => {
        this._bufferedBytes = Math.max(0, this._bufferedBytes - byteSize);
        this.emit('error', { error: err instanceof Error ? err : new Error(String(err)) });
      });
  }

  _open(): void {
    if (this._readyState === 'open') return;
    this._readyState = 'open';
    this.emit('open', {});
  }

  _emitMessage(data: string | ArrayBuffer): void {
    if (this._readyState !== 'open') return;
    this.emit('message', { data });
  }

  close(): void {
    if (this._readyState === 'closed') return;
    this._readyState = 'closed';
    this._bufferedBytes = 0;
    this.emit('close', {});
  }
}

// ---------------------------------------------------------------------------
// PeerManager
// ---------------------------------------------------------------------------

export class PeerManager {
  private readonly signalingUrl: string;
  private roomCode: string = '';
  private roomSecret: string = '';
  private hasEmittedDtlsSas = false;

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
  private disconnectRestartTimer: ReturnType<typeof setTimeout> | null = null;
  private iceFailureTimer: ReturnType<typeof setTimeout> | null = null;
  private wsRelayFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private iceRestartAttempts = 0;
  private postConnectRestartAttempts = 0;
  private isInReconnectState = false;
  private lastRestartRequestedAt = 0;
  private runtimeTurnServers: RTCIceServer[] = [];
  private customTurnServers: RTCIceServer[] = [];
  private customIcePrefetchPromise: Promise<{ servers: RTCIceServer[]; usingCustomRelay: boolean }> | null = null;
  private usingCustomRelay = false;
  private hasTurnConfigured = false;
  private connectionType: ActiveConnectionType = 'unknown';
  private currentRttMs: number | null = null;
  private lastMetricsRefreshAt = 0;
  private localCandidateTypes = new Set<string>();
  private remoteCandidateTypes = new Set<string>();

  /** Built-in E2E-encrypted WebSocket relay fallback state (used only when direct P2P is blocked). */
  private isRelayFallbackActive = false;
  private relayStarted = false;
  private relayKeyPair: CryptoKeyPair | null = null;
  private relayLocalPublicJwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string } | null = null;
  private relaySendKey: CryptoKey | null = null;
  private relayRecvKey: CryptoKey | null = null;
  private relaySendSeq = 0;
  private relayRecvMaxSeq = -1;
  private relayRecvSeen = new Set<number>();
  private relaySafetyCode: string | null = null;
  private relayLinkSecretBound = false;
  private remoteSupportsBinaryRelay = false;
  private pendingRemoteRelayKey: JsonWebKey | null = null;
  private remoteLinkSecretBound: boolean | null = null;
  private pendingRelayPackets: Array<{ lane: 'control' | 'file'; seq: number; ivB64: string; dataB64: string }> = [];
  private pendingBinaryRelayFrames: ArrayBuffer[] = [];
  private relayControlChannel: RelayedDataChannel | null = null;
  private relayFileChannel: RelayedDataChannel | null = null;
  private relayRecvChain: Promise<void> = Promise.resolve();
  private relayOnReady: ((code: string) => void) | null = null;
  private relayPeerLeftTimer: ReturnType<typeof setTimeout> | null = null;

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

  getEstimatedRttMs(): number | null {
    return this.currentRttMs;
  }

  /** Refreshes active candidate-pair RTT stats non-blockingly (throttled to <= once per 2s). */
  refreshLinkMetrics(): void {
    const pc = this.pc;
    if (!pc || this.isRelayFallbackActive || this.isClosedManually) return;
    const now = Date.now();
    if (now - this.lastMetricsRefreshAt < 2000) return;
    this.lastMetricsRefreshAt = now;
    void this.inspectActiveCandidatePair(pc, this.sessionGeneration);
  }

  /**
   * Resolves the active ICE candidate pair type ('direct' | 'relayed') once available,
   * bounded by timeoutMs so callers never stall on browsers that restrict getStats().
   */
  async ensureConnectionType(timeoutMs = 350): Promise<ActiveConnectionType> {
    if (this.isRelayFallbackActive) {
      this.connectionType = 'relayed';
      return 'relayed';
    }
    if (this.connectionType !== 'unknown') {
      return this.connectionType;
    }
    const pc = this.pc;
    if (!pc) return this.connectionType;
    const gen = this.sessionGeneration;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        this.inspectActiveCandidatePair(pc, gen),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    return this.connectionType;
  }

  isUsingCustomRelay(): boolean {
    return this.usingCustomRelay;
  }

  isWsRelayActive(): boolean {
    return this.isRelayFallbackActive;
  }

  getSafetyCode(): string | null {
    return this.relaySafetyCode;
  }

  isLinkSecretBound(): boolean {
    return this.relayLinkSecretBound;
  }

  /** Returns the primary RTCPeerConnection DTLS fingerprints (used to cryptographically bind multi-peer lanes). */
  getPrimaryDtlsFingerprints(): { local: string | null; remote: string | null } {
    if (!this.pc || this.isRelayFallbackActive) return { local: null, remote: null };
    return {
      local: extractDtlsFingerprint(this.pc.localDescription?.sdp),
      remote: extractDtlsFingerprint(this.pc.remoteDescription?.sdp),
    };
  }

  /** Returns the active RTCConfiguration (STUN + optional user/server TURN) for auxiliary parallel lanes. */
  getActiveRtcConfiguration(): RTCConfiguration {
    const storedCustom = getCustomIceServersFromStorage();
    const customServers =
      this.customTurnServers.length > 0 ? this.customTurnServers : storedCustom.servers;
    return getRtcConfiguration(this.runtimeTurnServers, customServers);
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

  private prefetchCustomIceServers(gen = this.sessionGeneration): Promise<{ servers: RTCIceServer[]; usingCustomRelay: boolean }> {
    if (!this.customIcePrefetchPromise) {
      this.customIcePrefetchPromise = resolveAndCacheCustomIceServers(undefined, () =>
        this.isActiveGeneration(gen),
      ).catch(() => getCustomIceServersFromStorage());
    }
    return this.customIcePrefetchPromise;
  }

  /**
   * Creates a room on the signaling adapter.
   * The caller becomes the **offerer** — they will create the SDP offer once a
   * peer joins.
   */
  createRoom(code?: string, secret?: string): Promise<string> {
    this.sessionGeneration += 1;
    this.signalingQueue = Promise.resolve();
    this.role = 'offerer';
    this.roomCode = (code || generateRoomCode()).replace(/\s+/g, '').toUpperCase();
    this.roomSecret = (secret || '').trim();
    this.hasEmittedDtlsSas = false;
    this.isClosedManually = false;
    this.pendingCandidates = [];
    this.customIcePrefetchPromise = null;
    this.resetRelayState();
    void this.prefetchCustomIceServers();

    return new Promise<string>((resolve, reject) => {
      this.setupSignaling(true, resolve, reject, this.sessionGeneration);
    });
  }

  /**
   * Joins an existing room.
   * The caller becomes the **answerer** — they will receive the SDP offer and
   * respond with an answer.
   */
  joinRoom(code: string, secret?: string): Promise<void> {
    this.sessionGeneration += 1;
    this.signalingQueue = Promise.resolve();
    this.role = 'answerer';
    this.roomCode = code.replace(/\s+/g, '').toUpperCase();
    this.roomSecret = (secret || '').trim();
    this.hasEmittedDtlsSas = false;
    this.isClosedManually = false;
    this.pendingCandidates = [];
    this.customIcePrefetchPromise = null;
    this.resetRelayState();
    void this.prefetchCustomIceServers();

    return new Promise<void>((resolve, reject) => {
      const onReady = () => resolve();
      this.relayOnReady = onReady;
      this.setupSignaling(false, onReady, reject, this.sessionGeneration);
    });
  }

  /**
   * Called when the app returns to the foreground (visibilitychange / pageshow).
   * Probes the signaling socket for half-open sleep disconnects and triggers an
   * immediate ICE restart if the WebRTC link degraded while backgrounded.
   */
  handleAppWake(): void {
    if (this.isClosedManually) return;
    this.adapter?.probeOrReconnect?.();
    if (this.isRelayFallbackActive || !this.pc) return;
    const pc = this.pc;
    const degraded =
      pc.connectionState === 'disconnected' ||
      pc.connectionState === 'failed' ||
      pc.iceConnectionState === 'disconnected' ||
      pc.iceConnectionState === 'failed';
    if (degraded && pc.signalingState !== 'closed') {
      this.enterReconnecting('Connection paused in background. Reconnecting...');
      this.triggerIceRestartNow(this.sessionGeneration);
    } else if (pc.connectionState === 'connected') {
      this.refreshLinkMetrics();
    }
  }

  /**
   * Called when the device switches networks (online / Wi-Fi <-> 5G change).
   * Re-probes signaling and restarts ICE immediately so active sessions roam smoothly.
   */
  handleNetworkChange(): void {
    if (this.isClosedManually) return;
    this.adapter?.probeOrReconnect?.();
    if (this.isRelayFallbackActive || !this.pc) return;
    const pc = this.pc;
    if (this.hasNotifiedChannels && pc.signalingState !== 'closed') {
      this.enterReconnecting('Network changed. Reconnecting...');
      this.triggerIceRestartNow(this.sessionGeneration);
    }
  }

  private markRelayPeerActive(): void {
    if (this.relayPeerLeftTimer) {
      clearTimeout(this.relayPeerLeftTimer);
      this.relayPeerLeftTimer = null;
    }
    if (this.isInReconnectState) {
      this.isInReconnectState = false;
      this.clearDisconnectTimers();
      this.events.onReconnected?.();
    }
  }

  private clearDisconnectTimers(): void {
    if (this.disconnectGraceTimer) {
      clearTimeout(this.disconnectGraceTimer);
      this.disconnectGraceTimer = null;
    }
    if (this.disconnectRestartTimer) {
      clearTimeout(this.disconnectRestartTimer);
      this.disconnectRestartTimer = null;
    }
  }

  private enterReconnecting(reason: string): void {
    if (this.isClosedManually) return;
    if (!this.isInReconnectState) {
      this.isInReconnectState = true;
      this.events.onReconnecting?.(reason);
    }
    if (!this.disconnectGraceTimer) {
      this.disconnectGraceTimer = setTimeout(() => {
        this.disconnectGraceTimer = null;
        if (this.isClosedManually) return;
        const stillDown = this.isRelayFallbackActive
          ? Boolean(this.relayPeerLeftTimer)
          : !this.pc ||
            this.pc.connectionState === 'disconnected' ||
            this.pc.connectionState === 'failed' ||
            this.pc.connectionState === 'connecting';
        if (stillDown) {
          console.log('[PeerConnection] Connection remained down after 60s grace window');
          this.isInReconnectState = false;
          this.events.onDisconnected?.();
        }
      }, POST_CONNECT_GRACE_MS);
    }
  }

  private triggerIceRestartNow(gen: number): void {
    if (!this.isActiveGeneration(gen) || !this.pc || this.pc.signalingState === 'closed') return;
    const now = Date.now();
    if (now - this.lastRestartRequestedAt < 1000) return;
    this.lastRestartRequestedAt = now;
    if (this.role === 'offerer') {
      void this.enqueueSignaling(gen, () => this.performIceRestart(gen, this.hasNotifiedChannels));
    } else {
      if (this.hasNotifiedChannels) {
        if (this.postConnectRestartAttempts >= MAX_POST_CONNECT_ICE_RESTARTS) return;
        this.postConnectRestartAttempts += 1;
      } else {
        this.iceRestartAttempts += 1;
      }
      this.send({ type: 'ice-restart-request' });
    }
  }

  /** Tear down the connection and all resources. */
  close(): void {
    this.isClosedManually = true;
    this.sessionGeneration += 1;
    this.signalingQueue = Promise.resolve();
    this.events = {}; // Detach event callbacks to prevent error transitions on intentional closure

    this.clearDisconnectTimers();
    this.isInReconnectState = false;
    this.postConnectRestartAttempts = 0;
    if (this.iceFailureTimer) {
      clearTimeout(this.iceFailureTimer);
      this.iceFailureTimer = null;
    }
    this.clearWsRelayFallbackTimer();
    this.resetRelayState();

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
    this.customIcePrefetchPromise = null;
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
        onBinaryMessage: (buf: ArrayBuffer) => {
          if (!this.isActiveGeneration(gen)) return;
          this.markRelayPeerActive();
          this.relayRecvChain = this.relayRecvChain.then(async () => {
            await this.handleIncomingBinaryRelayFrame(buf, gen);
          });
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
      .connect(this.roomCode, isCreate, this.roomSecret || undefined)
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
        if (this.relayPeerLeftTimer) {
          clearTimeout(this.relayPeerLeftTimer);
          this.relayPeerLeftTimer = null;
        }
        if (Array.isArray(msg.iceServers) && msg.iceServers.length > 0) {
          this.runtimeTurnServers = msg.iceServers;
          this.hasTurnConfigured = true;
        } else if (typeof msg.hasTurn === 'boolean') {
          this.hasTurnConfigured = Boolean(msg.hasTurn || this.hasBuildTimeTurn());
        }
        // If already connected on WebRTC and signaling reconnected while media is degraded, heal immediately.
        if (this.isRelayFallbackActive) {
          this.markRelayPeerActive();
          return;
        }
        if (this.hasNotifiedChannels) {
          if (
            this.role === 'offerer' &&
            this.pc &&
            this.pc.signalingState !== 'closed' &&
            (this.pc.connectionState === 'disconnected' ||
              this.pc.connectionState === 'failed' ||
              this.pc.iceConnectionState === 'disconnected' ||
              this.pc.iceConnectionState === 'failed')
          ) {
            this.triggerIceRestartNow(gen);
          }
          return;
        }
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
          void this.enqueueSignaling(gen, () => this.performIceRestart(gen, this.hasNotifiedChannels));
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

      case 'relay-kex':
        // Never let a late racing relay fallback hijack an already-connected direct link (e.g. phone hotspot).
        if (this.hasNotifiedChannels && !this.isRelayFallbackActive && this.pc?.connectionState === 'connected') {
          return;
        }
        if (msg.publicKey && !this.pendingRemoteRelayKey && !this.relaySendKey) {
          this.pendingRemoteRelayKey = msg.publicKey;
          this.remoteLinkSecretBound = msg.linkSecretBound === true;
          this.remoteSupportsBinaryRelay = msg.binaryRelay === true;
          if (!this.relayStarted) {
            void this.activateWsRelayFallback(gen, onRoomReady);
          } else {
            void this.completeRelayKeyExchange(gen, onRoomReady);
          }
        }
        break;

      case 'relay-packet':
        this.markRelayPeerActive();
        if (
          typeof msg.iv === 'string' &&
          typeof msg.data === 'string' &&
          typeof msg.seq === 'number' &&
          Number.isSafeInteger(msg.seq) &&
          msg.seq >= 0
        ) {
          const lane = msg.lane === 'file' ? 'file' : 'control';
          const ivB64 = msg.iv;
          const dataB64 = msg.data;
          const seq = msg.seq;
          this.relayRecvChain = this.relayRecvChain.then(async () => {
            await this.handleIncomingRelayPacket(lane, seq, ivB64, dataB64, gen);
          });
        }
        break;

      case 'peer-left':
        if (this.isRelayFallbackActive) {
          this.enterReconnecting('Other device stepped away. Waiting to reconnect...');
          if (!this.relayPeerLeftTimer) {
            // Allow 30s grace window so backgrounded mobile devices can auto-reconnect cleanly.
            this.relayPeerLeftTimer = setTimeout(() => {
              this.relayPeerLeftTimer = null;
              if (!this.isActiveGeneration(gen) || !this.isRelayFallbackActive) return;
              this.clearDisconnectTimers();
              this.isInReconnectState = false;
              this.relayControlChannel?.close();
              this.relayFileChannel?.close();
              this.events.onDisconnected?.();
            }, WS_RELAY_PEER_LEFT_GRACE_MS);
          }
          return;
        }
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
    const iceConnectionState = this.isRelayFallbackActive
      ? 'relay (e2e-ws)'
      : this.pc?.iceConnectionState || 'new';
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
      if (typeof nominatedPair.currentRoundTripTime === 'number' && Number.isFinite(nominatedPair.currentRoundTripTime)) {
        this.currentRttMs = Math.max(0, Math.round(nominatedPair.currentRoundTripTime * 1000));
      }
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

  private clearWsRelayFallbackTimer(): void {
    if (this.wsRelayFallbackTimer) {
      clearTimeout(this.wsRelayFallbackTimer);
      this.wsRelayFallbackTimer = null;
    }
  }

  private resetRelayState(): void {
    this.isRelayFallbackActive = false;
    this.relayStarted = false;
    this.relayKeyPair = null;
    this.relayLocalPublicJwk = null;
    this.relaySendKey = null;
    this.relayRecvKey = null;
    this.relaySendSeq = 0;
    this.relayRecvMaxSeq = -1;
    this.relayRecvSeen.clear();
    this.relaySafetyCode = null;
    this.relayLinkSecretBound = false;
    this.remoteSupportsBinaryRelay = false;
    this.currentRttMs = null;
    this.lastMetricsRefreshAt = 0;
    this.pendingRemoteRelayKey = null;
    this.remoteLinkSecretBound = null;
    this.pendingRelayPackets = [];
    this.pendingBinaryRelayFrames = [];
    this.relayRecvChain = Promise.resolve();
    if (this.relayPeerLeftTimer) {
      clearTimeout(this.relayPeerLeftTimer);
      this.relayPeerLeftTimer = null;
    }
    try {
      this.relayControlChannel?.close();
    } catch {}
    try {
      this.relayFileChannel?.close();
    } catch {}
    this.relayControlChannel = null;
    this.relayFileChannel = null;
  }

  private armWsRelayFallbackTimer(gen: number): void {
    if (
      this.wsRelayFallbackTimer ||
      this.isRelayFallbackActive ||
      this.hasNotifiedChannels ||
      this.adapter?.mode !== 'websocket'
    ) {
      return;
    }
    // Keep 12s fallback without TURN; allow 20s when TURN is configured so stalled or blocked
    // TURN servers still degrade cleanly to encrypted WS relay before the 32s join watchdog.
    const delayMs = this.hasTurnConfigured ? WS_RELAY_FALLBACK_TURN_MS : WS_RELAY_FALLBACK_MS;
    this.wsRelayFallbackTimer = setTimeout(() => {
      this.wsRelayFallbackTimer = null;
      if (!this.isActiveGeneration(gen) || this.hasNotifiedChannels || this.isRelayFallbackActive) {
        return;
      }
      if (
        this.pc?.connectionState === 'connected' ||
        this.pc?.iceConnectionState === 'connected' ||
        this.pc?.iceConnectionState === 'completed'
      ) {
        return;
      }
      console.log(
        this.hasTurnConfigured
          ? '[PeerConnection] TURN relay timed out on this network. Engaging encrypted WebSocket relay fallback...'
          : '[PeerConnection] Direct P2P timed out on this network. Engaging encrypted WebSocket relay fallback...',
      );
      void this.activateWsRelayFallback(gen, this.relayOnReady || undefined);
    }, delayMs);
  }

  private async activateWsRelayFallback(
    gen: number,
    onReady?: (code: string) => void,
  ): Promise<void> {
    if (
      !this.isActiveGeneration(gen) ||
      this.relayStarted ||
      this.hasNotifiedChannels ||
      this.adapter?.mode !== 'websocket'
    ) {
      return;
    }
    this.relayStarted = true;
    this.clearIceFailureTimer();
    this.clearWsRelayFallbackTimer();
    if (!this.relayOnReady && onReady) this.relayOnReady = onReady;

    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      this.events.onError?.(
        new Error('Encrypted fallback relay requires HTTPS (WebCrypto unavailable on plain HTTP LAN).'),
      );
      return;
    }

    this.events.onStageChange?.('opening-channels', 'Switching to encrypted relay...');
    try {
      const keyPair = await subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveKey', 'deriveBits'],
      );
      if (!this.isActiveGeneration(gen)) return;
      this.relayKeyPair = keyPair;
      const publicJwk = await subtle.exportKey('jwk', keyPair.publicKey);
      if (!this.isActiveGeneration(gen)) return;
      if (typeof publicJwk.x !== 'string' || typeof publicJwk.y !== 'string') {
        throw new Error('Exported ECDH public key missing coordinates');
      }
      this.relayLocalPublicJwk = { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y };

      this.send({
        type: 'relay-kex',
        publicKey: this.relayLocalPublicJwk,
        linkSecretBound: Boolean(this.roomSecret),
        binaryRelay: typeof this.adapter?.sendBinary === 'function',
      });
      await this.completeRelayKeyExchange(gen, onReady);
    } catch {
      if (this.isActiveGeneration(gen) && !this.hasNotifiedChannels) {
        this.events.onError?.(new Error('Could not initialize encrypted relay session.'));
      }
    }
  }

  private buildRelayAad(direction: 'o2a' | 'a2o', lane: 'control' | 'file', seq: number): Uint8Array<ArrayBuffer> {
    const encoded = new TextEncoder().encode(
      `pinnpointt-relay-v2|${direction}|${lane}|${seq}|${this.roomCode || 'pinnpointt-room'}`,
    );
    const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
    out.set(encoded);
    return out;
  }

  private isSeqReplayOrTooOld(seq: number): boolean {
    const REPLAY_WINDOW = 1024;
    if (!Number.isSafeInteger(seq) || seq < 0) return true;
    if (this.relayRecvSeen.has(seq)) return true;
    if (this.relayRecvMaxSeq >= 0 && seq + REPLAY_WINDOW <= this.relayRecvMaxSeq) return true;
    return false;
  }

  private acceptRelaySeq(seq: number): boolean {
    const REPLAY_WINDOW = 1024;
    if (this.isSeqReplayOrTooOld(seq)) return false;
    this.relayRecvSeen.add(seq);
    if (seq > this.relayRecvMaxSeq) {
      this.relayRecvMaxSeq = seq;
    }
    if (this.relayRecvSeen.size > REPLAY_WINDOW * 2) {
      const floor = this.relayRecvMaxSeq - REPLAY_WINDOW;
      for (const s of this.relayRecvSeen) {
        if (s < floor) this.relayRecvSeen.delete(s);
      }
    }
    return true;
  }

  private async completeRelayKeyExchange(
    gen: number,
    onReady?: (code: string) => void,
  ): Promise<void> {
    if (
      !this.isActiveGeneration(gen) ||
      this.relaySendKey ||
      !this.relayKeyPair ||
      !this.relayLocalPublicJwk ||
      !this.pendingRemoteRelayKey
    ) {
      return;
    }
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return;

    const rpk = this.pendingRemoteRelayKey;
    if (
      rpk.kty !== 'EC' ||
      rpk.crv !== 'P-256' ||
      typeof rpk.x !== 'string' ||
      typeof rpk.y !== 'string' ||
      !BASE64URL_PATTERN.test(rpk.x) ||
      !BASE64URL_PATTERN.test(rpk.y)
    ) {
      return;
    }

    const remotePublic = await subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', x: rpk.x, y: rpk.y },
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    if (!this.isActiveGeneration(gen) || this.relaySendKey) return;

    const sharedBits = await subtle.deriveBits(
      { name: 'ECDH', public: remotePublic },
      this.relayKeyPair.privateKey,
      256,
    );
    if (!this.isActiveGeneration(gen) || this.relaySendKey) return;

    const localCoord = `${this.relayLocalPublicJwk.x}.${this.relayLocalPublicJwk.y}`;
    const remoteCoord = `${rpk.x}.${rpk.y}`;
    const offererCoord = this.role === 'answerer' ? remoteCoord : localCoord;
    const answererCoord = this.role === 'answerer' ? localCoord : remoteCoord;
    const roomLabel = this.roomCode || 'pinnpointt-room';

    // Downgrade resistance: a guest arriving via a #k= invite link MUST NOT downgrade to unauthenticated KEX.
    const localHasSecret = Boolean(this.roomSecret);
    const remoteHasSecret = this.remoteLinkSecretBound === true;
    if (this.role === 'answerer' && localHasSecret && !remoteHasSecret) {
      this.events.onError?.(
        new Error('Relay invite secret mismatch detected. Connection aborted for your safety.'),
      );
      return;
    }
    const useLinkSecret = localHasSecret && remoteHasSecret;
    const secretBinding = useLinkSecret ? `|${this.roomSecret}` : '';
    const transcript = `pinnpointt-relay-v2|${roomLabel}|${offererCoord}|${answererCoord}${secretBinding}`;

    const encoder = new TextEncoder();
    const saltHash = new Uint8Array(await subtle.digest('SHA-256', encoder.encode(transcript)));
    const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);

    const [o2aKey, a2oKey, safetyCode] = await Promise.all([
      subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: saltHash,
          info: encoder.encode('pinnpointt-relay-v2:o2a'),
        },
        hkdfKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      ),
      subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: saltHash,
          info: encoder.encode('pinnpointt-relay-v2:a2o'),
        },
        hkdfKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      ),
      deriveSafetyCode(transcript),
    ]);
    if (!this.isActiveGeneration(gen) || this.relaySendKey) return;

    const isAnswerer = this.role === 'answerer';
    const sendDir: 'o2a' | 'a2o' = isAnswerer ? 'a2o' : 'o2a';
    this.relaySendKey = isAnswerer ? a2oKey : o2aKey;
    this.relayRecvKey = isAnswerer ? o2aKey : a2oKey;
    this.relaySafetyCode = safetyCode;
    this.relayLinkSecretBound = useLinkSecret;
    this.isRelayFallbackActive = true;

    const stalePc = this.pc;
    this.pc = null;

    const encryptAndDispatch = async (
      lane: 'control' | 'file',
      payload: Uint8Array<ArrayBuffer>,
      _byteSize: number,
      onFlushed: () => void,
    ): Promise<void> => {
      if (!this.isActiveGeneration(gen) || !this.relaySendKey) {
        onFlushed();
        return;
      }
      const seq = this.relaySendSeq;
      this.relaySendSeq += 1;
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
      const additionalData = this.buildRelayAad(sendDir, lane, seq);
      // RelayedDataChannel.send() allocates a dedicated tagged buffer per frame (zero extra copy).
      const cipherBuf = await subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData },
        this.relaySendKey,
        payload,
      );
      const cipherBytes = new Uint8Array(cipherBuf);
      const canUseBinary =
        this.remoteSupportsBinaryRelay &&
        typeof this.adapter?.sendBinary === 'function' &&
        seq <= 0xffffffff;
      if (canUseBinary && BINARY_RELAY_HEADER_BYTES + cipherBytes.byteLength <= MAX_BINARY_RELAY_BYTES) {
        const frame = new Uint8Array(BINARY_RELAY_HEADER_BYTES + cipherBytes.byteLength);
        frame[0] = BINARY_RELAY_MAGIC;
        frame[1] = lane === 'file' ? 0x01 : 0x00;
        new DataView(frame.buffer).setUint32(2, seq >>> 0, false);
        frame.set(iv, 6);
        frame.set(cipherBytes, BINARY_RELAY_HEADER_BYTES);
        this.adapter!.sendBinary!(frame);
      } else {
        const dataB64 = bytesToBase64(cipherBytes);
        if (dataB64.length > MAX_RELAY_CIPHERTEXT_CHARS) {
          onFlushed();
          throw new Error('Encrypted relay frame exceeds maximum packet size');
        }
        this.send({
          type: 'relay-packet',
          lane,
          seq,
          iv: bytesToBase64(iv),
          data: dataB64,
        });
      }
      // Apply genuine backpressure when the underlying WebSocket send buffer is saturated.
      while (
        this.isActiveGeneration(gen) &&
        this.relaySendKey &&
        (this.adapter?.getBufferedAmount?.() ?? 0) > WS_RELAY_BACKPRESSURE_HIGH_WATER
      ) {
        await new Promise<void>((resolve) => setTimeout(resolve, WS_RELAY_BACKPRESSURE_POLL_MS));
      }
      onFlushed();
    };

    const ctrl = new RelayedDataChannel('control', encryptAndDispatch);
    const file = new RelayedDataChannel('file', encryptAndDispatch);
    this.relayControlChannel = ctrl;
    this.relayFileChannel = file;

    // Attach replacement relay channels BEFORE closing stalePc so old DataChannel close events are ignored.
    this.hasNotifiedChannels = false;
    this.setupControlChannel(ctrl as unknown as RTCDataChannel);
    this.setupFileChannel(file as unknown as RTCDataChannel);

    if (stalePc) {
      try {
        stalePc.close();
      } catch {}
    }

    this.connectionType = 'relayed';
    // Built-in WebSocket relay always enforces the public 3 MB cap even if custom TURN settings exist locally.
    this.usingCustomRelay = false;
    this.events.onConnectionTypeChange?.('relayed', false);

    ctrl._open();
    file._open();
    const readyCb = this.relayOnReady || onReady;
    if (this.role === 'answerer' && readyCb) {
      readyCb(this.roomCode);
    }
    this.emitTelemetry();
    this.maybeNotifyConnected();
    // Emit safety code AFTER channelsReady/attachDataChannel so chat reset never clears the SAS notice.
    this.events.onSafetyCode?.(safetyCode, { linkSecretBound: useLinkSecret, viaRelay: true });

    if (this.pendingRelayPackets.length > 0) {
      const early = this.pendingRelayPackets;
      this.pendingRelayPackets = [];
      for (const pkt of early) {
        this.relayRecvChain = this.relayRecvChain.then(async () => {
          await this.handleIncomingRelayPacket(pkt.lane, pkt.seq, pkt.ivB64, pkt.dataB64, gen);
        });
      }
    }
    if (this.pendingBinaryRelayFrames.length > 0) {
      const earlyBin = this.pendingBinaryRelayFrames;
      this.pendingBinaryRelayFrames = [];
      for (const bin of earlyBin) {
        this.relayRecvChain = this.relayRecvChain.then(async () => {
          await this.handleIncomingBinaryRelayFrame(bin, gen);
        });
      }
    }
  }

  private async handleIncomingBinaryRelayFrame(buf: ArrayBuffer, gen: number): Promise<void> {
    if (!this.isActiveGeneration(gen)) return;
    if (!this.relayRecvKey) {
      if (this.pendingBinaryRelayFrames.length < 64) {
        this.pendingBinaryRelayFrames.push(buf);
      }
      return;
    }
    if (buf.byteLength <= BINARY_RELAY_HEADER_BYTES || buf.byteLength > MAX_BINARY_RELAY_BYTES) return;
    const view = new DataView(buf, 0, BINARY_RELAY_HEADER_BYTES);
    if (view.getUint8(0) !== BINARY_RELAY_MAGIC) return;
    const laneByte = view.getUint8(1);
    if (laneByte !== 0x00 && laneByte !== 0x01) return;
    const lane: 'control' | 'file' = laneByte === 0x01 ? 'file' : 'control';
    const seq = view.getUint32(2, false);
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return;
    try {
      if (this.isSeqReplayOrTooOld(seq)) return;
      const ivBytes = new Uint8Array(buf, 6, 12);
      const cipherBytes = new Uint8Array(buf, BINARY_RELAY_HEADER_BYTES);
      const recvDir: 'o2a' | 'a2o' = this.role === 'answerer' ? 'o2a' : 'a2o';
      const additionalData = this.buildRelayAad(recvDir, lane, seq);
      const plainBuf = await subtle.decrypt(
        { name: 'AES-GCM', iv: ivBytes, additionalData },
        this.relayRecvKey,
        cipherBytes,
      );
      if (!this.isActiveGeneration(gen)) return;
      if (!this.acceptRelaySeq(seq)) return;

      const bytes = new Uint8Array(plainBuf);
      if (bytes.length === 0) return;
      const tag = bytes[0];
      const body = bytes.subarray(1);
      const target = lane === 'file' ? this.relayFileChannel : this.relayControlChannel;
      if (!target) return;
      if (tag === 0x01) {
        target._emitMessage(new TextDecoder().decode(body));
      } else if (tag === 0x02) {
        const out = new ArrayBuffer(body.byteLength);
        new Uint8Array(out).set(body);
        target._emitMessage(out);
      }
    } catch {
      // Ignore tampered, replayed, lane-swapped, or out-of-session binary relay frames
    }
  }

  private async handleIncomingRelayPacket(
    lane: 'control' | 'file',
    seq: number,
    ivB64: string,
    dataB64: string,
    gen: number,
  ): Promise<void> {
    if (!this.isActiveGeneration(gen)) return;
    if (!this.relayRecvKey) {
      // Buffer early packets (e.g., offerer's peer-intro) while WebCrypto key derivation finishes.
      if (this.pendingRelayPackets.length < 64) {
        this.pendingRelayPackets.push({ lane, seq, ivB64, dataB64 });
      }
      return;
    }
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return;
    try {
      if (this.isSeqReplayOrTooOld(seq)) return;
      const ivBytes = base64ToBytes(ivB64);
      if (ivBytes.byteLength !== 12) return;

      const recvDir: 'o2a' | 'a2o' = this.role === 'answerer' ? 'o2a' : 'a2o';
      const cipherBytes = base64ToBytes(dataB64);
      const additionalData = this.buildRelayAad(recvDir, lane, seq);
      const plainBuf = await subtle.decrypt(
        { name: 'AES-GCM', iv: ivBytes, additionalData },
        this.relayRecvKey,
        cipherBytes,
      );
      if (!this.isActiveGeneration(gen)) return;
      // Record sequence only after AES-GCM authentication succeeds.
      if (!this.acceptRelaySeq(seq)) return;

      const bytes = new Uint8Array(plainBuf);
      if (bytes.length === 0) return;
      const tag = bytes[0];
      const body = bytes.subarray(1);
      const target = lane === 'file' ? this.relayFileChannel : this.relayControlChannel;
      if (!target) return;
      if (tag === 0x01) {
        target._emitMessage(new TextDecoder().decode(body));
      } else if (tag === 0x02) {
        const out = new ArrayBuffer(body.byteLength);
        new Uint8Array(out).set(body);
        target._emitMessage(out);
      }
    } catch {
      // Ignore tampered, replayed, lane-swapped, or out-of-session packets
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
      if (this.isRelayFallbackActive) return;
      // Post-connection failure: keep the room alive up to 60s and attempt ICE restarts!
      if (this.hasNotifiedChannels) {
        this.enterReconnecting('Connection interrupted. Reconnecting...');
        this.triggerIceRestartNow(gen);
        return;
      }
      const now = Date.now();
      // Coalesce duplicate connectionstatechange + iceconnectionstatechange 'failed' events within 1s
      if (now - this.lastRestartRequestedAt < 1000) {
        return;
      }
      if (
        this.adapter?.mode === 'websocket' &&
        ((!this.hasTurnConfigured && this.iceRestartAttempts >= 1) || this.iceRestartAttempts >= 2)
      ) {
        void this.activateWsRelayFallback(gen, this.relayOnReady || undefined);
        return;
      }
      if (this.iceRestartAttempts < 2) {
        this.lastRestartRequestedAt = now;
        if (this.role === 'offerer') {
          void this.enqueueSignaling(gen, () => this.performIceRestart(gen));
        } else {
          this.iceRestartAttempts += 1;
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
          this.clearWsRelayFallbackTimer();
          this.clearDisconnectTimers();
          this.postConnectRestartAttempts = 0;
          if (this.isInReconnectState) {
            this.isInReconnectState = false;
            this.events.onReconnected?.();
          }
          this.emitTelemetry();
          void this.inspectActiveCandidatePair(pc, gen);
          this.maybeNotifyConnected();
          break;
        case 'disconnected':
          this.emitTelemetry();
          if (this.hasNotifiedChannels) {
            this.enterReconnecting('Connection paused. Reconnecting...');
            // Attempt an automatic ICE restart after 2.5s if the link hasn't self-recovered.
            if (!this.disconnectRestartTimer) {
              this.disconnectRestartTimer = setTimeout(() => {
                this.disconnectRestartTimer = null;
                if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
                if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') {
                  this.triggerIceRestartNow(gen);
                }
              }, POST_CONNECT_RESTART_DELAY_MS);
            }
          } else if (!this.disconnectGraceTimer) {
            this.disconnectGraceTimer = setTimeout(() => {
              this.disconnectGraceTimer = null;
              if (!this.isActiveGeneration(gen) || this.pc !== pc) return;
              if (pc.connectionState === 'disconnected') {
                console.log('[PeerConnection] Connection remained disconnected after grace period');
                this.events.onDisconnected?.();
              }
            }, PRE_CONNECT_DISCONNECT_GRACE_MS);
          }
          break;
        case 'failed':
          this.emitTelemetry();
          handleIceFailureTransition();
          break;
        case 'closed':
          this.clearIceFailureTimer();
          this.clearDisconnectTimers();
          this.isInReconnectState = false;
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

  private async performIceRestart(gen: number, isPostConnect = false): Promise<void> {
    if (!this.isActiveGeneration(gen) || !this.pc) return;
    const pc = this.pc;
    if (pc.signalingState === 'closed' || pc.signalingState !== 'stable') return;
    if (isPostConnect) {
      if (this.postConnectRestartAttempts >= MAX_POST_CONNECT_ICE_RESTARTS) return;
      this.postConnectRestartAttempts += 1;
      console.warn(`[PeerConnection] Attempting post-connect ICE restart (#${this.postConnectRestartAttempts})...`);
    } else {
      if (this.iceRestartAttempts >= 2) return;
      this.iceRestartAttempts += 1;
      console.warn(`[PeerConnection] Attempting ICE restart (#${this.iceRestartAttempts})...`);
    }
    this.clearIceFailureTimer();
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
    const custom = await this.prefetchCustomIceServers();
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
    this.armWsRelayFallbackTimer(gen);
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
      const custom = await this.prefetchCustomIceServers();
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
    this.armWsRelayFallbackTimer(gen);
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

  private async emitDirectDtlsSafetyCode(pc: RTCPeerConnection, gen: number): Promise<void> {
    if (this.hasEmittedDtlsSas || this.isRelayFallbackActive || !this.isActiveGeneration(gen)) return;
    const localFp = extractDtlsFingerprint(pc.localDescription?.sdp);
    const remoteFp = extractDtlsFingerprint(pc.remoteDescription?.sdp);
    if (!localFp || !remoteFp) return;
    this.hasEmittedDtlsSas = true;
    const offererFp = this.role === 'answerer' ? remoteFp : localFp;
    const answererFp = this.role === 'answerer' ? localFp : remoteFp;
    const roomLabel = this.roomCode || 'pinnpointt-room';
    const code = await deriveSafetyCode(`pinnpointt-dtls-v1|${roomLabel}|${offererFp}|${answererFp}`);
    if (!this.isActiveGeneration(gen) || this.isRelayFallbackActive) return;
    this.relaySafetyCode = code;
    this.relayLinkSecretBound = false;
    this.events.onSafetyCode?.(code, { linkSecretBound: false, viaRelay: false });
  }

  private maybeNotifyConnected(): void {
    if (this.hasNotifiedChannels) return;
    if (
      this.controlChannel &&
      this.controlChannel.readyState === 'open' &&
      this.fileChannel &&
      this.fileChannel.readyState === 'open'
    ) {
      this.hasNotifiedChannels = true;
      this.clearIceFailureTimer();
      this.clearWsRelayFallbackTimer();
      if (this.pc && !this.isRelayFallbackActive) {
        void this.emitDirectDtlsSafetyCode(this.pc, this.sessionGeneration);
      }
      this.events.onConnected?.();
      this.dataChannelCallback?.(this.controlChannel);
      this.channelsReadyCallback?.(this.controlChannel, this.fileChannel);
    }
  }

  private setupControlChannel(dc: RTCDataChannel): void {
    dc.binaryType = 'arraybuffer';
    this.controlChannel = dc;

    const onOpen = () => {
      if (this.controlChannel !== dc) return;
      this.emitTelemetry();
      this.maybeNotifyConnected();
    };

    if (dc.readyState === 'open') {
      onOpen();
    } else {
      dc.addEventListener('open', onOpen);
    }

    dc.addEventListener('close', () => {
      if (this.controlChannel !== dc) {
        return; // Stale DataChannel closed after switching to relay or reconnecting
      }
      console.log('[PeerConnection] Control DataChannel closed');
      this.controlChannel = null;
      this.emitTelemetry();
      if (!this.isClosedManually) {
        this.events.onDisconnected?.();
      }
    });

    dc.addEventListener('error', (event) => {
      if (this.controlChannel !== dc) return;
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
      if (this.fileChannel !== dc) return;
      this.emitTelemetry();
      this.maybeNotifyConnected();
    };

    if (dc.readyState === 'open') {
      onOpen();
    } else {
      dc.addEventListener('open', onOpen);
    }

    dc.addEventListener('close', () => {
      if (this.fileChannel !== dc) {
        return; // Stale DataChannel closed after switching to relay or reconnecting
      }
      console.log('[PeerConnection] File DataChannel closed');
      this.fileChannel = null;
      this.emitTelemetry();
      if (!this.isClosedManually) {
        this.events.onDisconnected?.();
      }
    });

    dc.addEventListener('error', (event) => {
      if (this.fileChannel !== dc) return;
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
