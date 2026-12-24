/**
 * Hybrid & Serverless Signaling Adapter for PinnPointt.
 *
 * Provides a clean abstraction layer for WebRTC signaling:
 * 1. Primary: Direct high-speed WebSocket relay.
 * 2. Fallback: 100% Serverless P2P signaling via Nostr relays using Trystero
 *    (derived deterministically from room code, e.g. `pinnpointt-v1-${roomCode}`).
 *
 * Automatically falls back to serverless mode if the WebSocket signaling server
 * remains unreachable after retries and the cold-start budget elapses.
 */

import type { joinRoom as JoinRoomFn } from 'trystero/nostr';
import { getCustomIceServersFromStorage, getRtcConfiguration } from './PeerConnection';

export type SignalingMode = 'websocket' | 'serverless';

export interface SignalingMessage {
  type: string;
  room?: string;
  resumeToken?: string;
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
  probeOrReconnect?(): void;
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
const FALLBACK_TIMEOUT_MS = 22_000;
const WS_PRE_OPEN_RETRY_DELAYS_MS = [700, 1_500, 3_000];
const ROOM_NOT_FOUND_RETRY_DELAYS_MS = [600, 900, 1_200, 1_500, 2_000, 2_000];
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
  private joinRetryCount = 0;
  private isClosedManually = false;
  private activeRoomCode = '';
  private isCreateAction = false;
  private resumeToken = '';
  private lastInboundAt = 0;
  private wakeProbeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly url: string,
    private readonly events: SignalingAdapterEvents,
  ) {}

  connect(roomCode: string, isCreate: boolean): Promise<void> {
    const cleanCode = roomCode.replace(/\s+/g, '').toUpperCase();
    this.isClosedManually = false;
    this.activeRoomCode = cleanCode;
    this.isCreateAction = isCreate;
    this.joinRetryCount = 0;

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
          if (this.ws !== ws || this.isClosedManually) return;
          this.reconnectAttempts = 0;

          // Client heartbeat ping every 20s
          if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.send({ type: 'ping' });
            }
          }, 20_000);

          this.events.onOpen?.();
          this.send({
            type: isCreate ? 'create' : 'join',
            room: cleanCode,
            ...(this.resumeToken ? { resumeToken: this.resumeToken } : {}),
          });
          resolve();
        };

        const onError = (e: Event) => {
          ws.removeEventListener('open', onOpen);
          ws.removeEventListener('error', onError);
          if (this.ws !== ws) return;
          const err = new Error(`WebSocket connection to ${this.url} failed`);
          this.events.onError?.(err);
          reject(err);
        };

        ws.addEventListener('open', onOpen);
        ws.addEventListener('error', onError);

        ws.addEventListener('message', (event: MessageEvent) => {
          if (this.ws !== ws) return;
          this.lastInboundAt = Date.now();
          if (this.wakeProbeTimer) {
            clearTimeout(this.wakeProbeTimer);
            this.wakeProbeTimer = null;
          }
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

            if (
              (msg.type === 'room-created' || msg.type === 'room-joined') &&
              typeof msg.resumeToken === 'string' &&
              /^[a-f0-9]{32}$/.test(msg.resumeToken)
            ) {
              this.resumeToken = msg.resumeToken;
            }

            if (
              msg.type === 'room-not-found' &&
              !this.isCreateAction &&
              this.joinRetryCount < ROOM_NOT_FOUND_RETRY_DELAYS_MS.length
            ) {
              // Retry across ~8.2s in case host is waking up, creating the room, or mid-reconnect
              const retryDelayMs = ROOM_NOT_FOUND_RETRY_DELAYS_MS[this.joinRetryCount];
              this.joinRetryCount += 1;
              if (this.joinRetryTimer) clearTimeout(this.joinRetryTimer);
              this.joinRetryTimer = setTimeout(() => {
                this.joinRetryTimer = null;
                if (!this.isClosedManually && this.ws?.readyState === WebSocket.OPEN) {
                  this.send({
                    type: 'join',
                    room: cleanCode,
                    ...(this.resumeToken ? { resumeToken: this.resumeToken } : {}),
                  });
                }
              }, retryDelayMs);
              return;
            }

            if (msg.type === 'room-joined' || msg.type === 'peer-joined') {
              this.joinRetryCount = 0;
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
          if (this.ws !== ws) return;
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

  /**
   * Called on app wake / foreground / network change to detect half-open sockets
   * left behind by OS sleep and reconnect immediately.
   */
  probeOrReconnect(): void {
    if (this.isClosedManually || !this.activeRoomCode) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!this.ws || this.ws.readyState >= WebSocket.CLOSING) {
      this.reconnectAttempts = 0;
      this.connect(this.activeRoomCode, this.isCreateAction).catch(() => {});
      return;
    }
    if (this.ws.readyState !== WebSocket.OPEN) return;
    const probeSentAt = Date.now();
    this.send({ type: 'ping' });
    if (this.wakeProbeTimer) clearTimeout(this.wakeProbeTimer);
    this.wakeProbeTimer = setTimeout(() => {
      this.wakeProbeTimer = null;
      if (this.isClosedManually || !this.activeRoomCode) return;
      if (this.lastInboundAt < probeSentAt) {
        console.log('[WebSocketSignaling] Wake probe timed out (half-open socket); reconnecting...');
        this.reconnectAttempts = 0;
        const staleWs = this.ws;
        this.ws = null;
        try {
          staleWs?.close();
        } catch {}
        this.connect(this.activeRoomCode, this.isCreateAction).catch(() => {});
      }
    }, 2000);
  }

  close(): void {
    this.isClosedManually = true;
    this.resumeToken = '';
    if (this.wakeProbeTimer) {
      clearTimeout(this.wakeProbeTimer);
      this.wakeProbeTimer = null;
    }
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
  private preOpenRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private wsAttemptId = 0;
  private preOpenRetries = 0;
  private connectStartedAt = 0;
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
    this.preOpenRetries = 0;
    this.connectStartedAt = Date.now();
    if (this.preOpenRetryTimer) {
      clearTimeout(this.preOpenRetryTimer);
      this.preOpenRetryTimer = null;
    }

    return new Promise<void>((resolve, reject) => {
      let isResolved = false;

      const triggerFallback = (reason: string) => {
        if (this.hasConnected || this.isClosed || this.currentMode === 'serverless') return;
        this.wsAttemptId += 1;
        if (this.fallbackTimer) {
          clearTimeout(this.fallbackTimer);
          this.fallbackTimer = null;
        }
        if (this.preOpenRetryTimer) {
          clearTimeout(this.preOpenRetryTimer);
          this.preOpenRetryTimer = null;
        }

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

      const retryOrFallback = (attempt: number, reason: string) => {
        if (
          attempt !== this.wsAttemptId ||
          this.hasConnected ||
          this.isClosed ||
          this.currentMode === 'serverless'
        ) {
          return;
        }
        // In production timeout budgets (>= 2s), retry transient WS blips / waking servers
        // before abandoning the primary server and risking host/guest Nostr split-brain.
        const canRetry =
          this.fallbackTimeoutMs >= 2_000 &&
          this.preOpenRetries < WS_PRE_OPEN_RETRY_DELAYS_MS.length;
        if (canRetry) {
          const delayMs = WS_PRE_OPEN_RETRY_DELAYS_MS[this.preOpenRetries];
          const remainingMs = this.fallbackTimeoutMs - (Date.now() - this.connectStartedAt);
          if (remainingMs > delayMs + 500) {
            this.preOpenRetries += 1;
            this.wsAttemptId += 1;
            if (this.activeAdapter) {
              try {
                this.activeAdapter.close();
              } catch {}
              this.activeAdapter = null;
            }
            this.preOpenRetryTimer = setTimeout(() => {
              this.preOpenRetryTimer = null;
              if (!this.hasConnected && !this.isClosed && this.currentMode === 'websocket') {
                attemptWebSocket();
              }
            }, delayMs);
            return;
          }
        }
        triggerFallback(reason);
      };

      const attemptWebSocket = () => {
        if (this.hasConnected || this.isClosed || this.currentMode !== 'websocket') return;
        const attempt = ++this.wsAttemptId;
        const wsAdapter = new WebSocketSignalingAdapter(this.primaryUrl, {
          onOpen: () => {
            if (attempt !== this.wsAttemptId && !this.hasConnected) return;
            this.hasConnected = true;
            if (this.fallbackTimer) {
              clearTimeout(this.fallbackTimer);
              this.fallbackTimer = null;
            }
            if (this.preOpenRetryTimer) {
              clearTimeout(this.preOpenRetryTimer);
              this.preOpenRetryTimer = null;
            }
            if (!isResolved) {
              isResolved = true;
              resolve();
            }
            this.events.onOpen?.();
          },
          onMessage: (msg) => {
            if (attempt !== this.wsAttemptId && !this.hasConnected) return;
            this.hasConnected = true;
            if (this.fallbackTimer) {
              clearTimeout(this.fallbackTimer);
              this.fallbackTimer = null;
            }
            if (this.preOpenRetryTimer) {
              clearTimeout(this.preOpenRetryTimer);
              this.preOpenRetryTimer = null;
            }
            this.events.onMessage?.(msg);
          },
          onBinaryMessage: (data) => {
            if (attempt !== this.wsAttemptId && !this.hasConnected) return;
            this.events.onBinaryMessage?.(data);
          },
          onError: (err) => {
            if (!this.hasConnected) {
              retryOrFallback(attempt, `WebSocket connection failed (${err.message})`);
            } else {
              this.events.onError?.(err);
            }
          },
          onClose: () => {
            if (!this.hasConnected) {
              retryOrFallback(attempt, 'WebSocket connection closed before establishing session');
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
            retryOrFallback(attempt, `WebSocket connect error: ${err.message}`);
          });
      };

      // Set fallback timer
      this.fallbackTimer = setTimeout(() => {
        triggerFallback(`Primary WebSocket server unresponsive after ${this.fallbackTimeoutMs}ms`);
      }, this.fallbackTimeoutMs);

      attemptWebSocket();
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

  probeOrReconnect(): void {
    this.activeAdapter?.probeOrReconnect?.();
  }

  close(): void {
    this.isClosed = true;
    this.wsAttemptId += 1;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.preOpenRetryTimer) {
      clearTimeout(this.preOpenRetryTimer);
      this.preOpenRetryTimer = null;
    }
    if (this.activeAdapter) {
      try {
        this.activeAdapter.close();
      } catch {}
      this.activeAdapter = null;
    }
  }
}
