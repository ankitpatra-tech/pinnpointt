/**
 * Ephemeral WebSocket signaling relay for WebRTC peer connection establishment.
 *
 * This server only relays SDP offers/answers and ICE candidates between two
 * peers in a room. No file data, filenames, or payloads ever pass through it.
 *
 * Usage:  npx tsx server/signaling.ts
 * Port:   Defaults to 8787, override with PORT env var.
 */

import http from 'http';
import crypto from 'node:crypto';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { handleContactRequest } from './contact';
import { hashClientIp, isTrustedProxyEnabled } from './clientIp';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface EcJwkPublicKey {
  kty: string;
  crv: string;
  x: string;
  y: string;
  [key: string]: unknown;
}

interface PendingRelayKex {
  publicKey: EcJwkPublicKey;
  linkSecretBound?: boolean;
  binaryRelay?: boolean;
}

interface Room {
  peers: WebSocket[];
  /** Tracks which peers have already had a relay-kex public key delivered to the other peer. */
  relayKexSent: Set<WebSocket>;
  /** Holds a peer's single relay-kex JWK when the other peer is temporarily absent (e.g. reconnect grace). */
  pendingRelayKex: Map<WebSocket, PendingRelayKex>;
  /** Role-bound resume tokens so sleeping peers reclaim only their own role slot. */
  resumeRoles: Map<string, 'offerer' | 'answerer'>;
  /** Active WebSocket currently assigned to each role inside this room. */
  roleSockets: Map<'offerer' | 'answerer', WebSocket>;
  /** True once at least two peers have been paired (enables protected 60s empty-room grace). */
  wasPaired: boolean;
  /** Timer handle for the auto-expiry timeout. */
  expiryTimer: ReturnType<typeof setTimeout>;
  /** Total ciphertext characters relayed in this room session. */
  relayBytesTotal: number;
  /** Sliding 1-minute window start timestamp (ms) for relay bandwidth throttling. */
  relayWindowStart: number;
  /** Ciphertext characters relayed during the current 1-minute window. */
  relayWindowBytes: number;
}

interface DailyByteCounter {
  dayKey: string;
  bytes: number;
}

interface IncomingMessage {
  type: string;
  room?: string;
  resumeToken?: string;
  sdp?: string;
  candidate?: object;
  publicKey?: EcJwkPublicKey;
  linkSecretBound?: boolean;
  binaryRelay?: boolean;
  lane?: string;
  seq?: number;
  iv?: string;
  data?: string;
}

function parseNonNegativeIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

function isRelayFileLaneAllowed(): boolean {
  const raw = process.env['RELAY_ALLOW_FILE_LANE']?.trim().toLowerCase();
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') return false;
  return true;
}

function parseOriginList(raw: string | undefined): string[] {
  return (raw || '')
    .split(',')
    .map((s) => {
      const cleaned = s.trim().replace(/\/+$/, '');
      if (!cleaned) return '';
      if (cleaned === '*') return '*';
      try {
        return new URL(cleaned).origin;
      } catch {
        return cleaned.toLowerCase();
      }
    })
    .filter(Boolean);
}

