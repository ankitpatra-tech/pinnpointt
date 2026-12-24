/**
 * Shared trusted-proxy client IP extraction and keyed HMAC IP hashing.
 *
 * Forwarding headers (CF-Connecting-IP, X-Real-IP, X-Forwarded-For) are only
 * consulted when explicitly running behind a trusted reverse proxy
 * (TRUST_PROXY=true/1 or Render's managed proxy environment).
 */

import http from 'node:http';
import crypto from 'node:crypto';
import net from 'node:net';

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
 *   - 'cf'      -> trust CF-Connecting-IP (only behind Cloudflare / Render edge)
 *   - 'real-ip' -> trust X-Real-IP (only behind nginx/reverse proxy that strips it)
 *   - 'xff'     -> trust rightmost untrusted X-Forwarded-For hop (default on Render/generic proxies)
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

/**
 * Number of trusted reverse-proxy hops appending to X-Forwarded-For (default 1).
 * For example, with TRUST_PROXY_HOPS=1 and XFF "spoofed, real-client",
 * parts[parts.length - 1] returns "real-client" so clients cannot spoof the leftmost entry.
 */
function getTrustedProxyHops(): number {
  const raw = process.env['TRUST_PROXY_HOPS']?.trim();
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return parsed;
}

/**
 * Validates and normalizes an IP literal (lowercases IPv6 and unwraps IPv4-mapped IPv6).
 * Returns null if the value is not a valid IP address.
 */
function normalizeIp(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    const mapped = trimmed.slice(7);
    if (net.isIPv4(mapped)) {
      return mapped;
    }
  }
  const family = net.isIP(trimmed);
  if (family === 4) return trimmed;
  if (family === 6) return trimmed.toLowerCase();
  return null;
}

function getLastHeaderValue(value: string | string[] | undefined): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i--) {
      const candidate = value[i]?.trim();
      if (candidate) return candidate;
    }
  }
  return null;
}

export function extractClientIp(req: http.IncomingMessage): string {
  const headerMode = getTrustedProxyHeaderMode();
  if (headerMode === 'cf') {
    const rawCf = getLastHeaderValue(req.headers['cf-connecting-ip']);
    const normalized = rawCf ? normalizeIp(rawCf) : null;
    if (normalized) return normalized;
  } else if (headerMode === 'real-ip') {
    const rawReal = getLastHeaderValue(req.headers['x-real-ip']);
    const normalized = rawReal ? normalizeIp(rawReal) : null;
    if (normalized) return normalized;
  } else if (headerMode === 'xff') {
    const xff = req.headers['x-forwarded-for'];
    // Join all X-Forwarded-For header lines before splitting so a spoofed earlier header cannot win.
    const combined = Array.isArray(xff) ? xff.join(',') : typeof xff === 'string' ? xff : '';
    if (combined.trim()) {
      const parts = combined.split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length > 0) {
        const hops = getTrustedProxyHops();
        const idx = Math.max(0, parts.length - hops);
        const normalized = normalizeIp(parts[idx]);
        if (normalized) return normalized;
      }
    }
  }
  const fallback = req.socket.remoteAddress || '';
  return normalizeIp(fallback) || fallback || 'unknown';
}

export function hashClientIp(req: http.IncomingMessage): string {
  const ip = extractClientIp(req);
  return crypto.createHmac('sha256', IP_HASH_SECRET).update(ip).digest('hex');
}
