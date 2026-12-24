/**
 * Hybrid & Serverless Signaling Adapter for PinnPointt.
 *
 * Provides a clean abstraction layer for WebRTC signaling:
 * 1. Primary: Direct high-speed WebSocket relay.
 * 2. Fallback: 100% Serverless P2P signaling via Nostr relays using Trystero
 *    (derived deterministically from room code, e.g. `pinnpointt-v1-${roomCode}`).
 *
 * Automatically falls back to serverless mode if the WebSocket signaling server
 * does not respond within 6,000ms (leaving sufficient headroom inside the room join watchdog).
 */

import type { joinRoom as JoinRoomFn } from 'trystero/nostr';
import { getCustomIceServersFromStorage, getRtcConfiguration } from './PeerConnection';

export type SignalingMode = 'websocket' | 'serverless';

export interface SignalingMessage {
  type: string;
  room?: string;
  sdp?: string;
  candidate?: RTCIceCandidateInit;
  iceServers?: RTCIceServer[];
  hasTurn?: boolean;
  publicKey?: JsonWebKey;
  linkSecretBound?: boolean;
  binaryRelay?: boolean;
  lane?: 'control' | 'file';
  seq?: number;
  iv?: string;
  data?: string;
  message?: string;
}

export interface SignalingAdapterEvents {
  onOpen?: () => void;
  onMessage?: (msg: SignalingMessage) => void;
  onBinaryMessage?: (data: ArrayBuffer) => void;
  onError?: (err: Error) => void;
  onClose?: () => void;
  onFallback?: (reason: string, mode: SignalingMode) => void;
}

export interface SignalingAdapter {
  readonly mode: SignalingMode;
  connect(roomCode: string, isCreate: boolean, roomSecret?: string): Promise<void>;
  send(msg: SignalingMessage): void;
  sendBinary?(frame: Uint8Array<ArrayBuffer> | ArrayBuffer): boolean;
  getBufferedAmount?(): number;
  close(): void;
}

let serverlessPreloadPromise: Promise<unknown> | null = null;

/**
 * Warms the lazy Nostr serverless signaling chunk on idle so it is cached
 * in the Service Worker before a primary WebSocket outage occurs.
 */
export function preloadServerlessSignaling(): void {
  if (!serverlessPreloadPromise) {
    serverlessPreloadPromise = import('trystero/nostr').catch(() => {
      serverlessPreloadPromise = null;
    });
  }
}

const APP_NAMESPACE = 'pinnpointt-v1';
const FALLBACK_TIMEOUT_MS = 6_000;
const WS_RECONNECT_BASE_MS = 1_500;
const WS_RECONNECT_MAX_MS = 24_000;
const WS_RECONNECT_MAX_ATTEMPTS = 12;

// ---------------------------------------------------------------------------
// 1. WebSocket Signaling Adapter
// ---------------------------------------------------------------------------

export class WebSocketSignalingAdapter implements SignalingAdapter {
  readonly mode: SignalingMode = 'websocket';
  private ws: WebSocket | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private joinRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private hasRetriedJoin = false;
  private isClosedManually = false;
  private activeRoomCode = '';
  private isCreateAction = false;

  constructor(
    private readonly url: string,
    private readonly events: SignalingAdapterEvents,
  ) {}

  connect(roomCode: string, isCreate: boolean): Promise<void> {
    const cleanCode = roomCode.replace(/\s+/g, '').toUpperCase();
    this.isClosedManually = false;
    this.activeRoomCode = cleanCode;
    this.isCreateAction = isCreate;
    this.hasRetriedJoin = false;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.joinRetryTimer) {
      clearTimeout(this.joinRetryTimer);
      this.joinRetryTimer = null;
    }

    return new Promise<void>((resolve, reject) => {
      try {
        const ws = new WebSocket(this.url);
        ws.binaryType = 'arraybuffer';
        this.ws = ws;

        const onOpen = () => {
          ws.removeEventListener('open', onOpen);
          ws.removeEventListener('error', onError);
          this.reconnectAttempts = 0;

          // Client heartbeat ping every 20s
          if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.send({ type: 'ping' });
            }
          }, 20_000);

          this.events.onOpen?.();
          this.send({ type: isCreate ? 'create' : 'join', room: cleanCode });
          resolve();
        };