function isSameHostOrigin(origin: string, hostHeader: string | undefined): boolean {
  const rawHost = hostHeader?.trim();
  if (!rawHost || /[\s\\/?#@]/.test(rawHost)) return false;
  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false;
    const hostUrl = new URL(`${originUrl.protocol}//${rawHost}`);
    return hostUrl.origin === originUrl.origin;
  } catch {
    return false;
  }
}

function isWsOriginAllowed(origin: string | undefined, hostHeader: string | undefined): boolean {
  const isProd = process.env['NODE_ENV'] === 'production';
  const explicitWsOrigins = parseOriginList(process.env['ALLOWED_WS_ORIGINS']);
  const fallbackOrigins = parseOriginList(process.env['ALLOWED_ORIGINS']);
  const allowlist = explicitWsOrigins.length > 0 ? explicitWsOrigins : fallbackOrigins;

  if (allowlist.length > 0) {
    if (!isProd && allowlist.includes('*')) return true;
    if (!origin) return false;
    let normalizedOrigin = origin.trim().replace(/\/+$/, '').toLowerCase();
    try {
      normalizedOrigin = new URL(origin.trim()).origin;
    } catch {
      return false;
    }
    return allowlist.filter((entry) => entry !== '*').includes(normalizedOrigin);
  }

  // Keep localhost/dev ergonomic when NODE_ENV !== 'production'.
  if (!isProd) {
    return true;
  }

  // Fail closed in production: only allow same-host origins when no allowlist is configured.
  if (!origin) return false;
  return isSameHostOrigin(origin, hostHeader);
}

const MAX_RELAY_PACKET_CHARS = 262_144; // 256 KB ceiling per encrypted relay frame
const BINARY_RELAY_MAGIC = 0xb1;
const BINARY_RELAY_HEADER_BYTES = 18; // 1B magic + 1B lane + 4B seq + 12B IV
const MAX_BINARY_RELAY_BYTES = 192 * 1024; // 192 KB raw ciphertext frame cap
const MAX_RELAY_BYTES_PER_MINUTE = parseNonNegativeIntEnv('RELAY_MINUTE_QUOTA_BYTES', 16 * 1024 * 1024);
const MAX_RELAY_BYTES_PER_ROOM = parseNonNegativeIntEnv('RELAY_ROOM_QUOTA_BYTES', 64 * 1024 * 1024);
const MAX_RELAY_IP_DAILY_BYTES = parseNonNegativeIntEnv('RELAY_IP_DAILY_BYTES', 32 * 1024 * 1024);
const MAX_RELAY_GLOBAL_DAILY_BYTES = parseNonNegativeIntEnv('RELAY_GLOBAL_DAILY_BYTES', 150 * 1024 * 1024);
const MAX_WS_PAYLOAD_BYTES = 384 * 1024; // 384 KB WebSocket frame cap to prevent OOM
const MAX_SDP_CHARS = 65_536;
const MAX_ACTIVE_ROOMS = 5000;
const MAX_RATE_MAP_ENTRIES = 10_000;
const RATE_WINDOW_MS = 60_000;
const MAX_ROOM_CREATES_PER_MINUTE = 30;
const MAX_ROOM_JOINS_PER_MINUTE = 40;
const MAX_TURN_ISSUES_PER_HOUR = 10;
const TURN_ISSUE_WINDOW_MS = 60 * 60_000;
const MAX_WS_CONNS_PER_IP = 25;
const SOCKET_MSG_WINDOW_MS = 10_000;
const MAX_CONTROL_MSGS_PER_WINDOW = 120;
const MAX_RELAY_MSGS_PER_WINDOW = 600;
const TURN_CREDENTIAL_TTL_SECONDS = 7200; // 2 hours
const ROOM_CODE_PATTERN = /^[A-Z0-9]{6,12}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64_IV_PATTERN = /^[A-Za-z0-9+/]{16}$/;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = parseInt(process.env['PORT'] ?? '8787', 10);
const ROOM_EXPIRY_MS = 600_000; // 10 minutes of waiting inactivity (prevents premature timeouts)
const EMPTY_ROOM_GRACE_MS = 60_000; // 60s grace window so backgrounded mobile devices can resume cleanly
const HEARTBEAT_INTERVAL_MS = 20_000; // 20 seconds ping-pong to keep Render reverse proxy alive
const SERVER_VERSION = 'v1.2.5';
const MAX_PEERS_PER_ROOM = 2;

interface CachedTurnResponse {
  iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>;
  hasTurn: boolean;
  expiresAt: number;
}
let turnCache: CachedTurnResponse | null = null;

async function resolveServerTurnServers(): Promise<CachedTurnResponse> {
  if (turnCache && Date.now() < turnCache.expiresAt) {
    return turnCache;
  }

  // 1. Cloudflare Realtime TURN (1 TB/mo free tier)
  const cfKeyId = process.env['CLOUDFLARE_TURN_KEY_ID']?.trim();
  const cfToken = process.env['CLOUDFLARE_TURN_API_TOKEN']?.trim();
  if (cfKeyId && cfToken) {
    try {
      const resp = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: TURN_CREDENTIAL_TTL_SECONDS }),
          signal: AbortSignal.timeout(2500),
        },
      );
      if (resp.ok) {
        const data = (await resp.json()) as { iceServers?: CachedTurnResponse['iceServers'] };
        const servers = Array.isArray(data.iceServers) ? data.iceServers : [];
        if (servers.length > 0) {
          turnCache = { iceServers: servers, hasTurn: true, expiresAt: Date.now() + 5 * 60_000 };
          return turnCache;
        }
      }
    } catch (err) {
      log(`Cloudflare TURN fetch failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Metered OpenRelay Free Tier (20 GB/mo free tier)
  const meteredApp = process.env['METERED_APP_NAME']?.trim();
  const meteredKey = process.env['METERED_API_KEY']?.trim();
  if (meteredApp && meteredKey) {
    try {
      const resp = await fetch(
        `https://${encodeURIComponent(meteredApp)}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`,
        { signal: AbortSignal.timeout(2500) },
      );
      if (resp.ok) {
        const data = (await resp.json()) as CachedTurnResponse['iceServers'];
        const servers = Array.isArray(data)
          ? data.filter((s) => {
              const u = Array.isArray(s.urls) ? s.urls.join(',') : String(s.urls || '');
              return u.includes('turn:') || u.includes('turns:');
            })
          : [];
        if (servers.length > 0) {
          turnCache = { iceServers: servers, hasTurn: true, expiresAt: Date.now() + 5 * 60_000 };
          return turnCache;
        }
      }
    } catch (err) {
      log(`Metered TURN fetch failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Self-hosted Coturn / custom TURN URL + HMAC secret or static credentials
  const turnUrl = process.env['TURN_URL']?.trim();
  const turnSecret = process.env['TURN_SECRET']?.trim();
  const turnUser = process.env['TURN_USERNAME']?.trim();
  const turnCred = process.env['TURN_CREDENTIAL']?.trim();
  if (turnUrl) {
    const urls = turnUrl.split(',').map((u) => u.trim()).filter(Boolean);
    if (turnSecret) {
      const unixExpiry = Math.floor(Date.now() / 1000) + TURN_CREDENTIAL_TTL_SECONDS;
      const username = `${unixExpiry}:pinnpointt`;
      const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
      turnCache = {
        iceServers: [{ urls, username, credential }],
        hasTurn: true,
        expiresAt: Date.now() + 5 * 60_000,
      };
      return turnCache;
    }
    if (turnUser && turnCred) {
      turnCache = {
        iceServers: [{ urls, username: turnUser, credential: turnCred }],
        hasTurn: true,
        expiresAt: Date.now() + 5 * 60_000,
      };
      return turnCache;
    }
  }

  return { iceServers: [], hasTurn: false, expiresAt: Date.now() + 60_000 };
}

async function handleTurnRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  const pathname = (req.url ?? '/').split('?')[0];
  if (req.method === 'GET' && pathname === '/api/turn') {
    const payload = await resolveServerTurnServers();
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    // Never expose raw TURN credentials over unauthenticated HTTP GET; only report availability.
    res.end(JSON.stringify({ hasTurn: payload.hasTurn }));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const rooms = new Map<string, Room>();

/** Maps each WebSocket to the room code it belongs to. */
const peerRooms = new Map<WebSocket, string>();
/** Maps each WebSocket to its client IP hash for abuse throttling. */
const peerIpHashes = new Map<WebSocket, string>();
/** Active WebSocket connection count per hashed IP. */
const activeConnsByIp = new Map<string, number>();
/** Sliding-window timestamps of room creations, joins, and TURN dispensations per hashed IP. */
const roomCreateRateMap = new Map<string, number[]>();
const roomJoinRateMap = new Map<string, number[]>();
const turnIssueRateMap = new Map<string, number[]>();
/** UTC-day WebSocket relay byte counters (per hashed IP and server-wide global). */
const relayDailyBytesByIp = new Map<string, DailyByteCounter>();

function getUtcDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

let relayGlobalDailyCounter: DailyByteCounter = {
  dayKey: getUtcDayKey(),
  bytes: 0,
};

function sweepDailyRelayCounters(now = Date.now()): string {
  const today = getUtcDayKey(now);
  if (relayGlobalDailyCounter.dayKey !== today) {
    relayGlobalDailyCounter = { dayKey: today, bytes: 0 };
  }
  for (const [key, entry] of relayDailyBytesByIp) {
    if (entry.dayKey !== today) {
      relayDailyBytesByIp.delete(key);
    }
  }
  return today;
}

function isRateLimited(
  map: Map<string, number[]>,
  ipHash: string,
  limit: number,
  windowMs = RATE_WINDOW_MS,
  now = Date.now(),
): boolean {
  const recent = (map.get(ipHash) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= limit) {
    map.set(ipHash, recent);
    return true;
  }
  if (!map.has(ipHash) && map.size >= MAX_RATE_MAP_ENTRIES) {
    sweepRateMap(map, windowMs, now);
    if (map.size >= MAX_RATE_MAP_ENTRIES) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
  }
  recent.push(now);
  map.set(ipHash, recent);
  return false;
}

function sweepRateMap(map: Map<string, number[]>, windowMs = RATE_WINDOW_MS, now = Date.now()): void {
  for (const [key, timestamps] of map) {
    const valid = timestamps.filter((ts) => now - ts < windowMs);
    if (valid.length === 0) {
      map.delete(key);
    } else {
      map.set(key, valid);
    }
  }
}

const rateSweepTimer = setInterval(() => {
  const now = Date.now();
  sweepRateMap(roomCreateRateMap, RATE_WINDOW_MS, now);
  sweepRateMap(roomJoinRateMap, RATE_WINDOW_MS, now);
  sweepRateMap(turnIssueRateMap, TURN_ISSUE_WINDOW_MS, now);
  sweepDailyRelayCounters(now);
}, 10 * 60_000);
rateSweepTimer.unref();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function timestamp(): string {
  return new Date().toISOString();
}

function log(message: string): void {
  console.log(`[${timestamp()}] ${message}`);
}

function formatRoomForLog(code: string): string {
  if (process.env['NODE_ENV'] === 'production') {
    return `#${crypto.createHash('sha256').update(code).digest('hex').slice(0, 8)}`;
  }
  return code;
}

function normalizeRoomCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, '').toUpperCase() : '';
}

function sendJSON(ws: WebSocket, data: object): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

/**
 * Returns the other peer in a room, if any.
 */
function getOtherPeer(room: Room, sender: WebSocket): WebSocket | undefined {
  return room.peers.find((p) => p !== sender);
}

/**
 * Resets the inactivity timer for a room.
 * Note: Abandonment timeout ONLY applies when a single peer is waiting.
 * Once 2 peers are paired, the timer is cleared and the session stays active indefinitely.
 */
function resetRoomExpiry(code: string): void {
  const room = rooms.get(code);
  if (!room) return;

  clearTimeout(room.expiryTimer);

  if (room.peers.length === 1) {
    room.expiryTimer = setTimeout(() => {
      log(`Room ${formatRoomForLog(code)} expired while waiting for a peer`);
      destroyRoom(code);
    }, ROOM_EXPIRY_MS);
  }
}

/**
 * Destroys a room: notifies remaining peers and cleans up state.
 */
function destroyRoom(code: string): void {
  const room = rooms.get(code);
  if (!room) return;

  clearTimeout(room.expiryTimer);

  for (const peer of room.peers) {
    peerRooms.delete(peer);
    sendJSON(peer, { type: 'peer-left' });
  }

  rooms.delete(code);
  log(`Room ${formatRoomForLog(code)} destroyed`);
}

/**
 * Removes a single peer from its room. Destroys the room if empty.
 */
function removePeer(ws: WebSocket): void {
  const code = peerRooms.get(ws);
  if (!code) return;

  peerRooms.delete(ws);
  const room = rooms.get(code);
  if (!room) return;

  room.peers = room.peers.filter((p) => p !== ws);
  for (const [role, sock] of room.roleSockets) {
    if (sock === ws) {
      room.roleSockets.delete(role);
    }
  }
  room.relayKexSent.clear();
  room.pendingRelayKex.delete(ws);

  // Notify remaining peer.
  for (const peer of room.peers) {
    sendJSON(peer, { type: 'peer-left' });
  }

  if (room.peers.length === 0) {
    // Allow a 60-second grace window so backgrounded mobile devices / WS reconnects
    // can re-claim the same room code before destroying it.
    clearTimeout(room.expiryTimer);
    room.expiryTimer = setTimeout(() => {
      const current = rooms.get(code);
      if (current && current.peers.length === 0) {
        destroyRoom(code);
      }
    }, EMPTY_ROOM_GRACE_MS);
  } else {
    resetRoomExpiry(code);
  }
}

// ---------------------------------------------------------------------------
// Message handling
// ---------------------------------------------------------------------------

