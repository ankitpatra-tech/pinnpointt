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

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Room {
  peers: WebSocket[];
  /** Timer handle for the auto-expiry timeout. */
  expiryTimer: ReturnType<typeof setTimeout>;
}

interface IncomingMessage {
  type: string;
  room?: string;
  sdp?: string;
  candidate?: object;
  publicKey?: JsonWebKey;
  lane?: string;
  iv?: string;
  data?: string;
}

const MAX_RELAY_PACKET_CHARS = 262_144; // 256 KB ceiling per encrypted relay frame

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = parseInt(process.env['PORT'] ?? '8787', 10);
const ROOM_EXPIRY_MS = 600_000; // 10 minutes of waiting inactivity (prevents premature timeouts)
const HEARTBEAT_INTERVAL_MS = 20_000; // 20 seconds ping-pong to keep Render reverse proxy alive
const SERVER_VERSION = 'v1.0.0';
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
          body: JSON.stringify({ ttl: 86400 }),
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
      const unixExpiry = Math.floor(Date.now() / 1000) + 86400;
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
    res.end(JSON.stringify({ iceServers: payload.iceServers, hasTurn: payload.hasTurn }));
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function timestamp(): string {
  return new Date().toISOString();
}

function log(message: string): void {
  console.log(`[${timestamp()}] ${message}`);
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
      log(`Room ${code} expired while waiting for a peer`);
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
  log(`Room ${code} destroyed`);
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

  // Notify remaining peer.
  for (const peer of room.peers) {
    sendJSON(peer, { type: 'peer-left' });
  }

  if (room.peers.length === 0) {
    // Allow a 15-second grace window so brief mobile backgrounding / WS reconnects
    // can re-claim the same room code before destroying it.
    clearTimeout(room.expiryTimer);
    room.expiryTimer = setTimeout(() => {
      const current = rooms.get(code);
      if (current && current.peers.length === 0) {
        destroyRoom(code);
      }
    }, 15_000);
  } else {
    resetRoomExpiry(code);
  }
}

// ---------------------------------------------------------------------------
// Message handling
// ---------------------------------------------------------------------------