        const onError = (e: Event) => {
          ws.removeEventListener('open', onOpen);
          ws.removeEventListener('error', onError);
          const err = new Error(`WebSocket connection to ${this.url} failed`);
          this.events.onError?.(err);
          reject(err);
        };

        ws.addEventListener('open', onOpen);
        ws.addEventListener('error', onError);

        ws.addEventListener('message', (event: MessageEvent) => {
          if (event.data instanceof ArrayBuffer) {
            this.events.onBinaryMessage?.(event.data);
            return;
          }
          if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
            void event.data
              .arrayBuffer()
              .then((buf) => this.events.onBinaryMessage?.(buf))
              .catch(() => {});
            return;
          }
          if (typeof event.data !== 'string') return;
          try {
            const msg = JSON.parse(event.data) as SignalingMessage;
            if (msg.type === 'pong') return;

            if (msg.type === 'room-not-found' && !this.isCreateAction && !this.hasRetriedJoin) {
              // Retry once after 700ms in case host is mid-reconnect or finishing room creation
              this.hasRetriedJoin = true;
              this.joinRetryTimer = setTimeout(() => {
                this.joinRetryTimer = null;
                if (!this.isClosedManually && this.ws?.readyState === WebSocket.OPEN) {
                  this.send({ type: 'join', room: cleanCode });
                }
              }, 700);
              return;
            }

            if (msg.type === 'room-joined' || msg.type === 'peer-joined') {
              if (this.joinRetryTimer) {
                clearTimeout(this.joinRetryTimer);
                this.joinRetryTimer = null;
              }
            }

            this.events.onMessage?.(msg);
          } catch {
            // ignore non-JSON messages
          }
        });

        ws.addEventListener('close', () => {
          if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
          }
          if (this.joinRetryTimer) {
            clearTimeout(this.joinRetryTimer);
            this.joinRetryTimer = null;
          }
          if (!this.isClosedManually) {
            this.events.onClose?.();
            // Automatically attempt reconnect with exponential backoff + jitter (capped)
            if (!this.reconnectTimer && this.reconnectAttempts < WS_RECONNECT_MAX_ATTEMPTS) {
              const expDelay = Math.min(
                WS_RECONNECT_MAX_MS,
                WS_RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempts),
              );
              const jitter = Math.floor(Math.random() * 500);
              const delayMs = expDelay + jitter;
              this.reconnectAttempts += 1;
              this.reconnectTimer = setTimeout(() => {
                this.reconnectTimer = null;
                if (!this.isClosedManually && this.activeRoomCode) {
                  console.log(
                    `[WebSocketSignaling] Auto-reconnecting (attempt ${this.reconnectAttempts}/${WS_RECONNECT_MAX_ATTEMPTS}) to ${this.url}...`,
                  );
                  this.connect(this.activeRoomCode, this.isCreateAction).catch(() => {});
                }
              }, delayMs);
            }
          }
        });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  send(msg: SignalingMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  sendBinary(frame: Uint8Array<ArrayBuffer> | ArrayBuffer): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(frame);
      return true;
    }
    return false;
  }

  getBufferedAmount(): number {
    return this.ws && this.ws.readyState === WebSocket.OPEN ? this.ws.bufferedAmount : 0;
  }

  close(): void {
    this.isClosedManually = true;
    if (this.joinRetryTimer) {
      clearTimeout(this.joinRetryTimer);
      this.joinRetryTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
    this.ws = null;
  }
}

// ---------------------------------------------------------------------------
// 2. Serverless Nostr P2P Signaling Adapter
// ---------------------------------------------------------------------------

export class ServerlessSignalingAdapter implements SignalingAdapter {
  readonly mode: SignalingMode = 'serverless';
  private room: ReturnType<typeof JoinRoomFn> | null = null;
  private action: any = null;
  private isClosedManually = false;
  private roomCode = '';
  private isCreate = false;
  private hasOffered = false;
  private activePeerId: string | null = null;