async function handleMessage(ws: WebSocket, raw: string, preParsed?: IncomingMessage): Promise<void> {
  let msg: IncomingMessage;
  if (preParsed) {
    msg = preParsed;
  } else {
    try {
      msg = JSON.parse(raw) as IncomingMessage;
    } catch {
      sendJSON(ws, { type: 'error', message: 'Invalid JSON' });
      return;
    }
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') {
    sendJSON(ws, { type: 'error', message: 'Invalid message payload' });
    return;
  }

  switch (msg.type) {
    // --- Room lifecycle ---------------------------------------------------

    case 'create': {
      const code = normalizeRoomCode(msg.room);
      if (!code || !ROOM_CODE_PATTERN.test(code)) {
        sendJSON(ws, { type: 'error', message: 'Invalid room code' });
        return;
      }

      const ipHash = peerIpHashes.get(ws) || 'unknown';
      if (isRateLimited(roomCreateRateMap, ipHash, MAX_ROOM_CREATES_PER_MINUTE)) {
        sendJSON(ws, { type: 'error', message: 'Too many room requests. Please wait a moment and try again.' });
        return;
      }

      const providedToken =
        typeof msg.resumeToken === 'string' && /^[a-f0-9]{32}$/.test(msg.resumeToken)
          ? msg.resumeToken
          : '';

      if (rooms.has(code)) {
        const existing = rooms.get(code)!;
        existing.peers = existing.peers.filter((p) => p.readyState === WebSocket.OPEN);
        const tokenRole = providedToken ? existing.resumeRoles.get(providedToken) : undefined;
        if (tokenRole === 'offerer') {
          // Authenticated offerer reclaiming its own role slot (replacing any stale duplicate socket).
          const currentRoom = peerRooms.get(ws);
          if (currentRoom && currentRoom !== code) {
            removePeer(ws);
          }
          const prevSocket = existing.roleSockets.get('offerer');
          if (prevSocket && prevSocket !== ws) {
            existing.peers = existing.peers.filter((p) => p !== prevSocket);
            peerRooms.delete(prevSocket);
            existing.pendingRelayKex.delete(prevSocket);
            existing.relayKexSent.clear();
            try {
              prevSocket.close(1000, 'Replaced by resumed session');
            } catch {}
          }
          existing.roleSockets.set('offerer', ws);
          if (!existing.peers.includes(ws)) {
            existing.peers.push(ws);
          }
          peerRooms.set(ws, code);
          resetRoomExpiry(code);
          const hasTurn = Boolean(turnCache && Date.now() < turnCache.expiresAt && turnCache.hasTurn);
          sendJSON(ws, { type: 'room-created', room: code, hasTurn, resumeToken: providedToken });
          for (const peer of existing.peers) {
            if (peer !== ws) {
              sendJSON(peer, { type: 'peer-joined', room: code, hasTurn });
            }
          }
          // Replay any pending relay-kex queued while this peer was sleeping.
          for (const [sender, pending] of Array.from(existing.pendingRelayKex.entries())) {
            if (sender !== ws && sender.readyState === WebSocket.OPEN) {
              existing.pendingRelayKex.delete(sender);
              existing.relayKexSent.add(sender);
              sendJSON(ws, {
                type: 'relay-kex',
                publicKey: pending.publicKey,
                ...(typeof pending.linkSecretBound === 'boolean'
                  ? { linkSecretBound: pending.linkSecretBound }
                  : {}),
                ...(pending.binaryRelay === true ? { binaryRelay: true } : {}),
              });
            }
          }
          break;
        }
        // Block unauthenticated overwrites of empty previously-paired rooms during their 60s grace window.
        if (existing.wasPaired && existing.peers.length === 0) {
          sendJSON(ws, { type: 'error', message: 'Room already exists' });
          return;
        }
        if (existing.peers.length === 0 || (existing.peers.length === 1 && existing.peers[0] === ws)) {
          // Re-claiming an empty unpaired or sole-self room (e.g. before second peer ever joined).
          // Never destroy a room while another active peer is inside it.
          clearTimeout(existing.expiryTimer);
          rooms.delete(code);
        } else {
          sendJSON(ws, { type: 'error', message: 'Room already exists' });
          return;
        }
      }

      if (rooms.size >= MAX_ACTIVE_ROOMS) {
        sendJSON(ws, { type: 'error', message: 'Server room capacity reached. Please try again shortly.' });
        return;
      }

      const currentRoom = peerRooms.get(ws);
      if (currentRoom && currentRoom !== code) {
        removePeer(ws);
      }

      const expiryTimer = setTimeout(() => {
        log(`Room ${formatRoomForLog(code)} expired due to inactivity`);
        destroyRoom(code);
      }, ROOM_EXPIRY_MS);

      const newResumeToken = crypto.randomBytes(16).toString('hex');
      const resumeRoles = new Map<string, 'offerer' | 'answerer'>([[newResumeToken, 'offerer']]);
      const roleSockets = new Map<'offerer' | 'answerer', WebSocket>([['offerer', ws]]);
      rooms.set(code, {
        peers: [ws],
        relayKexSent: new Set<WebSocket>(),
        pendingRelayKex: new Map<WebSocket, PendingRelayKex>(),
        resumeRoles,
        roleSockets,
        wasPaired: false,
        expiryTimer,
        relayBytesTotal: 0,
        relayWindowStart: Date.now(),
        relayWindowBytes: 0,
      });
      peerRooms.set(ws, code);

      log(`Room ${formatRoomForLog(code)} created`);
      // Use cached TURN availability on create without blocking or exposing credentials.
      const hasTurn = Boolean(turnCache && Date.now() < turnCache.expiresAt && turnCache.hasTurn);
      sendJSON(ws, { type: 'room-created', room: code, hasTurn, resumeToken: newResumeToken });
      break;
    }

    case 'join': {
      const code = normalizeRoomCode(msg.room);
      if (!code || !ROOM_CODE_PATTERN.test(code)) {
        sendJSON(ws, { type: 'error', message: 'Invalid room code' });
        return;
      }
      const ipHash = peerIpHashes.get(ws) || 'unknown';
      if (isRateLimited(roomJoinRateMap, ipHash, MAX_ROOM_JOINS_PER_MINUTE)) {
        sendJSON(ws, { type: 'error', message: 'Too many join attempts. Please wait a moment and try again.' });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        sendJSON(ws, {
          type: 'room-not-found',
          room: code,
          message: 'Room not found or peer disconnected',
        });
        return;
      }

      // Filter out stale/closed sockets before checking occupancy
      room.peers = room.peers.filter((p) => p.readyState === WebSocket.OPEN);
      if (room.peers.length === 0) {
        sendJSON(ws, {
          type: 'room-not-found',
          room: code,
          message: 'Room not found or peer disconnected',
        });
        return;
      }

      const providedJoinToken =
        typeof msg.resumeToken === 'string' && /^[a-f0-9]{32}$/.test(msg.resumeToken)
          ? msg.resumeToken
          : '';
      const isAnswererResume =
        Boolean(providedJoinToken) && room.resumeRoles.get(providedJoinToken) === 'answerer';

      if (isAnswererResume) {
        const prevAnswerer = room.roleSockets.get('answerer');
        if (prevAnswerer && prevAnswerer !== ws) {
          room.peers = room.peers.filter((p) => p !== prevAnswerer);
          peerRooms.delete(prevAnswerer);
          room.pendingRelayKex.delete(prevAnswerer);
          room.relayKexSent.clear();
          try {
            prevAnswerer.close(1000, 'Replaced by resumed session');
          } catch {}
        }
      }

      if (room.peers.length >= MAX_PEERS_PER_ROOM && !room.peers.includes(ws)) {
        sendJSON(ws, { type: 'error', message: 'Room is full' });
        return;
      }

      const currentRoom = peerRooms.get(ws);
      if (currentRoom && currentRoom !== code) {
        removePeer(ws);
      }

      let joinResumeToken: string;
      if (isAnswererResume) {
        joinResumeToken = providedJoinToken;
      } else {
        // Keep strictly one active token per role (replace any prior answerer token cleanly).
        for (const [tok, role] of room.resumeRoles) {
          if (role === 'answerer') room.resumeRoles.delete(tok);
        }
        joinResumeToken = crypto.randomBytes(16).toString('hex');
        room.resumeRoles.set(joinResumeToken, 'answerer');
      }
      room.roleSockets.set('answerer', ws);

      if (!room.peers.includes(ws)) {
        room.peers.push(ws);
      }
      if (room.peers.length >= 2) {
        room.wasPaired = true;
      }
      peerRooms.set(ws, code);
      resetRoomExpiry(code);

      log(`Peer joined room ${formatRoomForLog(code)} (total peers: ${room.peers.length})`);

      // Explicit join ACK (with any configured TURN relays, bounded wait so slow TURN APIs never stall pairing).
      let turnTimer: ReturnType<typeof setTimeout> | null = null;
      const turn = await Promise.race([
        resolveServerTurnServers(),
        new Promise<CachedTurnResponse>((resolve) => {
          turnTimer = setTimeout(() => {
            turnTimer = null;
            resolve(
              turnCache && Date.now() < turnCache.expiresAt
                ? turnCache
                : { iceServers: [], hasTurn: false, expiresAt: 0 },
            );
          }, 750);
        }),
      ]);
      if (turnTimer) clearTimeout(turnTimer);
      if (rooms.get(code) !== room || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const canIssueTurn =
        turn.hasTurn && !isRateLimited(turnIssueRateMap, ipHash, MAX_TURN_ISSUES_PER_HOUR, TURN_ISSUE_WINDOW_MS);
      const issuedServers = canIssueTurn ? turn.iceServers : [];
      sendJSON(ws, {
        type: 'room-joined',
        room: code,
        iceServers: issuedServers,
        hasTurn: turn.hasTurn,
        resumeToken: joinResumeToken,
      });
      for (const peer of room.peers) {
        if (room.peers.length >= 2 || peer !== ws) {
          sendJSON(peer, {
            type: 'peer-joined',
            room: code,
            iceServers: peer !== ws ? issuedServers : undefined,
            hasTurn: turn.hasTurn,
          });
        }
      }

      // Replay any pending relay-kex sent by the other peer while this peer was absent/reconnecting.
      for (const [sender, pending] of Array.from(room.pendingRelayKex.entries())) {
        if (sender !== ws && sender.readyState === WebSocket.OPEN) {
          room.pendingRelayKex.delete(sender);
          room.relayKexSent.add(sender);
          sendJSON(ws, {
            type: 'relay-kex',
            publicKey: pending.publicKey,
            ...(typeof pending.linkSecretBound === 'boolean'
              ? { linkSecretBound: pending.linkSecretBound }
              : {}),
            ...(pending.binaryRelay === true ? { binaryRelay: true } : {}),
          });
        }
      }
      break;
    }

    // --- Signaling relay --------------------------------------------------

    case 'offer': {
      if (typeof msg.sdp !== 'string' || msg.sdp.length === 0 || msg.sdp.length > MAX_SDP_CHARS) {
        sendJSON(ws, { type: 'error', message: 'Invalid SDP offer' });
        return;
      }
      const code = peerRooms.get(ws);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Not in a room' });
        return;
      }
      const room = rooms.get(code);
      if (!room) return;
      resetRoomExpiry(code);

      const other = getOtherPeer(room, ws);
      if (other) {
        sendJSON(other, { type: 'offer', sdp: msg.sdp });
      }
      break;
    }

    case 'answer': {
      if (typeof msg.sdp !== 'string' || msg.sdp.length === 0 || msg.sdp.length > MAX_SDP_CHARS) {
        sendJSON(ws, { type: 'error', message: 'Invalid SDP answer' });
        return;
      }
      const code = peerRooms.get(ws);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Not in a room' });
        return;
      }
      const room = rooms.get(code);
      if (!room) return;
      resetRoomExpiry(code);

      const other = getOtherPeer(room, ws);
      if (other) {
        sendJSON(other, { type: 'answer', sdp: msg.sdp });
      }
      break;
    }

    case 'ice-candidate': {
      if (!msg.candidate || typeof msg.candidate !== 'object' || Array.isArray(msg.candidate)) {
        sendJSON(ws, { type: 'error', message: 'Invalid ICE candidate' });
        return;
      }
      const code = peerRooms.get(ws);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Not in a room' });
        return;
      }
      const room = rooms.get(code);
      if (!room) return;
      resetRoomExpiry(code);

      const other = getOtherPeer(room, ws);
      if (other) {
        sendJSON(other, { type: 'ice-candidate', candidate: msg.candidate });
      }
      break;
    }

    case 'ice-restart-request': {
      const code = peerRooms.get(ws);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Not in a room' });
        return;
      }
      const room = rooms.get(code);
      if (!room) return;
      resetRoomExpiry(code);

      const other = getOtherPeer(room, ws);
      if (other) {
        sendJSON(other, { type: 'ice-restart-request' });
      }
      break;
    }

    case 'relay-kex': {
      const pk = msg.publicKey;
      if (
        !pk ||
        typeof pk !== 'object' ||
        pk.kty !== 'EC' ||
        pk.crv !== 'P-256' ||
        typeof pk.x !== 'string' ||
        typeof pk.y !== 'string' ||
        pk.x.length === 0 ||
        pk.x.length > 128 ||
        pk.y.length === 0 ||
        pk.y.length > 128 ||
        !BASE64URL_PATTERN.test(pk.x) ||
        !BASE64URL_PATTERN.test(pk.y)
      ) {
        sendJSON(ws, { type: 'error', message: 'Invalid relay key exchange payload' });
        return;
      }
      const code = peerRooms.get(ws);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Not in a room' });
        return;
      }
      const room = rooms.get(code);
      if (!room) return;
      if (room.relayKexSent.has(ws)) {
        sendJSON(ws, { type: 'error', message: 'Relay key exchange already sent for this peer' });
        return;
      }
      resetRoomExpiry(code);

      const sanitizedPk: EcJwkPublicKey = { kty: 'EC', crv: 'P-256', x: pk.x, y: pk.y };
      const pendingPayload: PendingRelayKex = {
        publicKey: sanitizedPk,
        ...(typeof msg.linkSecretBound === 'boolean' ? { linkSecretBound: msg.linkSecretBound } : {}),
        ...(msg.binaryRelay === true ? { binaryRelay: true } : {}),
      };

      const other = getOtherPeer(room, ws);
      if (other && other.readyState === WebSocket.OPEN) {
        // Only lock out further relay-kex submissions once delivered to the active peer.
        room.relayKexSent.add(ws);
        room.pendingRelayKex.delete(ws);
        sendJSON(other, {
          type: 'relay-kex',
          publicKey: pendingPayload.publicKey,
          ...(typeof pendingPayload.linkSecretBound === 'boolean'
            ? { linkSecretBound: pendingPayload.linkSecretBound }
            : {}),
          ...(pendingPayload.binaryRelay === true ? { binaryRelay: true } : {}),
        });
      } else {
        // Peer is temporarily absent (e.g. 15s reconnect grace window); stash for replay on rejoin.
        room.pendingRelayKex.set(ws, pendingPayload);
      }
      break;
    }

    case 'relay-packet': {
      if (
        raw.length > MAX_RELAY_PACKET_CHARS ||
        typeof msg.iv !== 'string' ||
        typeof msg.data !== 'string' ||
        typeof msg.seq !== 'number' ||
        !Number.isSafeInteger(msg.seq) ||
        msg.seq < 0 ||
        !BASE64_IV_PATTERN.test(msg.iv) ||
        msg.data.length === 0 ||
        msg.data.length > 260_000 ||
        msg.data.length % 4 !== 0 ||
        !BASE64_PATTERN.test(msg.data)
      ) {
        sendJSON(ws, { type: 'error', message: 'Relay frame invalid or exceeds maximum frame size' });
        return;
      }
      const lane = msg.lane === 'file' ? 'file' : 'control';
      if (lane === 'file' && !isRelayFileLaneAllowed()) {
        sendJSON(ws, {
          type: 'error',
          message: 'File transfers are disabled on the public WebSocket relay. Please use direct WebRTC or a TURN server.',
        });
        return;
      }

      const code = peerRooms.get(ws);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Not in a room' });
        return;
      }
      const room = rooms.get(code);
      if (!room) return;
      resetRoomExpiry(code);

      const now = Date.now();
      const today = getUtcDayKey(now);
      if (relayGlobalDailyCounter.dayKey !== today) {
        relayGlobalDailyCounter = { dayKey: today, bytes: 0 };
      }

      const ipHash = peerIpHashes.get(ws) || 'unknown';
      const existingIpDaily = relayDailyBytesByIp.get(ipHash);
      const ipDaily: DailyByteCounter =
        existingIpDaily && existingIpDaily.dayKey === today
          ? existingIpDaily
          : { dayKey: today, bytes: 0 };

      if (now - room.relayWindowStart >= RATE_WINDOW_MS) {
        room.relayWindowStart = now;
        room.relayWindowBytes = 0;
      }
      const packetChars = msg.data.length;
      const packetWireBytes = Buffer.byteLength(raw, 'utf8');
      if (
        room.relayWindowBytes + packetChars > MAX_RELAY_BYTES_PER_MINUTE ||
        room.relayBytesTotal + packetChars > MAX_RELAY_BYTES_PER_ROOM
      ) {
        sendJSON(ws, { type: 'error', message: 'Public relay bandwidth limit reached for this room.' });
        return;
      }
      if (ipDaily.bytes + packetWireBytes > MAX_RELAY_IP_DAILY_BYTES) {
        sendJSON(ws, {
          type: 'error',
          message: 'Daily WebSocket relay limit reached for your IP address. Please try again tomorrow or use direct WebRTC.',
        });
        return;
      }
      if (relayGlobalDailyCounter.bytes + packetWireBytes > MAX_RELAY_GLOBAL_DAILY_BYTES) {
        sendJSON(ws, {
          type: 'error',
          message: 'Global daily WebSocket relay limit reached. Please try again tomorrow or use direct WebRTC.',
        });
        return;
      }

      const other = getOtherPeer(room, ws);
      if (!other || other.readyState !== WebSocket.OPEN) {
        return;
      }

      if (!relayDailyBytesByIp.has(ipHash) && relayDailyBytesByIp.size >= MAX_RATE_MAP_ENTRIES) {
        sweepDailyRelayCounters(now);
        if (relayDailyBytesByIp.size >= MAX_RATE_MAP_ENTRIES) {
          const oldestKey = relayDailyBytesByIp.keys().next().value;
          if (oldestKey !== undefined) relayDailyBytesByIp.delete(oldestKey);
        }
      }
      room.relayWindowBytes += packetChars;
      room.relayBytesTotal += packetChars;
      ipDaily.bytes += packetWireBytes;
      relayDailyBytesByIp.set(ipHash, ipDaily);
      relayGlobalDailyCounter.bytes += packetWireBytes;

      sendJSON(other, {
        type: 'relay-packet',
        lane,
        seq: msg.seq,
        iv: msg.iv,
        data: msg.data,
      });
      break;
    }

    case 'ping': {
      sendJSON(ws, { type: 'pong' });
      break;
    }

    default:
      sendJSON(ws, { type: 'error', message: `Unknown message type: ${msg.type}` });
  }
}

