/**
 * Private Contact Form Relay & IP Rate Limiter
 *
 * Routes feedback from the Contact modal directly to process.env.DEVELOPER_EMAIL
 * without exposing any developer email address in client code or API responses.
 *
 * Enforces a rolling 7-day limit of 2 messages per SHA-256 hashed IP address.
 */

import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';

export const ALLOWED_TOPICS = [
  'Bug Report',
  'Feature Idea',
  'General Feedback',
  'Security Issue',
] as const;

export type ContactTopic = (typeof ALLOWED_TOPICS)[number];

const MAX_MESSAGES_PER_WEEK = 2;
const WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (604,800,000 ms)
const MAX_BODY_BYTES = 16 * 1024;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Maps SHA-256(ip) -> timestamps (ms) of accepted submissions within WINDOW_MS. */
const submissionHistoryByIpHash = new Map<string, number[]>();

function getClientIp(req: http.IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff[0]) {
    return xff[0].split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function getIpHash(req: http.IncomingMessage): string {
  const ip = getClientIp(req);
  return crypto.createHash('sha256').update(ip).digest('hex');
}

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

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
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
    req.on('error', (err) => reject(err));
  });
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}): Promise<void> {
  const apiKey = process.env['RESEND_API_KEY'];
  if (!apiKey) throw new Error('RESEND_API_KEY missing');
  const from = process.env['RESEND_FROM_EMAIL'] || 'PinnPointt <onboarding@resend.dev>';

  const body: Record<string, unknown> = {
    from,
    to: [params.to],
    subject: params.subject,
    text: params.text,
  };
  if (params.replyTo) {
    body.reply_to = params.replyTo;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Email provider rejected request (${res.status}): ${errText}`);
  }
}

async function sendViaSmtp(params: {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}): Promise<void> {
  const host = process.env['SMTP_HOST'];
  const port = parseInt(process.env['SMTP_PORT'] || '465', 10);
  const useTls = (process.env['SMTP_SECURE'] ?? (port === 465 ? 'true' : 'false')) === 'true';
  const user = process.env['SMTP_USER'] || '';
  const pass = process.env['SMTP_PASS'] || '';
  const from = process.env['SMTP_FROM'] || user || 'no-reply@pinnpointt.local';

  if (!host) throw new Error('SMTP_HOST missing');

  const socket: net.Socket | tls.TLSSocket = useTls
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port });

  const readReply = (): Promise<string> =>
    new Promise((resolve, reject) => {
      let buffer = '';
      const onData = (chunk: Buffer) => {
        buffer += chunk.toString('utf-8');
        const lines = buffer.split(/\r?\n/).filter(Boolean);
        const last = lines[lines.length - 1];
        if (last && /^\d{3}\s/.test(last)) {
          cleanup();
          resolve(buffer);
        }
      };
      const onErr = (e: Error) => {
        cleanup();
        reject(e);
      };
      const cleanup = () => {
        socket.off('data', onData);
        socket.off('error', onErr);
      };
      socket.on('data', onData);
      socket.on('error', onErr);
    });

  const cmd = async (line: string, expectedPrefix: string) => {
    socket.write(`${line}\r\n`);
    const reply = await readReply();
    if (!reply.trim().startsWith(expectedPrefix)) {
      throw new Error(`SMTP error on command: ${reply.trim()}`);
    }
    return reply;
  };

  try {
    const greeting = await readReply();
    if (!greeting.trim().startsWith('220')) {
      throw new Error(`SMTP greeting rejected: ${greeting.trim()}`);
    }
    await cmd(`EHLO pinnpointt.local`, '250');

    if (user && pass) {
      const authToken = Buffer.from(`\u0000${user}\u0000${pass}`, 'utf-8').toString('base64');
      await cmd(`AUTH PLAIN ${authToken}`, '235');
    }

    await cmd(`MAIL FROM:<${from.replace(/.*<([^>]+)>.*/, '$1')}>`, '250');
    await cmd(`RCPT TO:<${params.to}>`, '250');
    await cmd(`DATA`, '354');

    const headers = [
      `From: ${from}`,
      `To: <${params.to}>`,
      params.replyTo ? `Reply-To: <${params.replyTo}>` : '',
      `Subject: ${params.subject.replace(/[\r\n]/g, ' ')}`,
      `Content-Type: text/plain; charset=utf-8`,
      '',
    ]
      .filter((h, idx, arr) => h !== '' || idx === arr.length - 1)
      .join('\r\n');

    const safeBody = params.text.replace(/^\./gm, '..').replace(/\r?\n/g, '\r\n');
    await cmd(`${headers}\r\n${safeBody}\r\n.`, '250');
    await cmd('QUIT', '221');
  } finally {
    socket.end();
  }
}

async function dispatchContactEmail(params: {
  topic: ContactTopic;
  name: string;
  replyEmail: string;
  message: string;
}): Promise<void> {
  const developerEmail = (process.env['DEVELOPER_EMAIL'] || '').trim();
  const hasResend = Boolean(process.env['RESEND_API_KEY']);
  const hasSmtp = Boolean(process.env['SMTP_HOST']);

  if (!developerEmail || (!hasResend && !hasSmtp)) {
    if (process.env['CONTACT_DRY_RUN'] === '1') {
      return;
    }
    throw new Error('CONTACT_UNCONFIGURED');
  }

  const subject = `[PinnPointt Feedback] ${params.topic}${params.name ? ` — ${params.name}` : ''}`;
  const text = [
    `PinnPointt Contact Message`,
    `---------------------------`,
    `Topic:       ${params.topic}`,
    `Name:        ${params.name || 'Not provided'}`,
    `Reply Email: ${params.replyEmail || 'Not provided'}`,
    `Timestamp:   ${new Date().toISOString()}`,
    ``,
    `Message:`,
    params.message,
  ].join('\n');

  if (hasResend) {
    await sendViaResend({
      to: developerEmail,
      subject,
      text,
      replyTo: params.replyEmail || undefined,
    });
  } else {
    await sendViaSmtp({
      to: developerEmail,
      subject,
      text,
      replyTo: params.replyEmail || undefined,
    });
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
  const parsedUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/contact/status' && req.method === 'GET') {
    const ipHash = getIpHash(req);
    sendJson(res, 200, getRateLimitStatus(ipHash));
    return true;
  }

  if (pathname === '/api/contact' && req.method === 'POST') {
    const ipHash = getIpHash(req);
    const currentStatus = getRateLimitStatus(ipHash);

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : 'Invalid request payload.',
        remaining: currentStatus.remaining,
      });
      return true;
    }

    // Silent bot honeypot trap: return 200 OK without dispatching email or recording real usage
    const honeypot = typeof body.website === 'string' ? body.website.trim() : '';
    if (honeypot.length > 0) {
      sendJson(res, 200, {
        ok: true,
        remaining: currentStatus.remaining,
        limit: MAX_MESSAGES_PER_WEEK,
      });
      return true;
    }

    if (currentStatus.remaining <= 0) {
      sendJson(res, 429, {
        error: "You've reached the limit of 2 messages per week. Please try again later.",
        remaining: 0,
        limit: MAX_MESSAGES_PER_WEEK,
        resetInDays: currentStatus.resetInDays,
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
      await dispatchContactEmail({
        topic: topic as ContactTopic,
        name,
        replyEmail,
        message,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'CONTACT_UNCONFIGURED') {
        sendJson(res, 503, {
          error: 'Contact email delivery is not configured yet on the server.',
          remaining: currentStatus.remaining,
        });
        return true;
      }
      console.error('[Contact API] Failed to deliver message:', err instanceof Error ? err.message : err);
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