  constructor(private readonly events: SignalingAdapterEvents) {}

  async connect(roomCode: string, isCreate: boolean, _roomSecret?: string): Promise<void> {
    this.isClosedManually = false;
    this.roomCode = roomCode.replace(/\s+/g, '').toUpperCase();
    this.isCreate = isCreate;
    this.hasOffered = false;

    // Deterministic room identifier scoped to PinnPointt v1.
    // Keep Nostr password derived from the room ID so manual 6-char code joins remain
    // reachable during WebSocket outages; session authentication uses DTLS/relay SAS + #k= binding.
    const deterministicRoomId = `${APP_NAMESPACE}-${this.roomCode}`;

    try {
      const { joinRoom } = await import('trystero/nostr');
      if (this.isClosedManually) return;
      const { servers: customIceServers } = getCustomIceServersFromStorage();
      const room = joinRoom(
        {
          appId: APP_NAMESPACE,
          password: deterministicRoomId,
          rtcConfig: getRtcConfiguration([], customIceServers),
        },
        deterministicRoomId,
      );
      this.room = room;
      this.activePeerId = null;

      const action = room.makeAction('pinnpointt_signal', {
        onMessage: (data: unknown, context) => {
          const peerId = context?.peerId;
          if (!data || typeof data !== 'object') return;
          if (this.activePeerId && peerId && peerId !== this.activePeerId) return;
          const msg = data as SignalingMessage;

          if (this.isCreate && msg.type === 'peer-announce') {
            if (!this.activePeerId && peerId) {
              this.activePeerId = peerId;
            }
            if (!this.hasOffered) {
              this.hasOffered = true;
              this.events.onMessage?.({ type: 'peer-joined', room: this.roomCode });
            }
            return;
          }

          if (!this.activePeerId && peerId) {
            this.activePeerId = peerId;
          }
          this.events.onMessage?.(msg);
        },
      });
      this.action = action;

      // Handle peer presence (1:1 room cap)
      room.onPeerJoin = (peerId: string) => {
        if (this.activePeerId && this.activePeerId !== peerId) {
          console.warn(`[ServerlessSignaling] Ignoring extra peer ${peerId} (1:1 room full)`);
          return;
        }
        this.activePeerId = peerId;
        console.log(`[ServerlessSignaling] Peer joined room via Nostr: ${peerId}`);
        if (this.isCreate && !this.hasOffered) {
          this.hasOffered = true;
          this.events.onMessage?.({ type: 'peer-joined', room: this.roomCode });
        }
      };

      room.onPeerLeave = (peerId: string) => {
        if (this.activePeerId && peerId !== this.activePeerId) return;
        console.log(`[ServerlessSignaling] Peer left room via Nostr: ${peerId}`);
        this.activePeerId = null;
        this.hasOffered = false;
        this.events.onMessage?.({ type: 'peer-left' });
      };

      this.events.onOpen?.();

      if (this.isCreate) {
        // Creator gets immediate room-created signal
        setTimeout(() => {
          if (this.isClosedManually) return;
          this.events.onMessage?.({ type: 'room-created', room: this.roomCode });
        }, 50);
      } else {
        // Answerer announces presence in room
        setTimeout(() => {
          if (this.isClosedManually) return;
          this.send({ type: 'peer-announce', room: this.roomCode });
        }, 100);
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.events.onError?.(error);
      throw error;
    }
  }

  send(msg: SignalingMessage): void {
    if (this.action && typeof this.action.send === 'function') {
      try {
        void this.action.send(msg);
      } catch (err) {
        console.warn('[ServerlessSignaling] send failed:', err);
      }
    }
  }

  close(): void {
    this.isClosedManually = true;
    if (this.room) {
      try {
        void this.room.leave();
      } catch {
        // ignore
      }
      this.room = null;
      this.action = null;
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Hybrid Signaling Adapter (WebSocket Primary with Serverless Fallback)
// ---------------------------------------------------------------------------

export class HybridSignalingAdapter implements SignalingAdapter {
  private activeAdapter: SignalingAdapter | null = null;
  private currentMode: SignalingMode = 'websocket';
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private hasConnected = false;
  private isClosed = false;

  constructor(
    private readonly primaryUrl: string,
    private readonly events: SignalingAdapterEvents,
    private readonly fallbackTimeoutMs: number = FALLBACK_TIMEOUT_MS,
  ) {}

  get mode(): SignalingMode {
    return this.currentMode;
  }

  async connect(roomCode: string, isCreate: boolean, roomSecret?: string): Promise<void> {
    this.isClosed = false;
    this.hasConnected = false;

    return new Promise<void>((resolve, reject) => {
      let isResolved = false;

      const triggerFallback = (reason: string) => {
        if (this.hasConnected || this.isClosed || this.currentMode === 'serverless') return;

        console.warn(`[HybridSignaling] ${reason}. Activating 100% serverless P2P fallback.`);
        this.currentMode = 'serverless';

        if (this.activeAdapter) {
          try {
            this.activeAdapter.close();
          } catch {}
          this.activeAdapter = null;
        }

        const serverless = new ServerlessSignalingAdapter({
          onOpen: () => {
            if (!isResolved) {
              isResolved = true;
              resolve();
            }
            this.events.onOpen?.();
          },
          onMessage: (msg) => this.events.onMessage?.(msg),
          onError: (err) => this.events.onError?.(err),
          onClose: () => this.events.onClose?.(),
        });

        this.activeAdapter = serverless;
        this.events.onFallback?.(reason, 'serverless');

        serverless
          .connect(roomCode, isCreate, roomSecret)
          .then(() => {
            if (!isResolved) {
              isResolved = true;
              resolve();
            }
          })
          .catch((err) => {
            if (!isResolved) {
              isResolved = true;
              reject(err);
            }
          });
      };

      // Set fallback timer
      this.fallbackTimer = setTimeout(() => {
        triggerFallback(`Primary WebSocket server unresponsive after ${this.fallbackTimeoutMs}ms`);
      }, this.fallbackTimeoutMs);

      // Attempt primary WebSocket connection
      const wsAdapter = new WebSocketSignalingAdapter(this.primaryUrl, {
        onOpen: () => {
          this.hasConnected = true;
          if (this.fallbackTimer) {
            clearTimeout(this.fallbackTimer);
            this.fallbackTimer = null;
          }
          if (!isResolved) {
            isResolved = true;
            resolve();
          }
          this.events.onOpen?.();
        },
        onMessage: (msg) => {
          this.hasConnected = true;
          if (this.fallbackTimer) {
            clearTimeout(this.fallbackTimer);
            this.fallbackTimer = null;
          }
          this.events.onMessage?.(msg);
        },
        onBinaryMessage: (data) => {
          this.events.onBinaryMessage?.(data);
        },
        onError: (err) => {
          if (!this.hasConnected) {
            triggerFallback(`WebSocket connection failed (${err.message})`);
          } else {
            this.events.onError?.(err);
          }
        },
        onClose: () => {
          if (!this.hasConnected) {
            triggerFallback('WebSocket connection closed before establishing session');
          } else {
            this.events.onClose?.();
          }
        },
      });

      this.activeAdapter = wsAdapter;

      wsAdapter
        .connect(roomCode, isCreate)
        .then(() => {
          // connection initiated
        })
        .catch((err) => {
          triggerFallback(`WebSocket connect error: ${err.message}`);
        });
    });
  }

  send(msg: SignalingMessage): void {
    if (this.activeAdapter) {
      this.activeAdapter.send(msg);
    }
  }

  sendBinary(frame: Uint8Array<ArrayBuffer> | ArrayBuffer): boolean {
    return this.activeAdapter?.sendBinary?.(frame) ?? false;
  }

  getBufferedAmount(): number {
    return this.activeAdapter?.getBufferedAmount?.() ?? 0;
  }

  close(): void {
    this.isClosed = true;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.activeAdapter) {
      try {
        this.activeAdapter.close();
      } catch {}
      this.activeAdapter = null;
    }
  }
}