// ---------------------------------------------------------------------------
// Server (Static Files + HTTP Health Check + WebSocket Relay)
// ---------------------------------------------------------------------------

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const distDir = path.resolve(process.cwd(), 'dist');

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' ws: wss: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function applySecurityHeaders(req: http.IncomingMessage, res: http.ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', CSP_POLICY);
  if (
    process.env['ENABLE_HSTS'] === 'true' ||
    (isTrustedProxyEnabled() && req.headers['x-forwarded-proto'] === 'https')
  ) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

function streamFileSafely(filePath: string, res: http.ServerResponse, headOnly: boolean): void {
  if (headOnly) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', (err) => {
    console.error('[Server] Static file read error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  });
  stream.pipe(res);
}

async function isExistingFile(targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(targetPath);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function isExistingDir(targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(targetPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function serveStaticFile(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || !(await isExistingDir(distDir))) {
    return false;
  }
  const headOnly = req.method === 'HEAD';

  let parsedUrl: URL;
  let pathname: string;
  try {
    parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return true;
  }

  // If someone opens deep-link /?room=123456, redirect to /app?room=123456
  if (pathname === '/' && parsedUrl.searchParams.has('room')) {
    res.writeHead(302, { Location: `/app${parsedUrl.search}` });
    res.end();
    return true;
  }

  // Home Page -> Showcase Website (about.html)
  if (pathname === '/' || pathname === '/about' || pathname === '/about.html') {
    pathname = '/about.html';
  }
  // Web App -> File Transfer App (index.html)
  else if (pathname === '/app' || pathname === '/webapp' || pathname === '/index.html') {
    pathname = '/index.html';
  }

  const relativePath = pathname.replace(/^\/+/, '');
  const filePath = path.resolve(distDir, relativePath);

  // Security: prevent directory traversal including sibling prefix bypasses
  if (filePath !== distDir && !filePath.startsWith(distDir + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }

  if (await isExistingFile(filePath)) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const noCache = ext === '.html' || pathname === '/sw.js' || pathname === '/manifest.json' || pathname === '/theme-init.js';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': noCache ? 'no-cache, no-store, must-revalidate' : 'public, max-age=31536000, immutable',
    });
    streamFileSafely(filePath, res, headOnly);
    return true;
  }

  // SPA fallback only for known app/site routes (avoid returning 200 HTML for unknown paths)
  if (!path.extname(pathname)) {
    const isAppRoute =
      pathname === '/app' ||
      pathname.startsWith('/app/') ||
      pathname === '/webapp' ||
      pathname.startsWith('/webapp/');
    if (isAppRoute) {
      const fallbackFile = path.join(distDir, 'index.html');
      if (await isExistingFile(fallbackFile)) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        });
        streamFileSafely(fallbackFile, res, headOnly);
        return true;
      }
    }
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  applySecurityHeaders(req, res);

  const reqPathname = (req.url ?? '/').split('?')[0];
  if (reqPathname.startsWith('/api/')) {
    const rawAllowedOrigins = (process.env['ALLOWED_ORIGINS'] || '').trim();
    const isProd = process.env['NODE_ENV'] === 'production';
    const allowedOrigins = (rawAllowedOrigins || (isProd ? '' : '*'))
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const reqOrigin = req.headers.origin;
    const corsOrigin = allowedOrigins.includes('*')
      ? '*'
      : reqOrigin && allowedOrigins.includes(reqOrigin)
        ? reqOrigin
        : '';
    if (corsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    }
    if (!allowedOrigins.includes('*')) {
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    if (await handleTurnRequest(req, res)) {
      return;
    }
    if (await handleContactRequest(req, res)) {
      return;
    }

    if (reqPathname === '/health' || reqPathname === '/healthz') {
      // Allow cross-origin silent wake pings (e.g. Vercel frontend waking Render signaling)
      // without triggering CORP NotSameOrigin console errors.
      const body = JSON.stringify({
        status: 'healthy',
        service: 'pinnpointt',
        version: SERVER_VERSION,
        appVersion: '1.2.5',
        activeRooms: rooms.size,
        uptimeSeconds: Math.floor(process.uptime()),
      });
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body),
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(body);
      }
      return;
    }

    if (await serveStaticFile(req, res)) {
      return;
    }
  } catch (err) {
    console.error('[Server] Unexpected request error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
    return;
  }

  // Fallback if dist/ has not been built
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'healthy',
        service: 'pinnpointt-signaling',
        version: '1.2.5',
        activeRooms: rooms.size,
        uptimeSeconds: Math.floor(process.uptime()),
      })
    );
    return;
  }

  res.writeHead(404);
  res.end();
});

