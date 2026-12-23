/**
 * Private Discord Webhook Contact Proxy & IP Rate Limiter
 *
 * Routes feedback from the Contact modal strictly to process.env.DISCORD_WEBHOOK_URL
 * with zero developer email exposure anywhere in code, bundles, or API responses.
 *
 * Enforces a rolling 7-day limit of 3 messages per SHA-256 hashed IP address.
 */

import http from 'node:http';
import { hashClientIp } from './clientIp';

export const ALLOWED_TOPICS = [
  'Bug Report',
  'Feature Idea',
  'General Feedback',
  'Security Note',
] as const;

export type ContactTopic = (typeof ALLOWED_TOPICS)[number];

const MAX_MESSAGES_PER_WEEK = 3;
const WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (604,800,000 ms)
const MAX_BODY_BYTES = 16 * 1024;
const MAX_CONTACT_RATE_ENTRIES = 10_000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Maps SHA-256(ip) -> timestamps (ms) of accepted submissions within WINDOW_MS. */
const submissionHistoryByIpHash = new Map<string, number[]>();

const sweepTimer = setInterval(() => {
  const now = Date.now();
  for (const [ipHash, list] of submissionHistoryByIpHash) {
    const valid = list.filter((ts) => now - ts < WINDOW_MS);
    if (valid.length > 0) {
      submissionHistoryByIpHash.set(ipHash, valid);
    } else {
      submissionHistoryByIpHash.delete(ipHash);
    }
  }
}, 60 * 60 * 1000);
sweepTimer.unref();

function pruneAndGetTimestamps(ipHash: string, now = Date.now()): number[] {
  const list = submissionHistoryByIpHash.get(ipHash) || [];
  const valid = list.filter((ts) => now - ts < WINDOW_MS);
  if (valid.length > 0) {
    submissionHistoryByIpHash.set(ipHash, valid);
  } else {
    submissionHistoryByIpHash.delete(ipHash);
  }
  return valid;
}

function getRateLimitStatus(ipHash: string, now = Date.now()): {
  remaining: number;
  limit: number;
  resetInDays: number;
} {
  const valid = pruneAndGetTimestamps(ipHash, now);
  const remaining = Math.max(0, MAX_MESSAGES_PER_WEEK - valid.length);
  let resetInDays = 0;
  if (valid.length > 0 && remaining === 0) {
    const oldest = Math.min(...valid);
    resetInDays = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / (24 * 60 * 60 * 1000)));
  }
  return { remaining, limit: MAX_MESSAGES_PER_WEEK, resetInDays };
}

function recordSubmission(ipHash: string, now = Date.now()): void {
  const valid = pruneAndGetTimestamps(ipHash, now);
  if (!submissionHistoryByIpHash.has(ipHash) && submissionHistoryByIpHash.size >= MAX_CONTACT_RATE_ENTRIES) {
    const oldestKey = submissionHistoryByIpHash.keys().next().value;
    if (oldestKey !== undefined) submissionHistoryByIpHash.delete(oldestKey);
  }
  valid.push(now);
  submissionHistoryByIpHash.set(ipHash, valid);
}