async function handleMessage(ws: WebSocket, raw: string): Promise<void> {
  let msg: IncomingMessage;
  try {
    msg = JSON.parse(raw) as IncomingMessage;
  } catch {
    sendJSON(ws, { type: 'error', message: 'Invalid JSON' });
    return;
  }

  switch (msg.type) {
    // --- Room lifecycle ---------------------------------------------------

    case 'create': {
      const code = normalizeRoomCode(msg.room);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Missing room code' });
        return;
      }

      if (rooms.has(code)) {
        const existing = rooms.get(code)!;
        existing.peers = existing.peers.filter((p) => p.readyState === WebSocket.OPEN);
        if (existing.peers.length === 0 || existing.peers.includes(ws)) {
          // Re-claiming an empty or own room (e.g. after mobile background/network reconnect)
          clearTimeout(existing.expiryTimer);
          rooms.delete(code);
        } else if (existing.peers.length < MAX_PEERS_PER_ROOM) {
          // Edge case: peer arrived just ahead of host re-registration
          existing.peers.unshift(ws);
          peerRooms.set(ws, code);
          resetRoomExpiry(code);
          log(`Room ${code} re-linked with waiting peer (total peers: ${existing.peers.length})`);
          const turn = await resolveServerTurnServers();
          sendJSON(ws, { type: 'room-created', room: code, iceServers: turn.iceServers, hasTurn: turn.hasTurn });
          for (const peer of existing.peers) {
            sendJSON(peer, { type: 'peer-joined', room: code });
          }
          return;
        } else {
          sendJSON(ws, { type: 'error', message: 'Room already exists' });
          return;
        }
      }

      const expiryTimer = setTimeout(() => {
        log(`Room ${code} expired due to inactivity`);
        destroyRoom(code);
      }, ROOM_EXPIRY_MS);

      rooms.set(code, { peers: [ws], expiryTimer });
      peerRooms.set(ws, code);

      log(`Room ${code} created`);
      const turn = await resolveServerTurnServers();
      sendJSON(ws, { type: 'room-created', room: code, iceServers: turn.iceServers, hasTurn: turn.hasTurn });
      break;
    }

    case 'join': {
      const code = normalizeRoomCode(msg.room);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Missing room code' });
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

      if (room.peers.length >= MAX_PEERS_PER_ROOM && !room.peers.includes(ws)) {
        sendJSON(ws, { type: 'error', message: 'Room is full' });
        return;
      }

      if (!room.peers.includes(ws)) {
        room.peers.push(ws);
      }
      peerRooms.set(ws, code);
      resetRoomExpiry(code);

      log(`Peer joined room ${code} (total peers: ${room.peers.length})`);

      // Explicit join ACK (with any configured TURN relays) + peer-joined signal to both peers.
      const turn = await resolveServerTurnServers();
      sendJSON(ws, { type: 'room-joined', room: code, iceServers: turn.iceServers, hasTurn: turn.hasTurn });
      for (const peer of room.peers) {
        if (room.peers.length >= 2 || peer !== ws) {
          sendJSON(peer, { type: 'peer-joined', room: code });
        }
      }
      break;
    }

    // --- Signaling relay --------------------------------------------------

    case 'offer': {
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
      const code = peerRooms.get(ws);
      if (!code) {
        sendJSON(ws, { type: 'error', message: 'Not in a room' });
        return;
      }
      const room = rooms.get(code);
      if (!room) return;
      resetRoomExpiry(code);

      const other = getOtherPeer(room, ws);
      if (other && msg.publicKey) {
        sendJSON(other, { type: 'relay-kex', publicKey: msg.publicKey });
      }
      break;
    }

    case 'relay-packet': {
      if (raw.length > MAX_RELAY_PACKET_CHARS) {
        sendJSON(ws, { type: 'error', message: 'Relay frame exceeds maximum frame size' });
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
      if (other && typeof msg.iv === 'string' && typeof msg.data === 'string') {
        sendJSON(other, {
          type: 'relay-packet',
          lane: msg.lane === 'file' ? 'file' : 'control',
          iv: msg.iv,
          data: msg.data,
        });
      }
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
};

const distDir = path.resolve(process.cwd(), 'dist');

function serveStaticFile(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  if (!fs.existsSync(distDir)) {
    return false;
  }

  const parsedUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  let pathname = decodeURIComponent(parsedUrl.pathname);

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

  const filePath = path.join(distDir, pathname);

  // Security: prevent directory traversal
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const noCache = ext === '.html' || pathname === '/sw.js' || pathname === '/manifest.json';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': noCache ? 'no-cache, no-store, must-revalidate' : 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(filePath).pipe(res);
    return true;
  }

  // SPA fallback for pathnames without extension
  if (!path.extname(pathname)) {
    const fallbackFile = pathname.startsWith('/app') || pathname.startsWith('/webapp')
      ? path.join(distDir, 'index.html')
      : path.join(distDir, 'about.html');
    if (fs.existsSync(fallbackFile)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      });
      fs.createReadStream(fallbackFile).pipe(res);
      return true;
    }
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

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
  } catch (err) {
    console.error('[Contact API] Unexpected handler error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
    return;
  }

  if (req.url === '/health' || req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'healthy',
        service: 'pinnpointt',
        version: SERVER_VERSION,
        appVersion: '0.8.0-beta',
        activeRooms: rooms.size,
        uptimeSeconds: Math.floor(process.uptime()),
      })
    );
    return;
  }

  if (serveStaticFile(req, res)) {
    return;
  }

  // Fallback if dist/ has not been built
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'healthy',
        service: 'pinnpointt-signaling',
        version: '1.0.0',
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

const wss = new WebSocketServer({ server });

wss.on('connection', (ws: AliveWebSocket) => {
  ws.isAlive = true;
  void resolveServerTurnServers();

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (data: Buffer) => {
    ws.isAlive = true;
    void handleMessage(ws, data.toString('utf-8'));
  });

  ws.on('close', () => {
    removePeer(ws);
  });

  ws.on('error', () => {
    removePeer(ws);
  });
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

  // -------------------------------------------------------------------------
  // Render Free-Tier Auto Keep-Alive (Prevents 15-Minute Inactivity Sleep)
  // -------------------------------------------------------------------------
  const externalUrl = process.env['RENDER_EXTERNAL_URL'] || process.env['KEEP_ALIVE_URL'];
  if (externalUrl) {
    const pingIntervalMs = 12 * 60 * 1000; // 12 minutes (safely inside Render's 15-min idle window)
    const cleanUrl = externalUrl.replace(/\/+$/, '');
    log(`[Keep-Alive] Armed automatic keep-alive for ${cleanUrl}/health every 12 minutes`);

    setInterval(async () => {
      try {
        const res = await fetch(`${cleanUrl}/health`);
        log(`[Keep-Alive] Heartbeat ping dispatched to ${cleanUrl}/health — Status: ${res.status}`);
      } catch (err) {
        log(`[Keep-Alive] Heartbeat ping notice: ${(err as Error).message}`);
      }
    }, pingIntervalMs);
  }
});