interface AliveWebSocket extends WebSocket {
  isAlive?: boolean;
}

const wss = new WebSocketServer({
  server,
  maxPayload: MAX_WS_PAYLOAD_BYTES,
  verifyClient: ({ origin, req }, done) => {
    if (!isWsOriginAllowed(origin, req.headers.host)) {
      done(false, 403, 'Forbidden');
      return;
    }
    const ipHash = hashClientIp(req);
    const currentConns = activeConnsByIp.get(ipHash) || 0;
    if (currentConns >= MAX_WS_CONNS_PER_IP) {
      done(false, 429, 'Too Many Requests');
      return;
    }
    done(true);
  },
});

wss.on('connection', (ws: AliveWebSocket, req: http.IncomingMessage) => {
  const ipHash = hashClientIp(req);

  const currentConns = activeConnsByIp.get(ipHash) || 0;
  if (currentConns >= MAX_WS_CONNS_PER_IP) {
    ws.close(1008, 'Too many concurrent connections');
    return;
  }
  activeConnsByIp.set(ipHash, currentConns + 1);

  ws.isAlive = true;
  peerIpHashes.set(ws, ipHash);
  void resolveServerTurnServers();

  let msgWindowStart = Date.now();
  let controlMsgsInWindow = 0;
  let relayMsgsInWindow = 0;
  let msgChain: Promise<void> = Promise.resolve();

  ws.on('pong', () => {
    ws.isAlive = true;
  });

function handleBinaryRelayFrame(ws: WebSocket, buf: Buffer): void {
  if (
    buf.byteLength <= BINARY_RELAY_HEADER_BYTES ||
    buf.byteLength > MAX_BINARY_RELAY_BYTES ||
    buf[0] !== BINARY_RELAY_MAGIC
  ) {
    sendJSON(ws, { type: 'error', message: 'Relay frame invalid or exceeds maximum frame size' });
    return;
  }
  const laneByte = buf[1];
  if (laneByte !== 0x00 && laneByte !== 0x01) {
    sendJSON(ws, { type: 'error', message: 'Relay frame invalid lane identifier' });
    return;
  }
  if (laneByte === 0x01 && !isRelayFileLaneAllowed()) {
    sendJSON(ws, {
      type: 'error',
      message: 'File transfers are disabled on the public WebSocket relay. Please use direct WebRTC or a TURN server.',
    });
    return;
  }

  const code = peerRooms.get(ws);
  if (!code) {
    sendJSON(ws, { type: 'error', message: 'Not in a room' });
    return;
  }
  const room = rooms.get(code);
  if (!room) return;
  resetRoomExpiry(code);

  const now = Date.now();
  const today = getUtcDayKey(now);
  if (relayGlobalDailyCounter.dayKey !== today) {
    relayGlobalDailyCounter = { dayKey: today, bytes: 0 };
  }
  const ipHash = peerIpHashes.get(ws) || 'unknown';
  const existingIpDaily = relayDailyBytesByIp.get(ipHash);
  const ipDaily: DailyByteCounter =
    existingIpDaily && existingIpDaily.dayKey === today
      ? existingIpDaily
      : { dayKey: today, bytes: 0 };

  if (now - room.relayWindowStart >= RATE_WINDOW_MS) {
    room.relayWindowStart = now;
    room.relayWindowBytes = 0;
  }
  const packetWireBytes = buf.byteLength;
  if (
    room.relayWindowBytes + packetWireBytes > MAX_RELAY_BYTES_PER_MINUTE ||
    room.relayBytesTotal + packetWireBytes > MAX_RELAY_BYTES_PER_ROOM
  ) {
    sendJSON(ws, { type: 'error', message: 'Public relay bandwidth limit reached for this room.' });
    return;
  }
  if (ipDaily.bytes + packetWireBytes > MAX_RELAY_IP_DAILY_BYTES) {
    sendJSON(ws, {
      type: 'error',
      message: 'Daily WebSocket relay limit reached for your IP address. Please try again tomorrow or use direct WebRTC.',
    });
    return;
  }
  if (relayGlobalDailyCounter.bytes + packetWireBytes > MAX_RELAY_GLOBAL_DAILY_BYTES) {
    sendJSON(ws, {
      type: 'error',
      message: 'Global daily WebSocket relay limit reached. Please try again tomorrow or use direct WebRTC.',
    });
    return;
  }

  const other = getOtherPeer(room, ws);
  if (!other || other.readyState !== WebSocket.OPEN) {
    return;
  }

  if (!relayDailyBytesByIp.has(ipHash) && relayDailyBytesByIp.size >= MAX_RATE_MAP_ENTRIES) {
    sweepDailyRelayCounters(now);
    if (relayDailyBytesByIp.size >= MAX_RATE_MAP_ENTRIES) {
      const oldestKey = relayDailyBytesByIp.keys().next().value;
      if (oldestKey !== undefined) relayDailyBytesByIp.delete(oldestKey);
    }
  }
  room.relayWindowBytes += packetWireBytes;
  room.relayBytesTotal += packetWireBytes;
  ipDaily.bytes += packetWireBytes;
  relayDailyBytesByIp.set(ipHash, ipDaily);
  relayGlobalDailyCounter.bytes += packetWireBytes;

  other.send(buf, { binary: true });
}

  ws.on('message', (data: Buffer, isBinary: boolean) => {
    ws.isAlive = true;
    const now = Date.now();
    if (now - msgWindowStart >= SOCKET_MSG_WINDOW_MS) {
      msgWindowStart = now;
      controlMsgsInWindow = 0;
      relayMsgsInWindow = 0;
    }
    if (isBinary) {
      relayMsgsInWindow += 1;
      if (relayMsgsInWindow > MAX_RELAY_MSGS_PER_WINDOW) {
        sendJSON(ws, { type: 'error', message: 'Relay packet rate limit exceeded' });
        return;
      }
      const frame = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      handleBinaryRelayFrame(ws, frame);
      return;
    }
    const raw = data.toString('utf-8');
    let parsedMsg: IncomingMessage;
    try {
      parsedMsg = JSON.parse(raw) as IncomingMessage;
    } catch {
      controlMsgsInWindow += 1;
      if (controlMsgsInWindow > MAX_CONTROL_MSGS_PER_WINDOW) {
        ws.close(1008, 'Message rate limit exceeded');
        return;
      }
      sendJSON(ws, { type: 'error', message: 'Invalid JSON' });
      return;
    }
    if (parsedMsg && typeof parsedMsg === 'object' && parsedMsg.type === 'relay-packet') {
      relayMsgsInWindow += 1;
      if (relayMsgsInWindow > MAX_RELAY_MSGS_PER_WINDOW) {
        sendJSON(ws, { type: 'error', message: 'Relay packet rate limit exceeded' });
        return;
      }
    } else {
      controlMsgsInWindow += 1;
      if (controlMsgsInWindow > MAX_CONTROL_MSGS_PER_WINDOW) {
        ws.close(1008, 'Message rate limit exceeded');
        return;
      }
    }
    msgChain = msgChain
      .then(() => handleMessage(ws, raw, parsedMsg))
      .catch((err) => {
        log(`WebSocket message error: ${err instanceof Error ? err.message : String(err)}`);
        sendJSON(ws, { type: 'error', message: 'Internal signaling error' });
      });
  });

  let cleanedUpConn = false;
  const releaseConn = () => {
    if (cleanedUpConn) return;
    cleanedUpConn = true;
    peerIpHashes.delete(ws);
    const count = activeConnsByIp.get(ipHash) || 0;
    if (count <= 1) {
      activeConnsByIp.delete(ipHash);
    } else {
      activeConnsByIp.set(ipHash, count - 1);
    }
    removePeer(ws);
  };

  ws.on('close', releaseConn);
  ws.on('error', releaseConn);
});