function sendJson(res: http.ServerResponse, status: number, payload: object): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Payload too large.');
    this.name = 'PayloadTooLargeError';
  }
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let total = 0;
    let settled = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        chunks.length = 0;
        req.pause();
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        const parsed = JSON.parse(raw || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Invalid JSON payload'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function dispatchToDiscordWebhook(params: {
  topic: ContactTopic;
  name: string;
  replyEmail: string;
  message: string;
}): Promise<void> {
  const embedPayload = {
    username: 'PinnPointt Alerts',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `New Feedback: [${params.topic}]`,
        // Discord embed description supports up to 4,096 chars (fields[].value is capped at 1,024).
        description: params.message,
        color: 2442495,
        fields: [
          { name: 'From', value: params.name || 'Anonymous', inline: true },
          { name: 'Reply Email', value: params.replyEmail || 'Not provided', inline: true },
        ],
        footer: { text: 'PinnPointt Beta Feedback Engine' },
        timestamp: new Date().toISOString(),
      },
    ],
  };

  const webhookUrl = (process.env['DISCORD_WEBHOOK_URL'] || '').trim();
  if (!webhookUrl) {
    if (process.env['NODE_ENV'] === 'production') {
      console.warn('[Contact API] DISCORD_WEBHOOK_URL is not configured; feedback delivery skipped.');
    } else {
      console.log('[Contact API] DISCORD_WEBHOOK_URL not set. Logged feedback payload:', JSON.stringify(embedPayload));
    }
    return;
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(embedPayload),
    signal: AbortSignal.timeout(5000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Discord webhook rejected request (${res.status}): ${errText}`);
  }
}

/**
 * Handles GET /api/contact/status and POST /api/contact.
 * Returns true if the request path matched a contact API route.
 */
export async function handleContactRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/contact/status' && req.method === 'GET') {
    const ipHash = hashClientIp(req);
    sendJson(res, 200, getRateLimitStatus(ipHash));
    return true;
  }

  if (pathname === '/api/contact' && req.method === 'POST') {
    const ipHash = hashClientIp(req);
    const currentStatus = getRateLimitStatus(ipHash);

    if (currentStatus.remaining <= 0) {
      sendJson(res, 429, {
        error: 'You have reached the limit of 3 messages for this week. Please check back in a few days.',
        remaining: 0,
      });
      return true;
    }

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        res.writeHead(413, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          Connection: 'close',
        });
        res.end(
          JSON.stringify({
            error: 'Request body exceeds the 16 KB limit.',
            remaining: currentStatus.remaining,
          }),
          () => {
            req.destroy();
          },
        );
        const destroyTimer = setTimeout(() => req.destroy(), 200);
        destroyTimer.unref();
        return true;
      }
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : 'Invalid request payload.',
        remaining: currentStatus.remaining,
      });
      return true;
    }

    // Silent bot honeypot trap: return 200 OK without dispatching to Discord or recording real usage
    const honeypot = typeof body.website === 'string' ? body.website.trim() : '';
    if (honeypot.length > 0) {
      sendJson(res, 200, {
        ok: true,
        remaining: currentStatus.remaining,
        limit: MAX_MESSAGES_PER_WEEK,
      });
      return true;
    }

    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    if (!ALLOWED_TOPICS.includes(topic as ContactTopic)) {
      sendJson(res, 400, {
        error: 'Please select a valid topic.',
        remaining: currentStatus.remaining,
      });
      return true;
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length > 80) {
      sendJson(res, 400, {
        error: 'Name must be 80 characters or fewer.',
        remaining: currentStatus.remaining,
      });
      return true;
    }

    const replyEmail = typeof body.replyEmail === 'string' ? body.replyEmail.trim() : '';
    if (replyEmail && (!EMAIL_REGEX.test(replyEmail) || replyEmail.length > 120)) {
      sendJson(res, 400, {
        error: 'Please enter a valid reply email address.',
        remaining: currentStatus.remaining,
      });
      return true;
    }

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (message.length < 10 || message.length > 2000) {
      sendJson(res, 400, {
        error: 'Message must be between 10 and 2,000 characters.',
        remaining: currentStatus.remaining,
      });
      return true;
    }

    try {
      await dispatchToDiscordWebhook({
        topic: topic as ContactTopic,
        name,
        replyEmail,
        message,
      });
    } catch (err) {
      console.error('[Contact API] Failed to deliver Discord webhook:', err instanceof Error ? err.message : err);
      sendJson(res, 502, {
        error: 'Unable to deliver your message right now. Please try again later.',
        remaining: currentStatus.remaining,
      });
      return true;
    }

    recordSubmission(ipHash);
    const updatedStatus = getRateLimitStatus(ipHash);
    sendJson(res, 200, {
      ok: true,
      remaining: updatedStatus.remaining,
      limit: updatedStatus.limit,
      resetInDays: updatedStatus.resetInDays,
    });
    return true;
  }

  return false;
}
