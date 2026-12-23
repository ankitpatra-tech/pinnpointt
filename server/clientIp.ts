/**
 * Shared trusted-proxy client IP extraction and keyed HMAC IP hashing.
 *
 * Forwarding headers (CF-Connecting-IP, X-Real-IP, X-Forwarded-For) are only
 * consulted when explicitly running behind a trusted reverse proxy
 * (TRUST_PROXY=true/1 or Render's managed proxy environment).
 */

import http from 'node:http';
import crypto from 'node:crypto';

const IP_HASH_SECRET =
  process.env['IP_HASH_SECRET']?.trim() || crypto.randomBytes(32).toString('hex');

export function isTrustedProxyEnabled(): boolean {
  const raw = process.env['TRUST_PROXY']?.trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return process.env['RENDER'] === 'true' || Boolean(process.env['RENDER_EXTERNAL_URL']);
}

/**
 * Resolves which forwarding header to trust behind a reverse proxy.
 *   - 'cf'      -> trust CF-Connecting-IP (only behind Cloudflare)
 *   - 'real-ip' -> trust X-Real-IP (only behind nginx/reverse proxy that strips it)
 *   - 'xff'     -> trust rightmost X-Forwarded-For hop (default on Render/generic proxies)
 *   - 'none'    -> ignore all forwarding headers
 */
function getTrustedProxyHeaderMode(): 'cf' | 'real-ip' | 'xff' | 'none' {
  if (!isTrustedProxyEnabled()) return 'none';
  const mode = process.env['TRUST_PROXY_HEADER']?.trim().toLowerCase();
  if (mode === 'cf' || mode === 'real-ip' || mode === 'xff' || mode === 'none') {
    return mode;
  }
  return 'xff';
}

export function extractClientIp(req: http.IncomingMessage): string {
  const headerMode = getTrustedProxyHeaderMode();
  if (headerMode === 'cf') {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
      return cfIp.trim();
    }
  } else if (headerMode === 'real-ip') {
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim();
    }
  } else if (headerMode === 'xff') {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
    if (Array.isArray(xff) && xff[0]) {
      const parts = xff[0].split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
  }
  return req.socket.remoteAddress || 'unknown';
}

export function hashClientIp(req: http.IncomingMessage): string {
  const ip = extractClientIp(req);
  return crypto.createHmac('sha256', IP_HASH_SECRET).update(ip).digest('hex');
}