// Periodic ping-pong heartbeat to keep connections active through cloud proxies (Render, Cloudflare, AWS)
const heartbeatTimer = setInterval(() => {
  wss.clients.forEach((client) => {
    const ws = client as AliveWebSocket;
    if (ws.isAlive === false) {
      log('Terminating unresponsive socket');
      return ws.terminate();
    }
    ws.isAlive = false;
    try {
      ws.ping();
      if (ws.readyState === WebSocket.OPEN) {
        sendJSON(ws, { type: 'pong' });
      }
    } catch {
      // Ignored if socket closed during iteration
    }
  });
}, HEARTBEAT_INTERVAL_MS);

wss.on('close', () => {
  clearInterval(heartbeatTimer);
});

server.listen(PORT, '0.0.0.0', () => {
  log(`Signaling server listening on ws://localhost:${PORT} (HTTP health checks enabled on port ${PORT})`);
  if (process.env['NODE_ENV'] === 'production' && !(process.env['ALLOWED_ORIGINS'] || '').trim()) {
    log('[Security] Notice: ALLOWED_ORIGINS is not set in production; cross-origin API CORS is disabled (same-origin only).');
  }
  if (process.env['NODE_ENV'] === 'production' && !(process.env['ALLOWED_WS_ORIGINS'] || '').trim()) {
    if ((process.env['ALLOWED_ORIGINS'] || '').trim()) {
      log('[Security] Notice: ALLOWED_WS_ORIGINS is not set in production; falling back to ALLOWED_ORIGINS for WebSocket origin checks.');
    } else {
      log('[Security] Notice: ALLOWED_WS_ORIGINS and ALLOWED_ORIGINS are not set in production; WebSocket upgrades are restricted to same-host origins only.');
    }
  }

  // -------------------------------------------------------------------------
  // Render Free-Tier Auto Keep-Alive (Opt-in via ENABLE_SELF_KEEPALIVE=true)
  // -------------------------------------------------------------------------
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  const selfKeepAliveEnabled = process.env['ENABLE_SELF_KEEPALIVE']?.trim().toLowerCase() === 'true';
  const externalUrl = process.env['RENDER_EXTERNAL_URL'] || process.env['KEEP_ALIVE_URL'];
  if (selfKeepAliveEnabled && externalUrl) {
    const pingIntervalMs = 12 * 60 * 1000; // 12 minutes (safely inside Render's 15-min idle window)
    const cleanUrl = externalUrl.replace(/\/+$/, '');
    log(`[Keep-Alive] Armed automatic keep-alive for ${cleanUrl}/health every 12 minutes`);

    keepAliveTimer = setInterval(async () => {
      try {
        const res = await fetch(`${cleanUrl}/health`);
        log(`[Keep-Alive] Heartbeat ping dispatched to ${cleanUrl}/health — Status: ${res.status}`);
      } catch (err) {
        log(`[Keep-Alive] Heartbeat ping notice: ${(err as Error).message}`);
      }
    }, pingIntervalMs);
  } else if (externalUrl) {
    log('[Keep-Alive] Self keep-alive is disabled (set ENABLE_SELF_KEEPALIVE=true to opt in).');
  }

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`Received ${signal}; shutting down signaling server cleanly...`);
    clearInterval(heartbeatTimer);
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    for (const code of Array.from(rooms.keys())) {
      destroyRoom(code);
    }
    wss.close(() => {
      server.close(() => {
        process.exit(0);
      });
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
});
