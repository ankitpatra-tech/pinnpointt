/**
 * End-to-end integration test for Pinpoint P2P file transfer & chat.
 *
 * Runs two browser contexts (Sender and Receiver) in real Chromium:
 *   1. Starts signaling server and Vite dev server in-process.
 *   2. Sets custom usernames on both peers.
 *   3. Context A creates room, generates QR + 6-digit code.
 *   4. Context B joins room using the 6-digit code.
 *   5. Asserts DTLS/SCTP WebRTC RTCDataChannel connects between both.
 *   6. Asserts username exchange and peer badges.
 *   7. Sends real-time chat messages between peers over RTCDataChannel.
 *   8. Generates a 10 MB binary payload and transfers it over DataChannel.
 *   9. Asserts SHA-256 hash identity and verified file status.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as os from 'node:os';
import * as http from 'node:http';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { createServer, type ViteDevServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { inspectFileSafety } from '../src/lib/safety';
import { getRtcConfiguration } from '../src/lib/webrtc/PeerConnection';
import { handleContactRequest } from '../server/contact';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const TEST_FILE_PATH = path.resolve('test/test-10mb.bin');
const FILE_SIZE = 10 * 1024 * 1024; // 10 MB

// ---------------------------------------------------------------------------
// In-process Signaling Server
// ---------------------------------------------------------------------------

function startSignalingServer(port: number): { httpServer: http.Server; wss: WebSocketServer } {
  interface Room {
    peers: WebSocket[];
    expiryTimer: NodeJS.Timeout;
  }
  interface IncomingMessage {
    type: string;
    room?: string;
    sdp?: string;
    candidate?: object;
  }

  const rooms = new Map<string, Room>();
  const peerRooms = new Map<WebSocket, string>();

  function sendJSON(ws: WebSocket, data: object): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    }
  }

  function getOtherPeer(room: Room, sender: WebSocket): WebSocket | undefined {
    return room.peers.find((p) => p !== sender);
  }

  function removePeer(ws: WebSocket): void {
    const code = peerRooms.get(ws);
    if (!code) return;
    peerRooms.delete(ws);
    const room = rooms.get(code);
    if (!room) return;
    room.peers = room.peers.filter((p) => p !== ws);
    for (const peer of room.peers) {
      sendJSON(peer, { type: 'peer-left' });
    }
    if (room.peers.length === 0) {
      clearTimeout(room.expiryTimer);
      rooms.delete(code);
    }
  }

  const httpServer = http.createServer(async (req, res) => {
    const handled = await handleContactRequest(req, res);
    if (handled) return;
    res.writeHead(404);
    res.end('Not found');
  });

  const wss = new WebSocketServer({ server: httpServer });
  httpServer.listen(port, '127.0.0.1');

  wss.on('connection', (ws: WebSocket) => {
    console.log('[Signaling Server] New peer connected');
    ws.on('message', (raw: Buffer) => {
      let msg: IncomingMessage;
      try {
        msg = JSON.parse(raw.toString('utf-8')) as IncomingMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'create': {
          const code = msg.room;
          if (!code) return;
          const expiryTimer = setTimeout(() => {
            rooms.delete(code);
          }, 120000);
          rooms.set(code, { peers: [ws], expiryTimer });
          peerRooms.set(ws, code);
          console.log(`[Signaling] Room ${code} created`);
          sendJSON(ws, { type: 'room-created', room: code });
          break;
        }

        case 'join': {
          const code = msg.room;
          if (!code) return;
          const room = rooms.get(code);
          if (!room || room.peers.length >= 2) {
            sendJSON(ws, { type: 'error', message: 'Cannot join room' });
            return;
          }
          room.peers.push(ws);
          peerRooms.set(ws, code);
          console.log(`[Signaling] Peer joined room ${code}`);
          for (const peer of room.peers) {
            sendJSON(peer, { type: 'peer-joined' });
          }
          break;
        }

        case 'offer':
        case 'answer':
        case 'ice-candidate':
        case 'ice-restart-request': {
          const code = peerRooms.get(ws);
          if (!code) return;
          const room = rooms.get(code);
          if (!room) return;
          const other = getOtherPeer(room, ws);
          if (other) {
            sendJSON(other, msg);
          }
          break;
        }
      }
    });

    ws.on('close', () => removePeer(ws));
    ws.on('error', () => removePeer(ws));
  });

  return { httpServer, wss };
}

// ---------------------------------------------------------------------------
// Main E2E Routine
// ---------------------------------------------------------------------------

async function run(): Promise<void> {
  process.env.CONTACT_DRY_RUN = '1';
  console.log('--- PINNPOINTT E2E VERIFICATION TEST ---');
  console.log(`Using browser: ${CHROME_PATH}`);

  // 1. Generate 10 MB binary payload with deterministic bytes
  console.log('Generating 10 MB test binary payload...');
  const buffer = Buffer.alloc(FILE_SIZE);
  for (let i = 0; i < FILE_SIZE; i++) {
    buffer[i] = (i * 7 + 13) & 0xff;
  }
  const groundTruthHash = crypto.createHash('sha256').update(buffer).digest('hex');
  fs.writeFileSync(TEST_FILE_PATH, buffer);
  console.log(`Generated 10 MB payload, ground truth SHA-256: ${groundTruthHash}`);

  // Test client-side threat detection engine
  console.log('Verifying client-side safety engine...');
  const exeAssessment = inspectFileSafety('ransomware.exe', 1024);
  if (exeAssessment.riskLevel !== 'warning') throw new Error('Failed to flag .exe file');

  const doubleExtAssessment = inspectFileSafety('statement.pdf.exe', 1024);
  if (doubleExtAssessment.riskLevel !== 'danger') throw new Error('Failed to flag double extension trap');

  const safeAssessment = inspectFileSafety('photo.png', 1024);
  if (safeAssessment.riskLevel !== 'safe') throw new Error('Flagged clean PNG as unsafe');
  console.log('✓ Verified client-side file safety triage engine (executables, double extensions, clean files).');

  // Verify WebRTC STUN + dynamic TURN merge configuration (zero blackholed openrelay.metered.ca)
  const rtcConfig = getRtcConfiguration([
    {
      urls: ['turn:relay.example.com:443?transport=tcp'],
      username: 'u',
      credential: 'p',
    },
  ]);
  const flattenedUrls = (rtcConfig.iceServers || []).flatMap((srv) =>
    Array.isArray(srv.urls) ? srv.urls : [srv.urls]
  );
  if (
    !flattenedUrls.some((u) => u.startsWith('stun:')) ||
    flattenedUrls.some((u) => u.includes('openrelay.metered.ca')) ||
    !flattenedUrls.includes('turn:relay.example.com:443?transport=tcp') ||
    rtcConfig.iceCandidatePoolSize !== 4 ||
    rtcConfig.iceTransportPolicy !== 'all' ||
    rtcConfig.bundlePolicy !== 'max-bundle'
  ) {
    throw new Error(`RTCConfiguration validation failed: ${JSON.stringify(rtcConfig)}`);
  }
  console.log('✓ Verified RTCConfiguration with live STUN + dynamic TURN support (zero blackholed relays).');

  // 2. Start signaling + Contact API server in-process
  console.log('Starting signaling & contact API server on 127.0.0.1:8789...');
  const { httpServer, wss } = startSignalingServer(8789);

  // 3. Start Vite dev server in-process
  console.log('Starting Vite server on http://127.0.0.1:5174...');
  const viteServer: ViteDevServer = await createServer({
    server: {
      host: '127.0.0.1',
      port: 5174,
      strictPort: true,
      proxy: {
        '/ws': { target: 'ws://127.0.0.1:8789', ws: true, changeOrigin: true },
        '/api': { target: 'http://127.0.0.1:8789', changeOrigin: true },
      },
    },
  });
  await viteServer.listen();
  console.log('Vite server running at http://127.0.0.1:5174');

  let browser: Browser | null = null;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `pinnpointt-e2e-${Date.now()}-`));

  try {
    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: true,
      userDataDir: profileDir,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-web-security',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    });

    const pageSender: Page = await browser.newPage();
    const pageReceiver: Page = await browser.newPage();

    pageSender.on('console', (msg) => console.log(`[Sender Console] ${msg.type()}: ${msg.text()}`));
    pageReceiver.on('console', (msg) => console.log(`[Receiver Console] ${msg.type()}: ${msg.text()}`));

    // 4. Host (Sender) loads page, verifies Navbar, Theme Toggle & Footer
    console.log('Step A: Host opens PinnPointt, verifies Navbar, Theme toggle & Footer...');
    await pageSender.goto('http://127.0.0.1:5174/app', { waitUntil: 'networkidle0' });
    await pageSender.waitForSelector('.username-input');

    // Verify Onboarding Modal appears for first-time visitor and dismiss it
    try {
      await pageSender.waitForSelector('.onboarding-modal-card', { timeout: 2500 });
      console.log('✓ Verified Welcome & Onboarding Guide modal appears on initial visit.');
      await pageSender.evaluate(() => {
        const btn = document.querySelector('.onboarding-cta-btn') as HTMLElement;
        if (btn) btn.click();
      });
      await pageSender.waitForSelector('.onboarding-modal-card', { hidden: true, timeout: 2000 });
      console.log('✓ Onboarding modal dismissed successfully.');
    } catch {
      // Already dismissed or not present
    }

    // Verify PinnPointt Product Website (Homepage /)
    console.log('Step A.1: Opening PinnPointt Product Website (Homepage /)...');
    const pageWebsite = await browser.newPage();
    const websiteErrors: string[] = [];
    pageWebsite.on('pageerror', (err) => websiteErrors.push(String(err)));
    pageWebsite.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('429')) {
        websiteErrors.push(msg.text());
      }
    });

    await pageSender.evaluate(() => localStorage.removeItem('pinnpointt-theme'));
    await pageWebsite.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
    await pageWebsite.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    await pageWebsite.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle0' });
    await pageWebsite.waitForSelector('.hero-title');

    const siteAudit = await pageWebsite.evaluate(() => {
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const bodyFont = getComputedStyle(document.body).fontFamily;
      const bodyText = document.body.innerText || '';
      const htmlContent = document.documentElement.innerHTML;
      const navLinks = Array.from(document.querySelectorAll('header nav a')).map((el) => el.textContent?.trim());
      const h1 = document.querySelector('.hero-title')?.textContent?.replace(/\s+/g, ' ').trim() || '';
      const serifCount = document.querySelectorAll('.font-editorial-serif').length;
      const serifEl = document.querySelector('.font-editorial-serif') as HTMLElement | null;
      const serifFont = serifEl ? getComputedStyle(serifEl).fontFamily : '';
      const monoEl = document.querySelector('.font-mono-data') as HTMLElement | null;
      const monoFont = monoEl ? getComputedStyle(monoEl).fontFamily : '';
      const startBtn = document.querySelector('[data-testid="hero-start-sharing"]') as HTMLElement | null;
      const startBtnBg = startBtn ? getComputedStyle(startBtn).backgroundColor : '';
      const marginChips = document.querySelectorAll('[data-testid="hero-margin-chip"]').length;
      const floatingPopups = document.querySelectorAll('[data-testid="hero-floating-popup"]').length;
      const storySection = document.querySelector('#how-it-works') as HTMLElement | null;
      const storyBg = storySection ? getComputedStyle(storySection).backgroundColor : '';
      const stickyChapterExists = document.querySelector('[data-testid="sticky-story-chapter"]') !== null;
      const roadmapSection = document.querySelector('#roadmap') as HTMLElement | null;
      const roadmapBg = roadmapSection ? getComputedStyle(roadmapSection).backgroundColor : '';
      const roadmapCols = document.querySelectorAll('.wc-roadmap-col').length;
      const founderCard = document.querySelector('[data-testid="founder-stationery-card"]') as HTMLElement | null;
      const founderCardBg = founderCard ? getComputedStyle(founderCard).backgroundColor : '';
      const founderSignoff = document.querySelector('.wc-founder-signoff')?.textContent?.trim() || '';
      const navWidth = document.querySelector('[data-testid="website-nav-inner"]')?.getBoundingClientRect().width || 0;
      const safetySection = document.querySelector('#safety') as HTMLElement | null;
      const safetyBg = safetySection ? getComputedStyle(safetySection).backgroundColor : '';
      const faqCardEl = document.querySelector('[data-testid="faq-send-note"]')?.closest('.rounded-\\[2rem\\]') as HTMLElement | null;
      const faqCardBg = faqCardEl ? getComputedStyle(faqCardEl).backgroundColor : '';
      const roadmapColEl = document.querySelector('.wc-roadmap-col') as HTMLElement | null;
      const roadmapGlassFilter = roadmapColEl ? getComputedStyle(roadmapColEl).backdropFilter || (getComputedStyle(roadmapColEl) as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter || '' : '';
      const hasHomepageEmojis = /\p{Extended_Pictographic}/u.test(bodyText);
      const marqueeExists = document.querySelector('[data-testid="marquee-ribbon"]') !== null;
      const miniSceneCount =
        (document.querySelector('[data-testid="gif-potato-video"]') ? 1 : 0) +
        (document.querySelector('[data-testid="gif-4k-reel"]') ? 1 : 0) +
        (document.querySelector('[data-testid="gif-tab-poof"]') ? 1 : 0) +
        (document.querySelector('[data-testid="safety-radar-scanner"]') ? 1 : 0);
      const hasSoloPronounInWebsite = bodyText.includes('What I am') || bodyText.includes('I built') || bodyText.includes('A personal note');
      const coloredSafetyPills = safetySection
        ? Array.from(safetySection.querySelectorAll('span')).filter((el) => {
            const cls = el.className || '';
            return cls.includes('rounded-full') && (el.textContent?.trim().length || 0) > 0 && getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)';
          }).length
        : 0;
      const perfTier = document.querySelector('[data-performance-tier]')?.getAttribute('data-performance-tier') || '';
      return {
        bodyBg,
        bodyFont,
        serifCount,
        serifFont,
        monoFont,
        startBtnBg,
        marginChips,
        floatingPopups,
        storyBg,
        stickyChapterExists,
        roadmapBg,
        roadmapGlassFilter,
        founderCardBg,
        faqCardBg,
        hasHomepageEmojis,
        marqueeExists,
        miniSceneCount,
        hasSoloPronounInWebsite,
        navWidth,
        safetyBg,
        coloredSafetyPills,
        perfTier,
        hasGoogleSans: htmlContent.includes('Google Sans') || bodyFont.includes('Google Sans'),
        hasEmOrEnDash: /[\u2013\u2014]/.test(bodyText),
        hasLiteralArrow: bodyText.includes('->'),
        hasSingleTPinnPoint: /\bPinnPoint\b/.test(bodyText),
        hasLeakedEmail: htmlContent.toLowerCase().includes('gmail.com') || htmlContent.toLowerCase().includes('mailto:'),
        hasPublicDiscordMention: bodyText.toLowerCase().includes('discord') || htmlContent.toLowerCase().includes('discord'),
        hasScrollHairline: document.querySelector('[data-testid="scroll-progress-hairline"]') !== null,
        hasHeroFreeBadge: bodyText.includes('Free forever'),
        navLinks,
        h1,
        roadmapCols,
        founderSignoff,
      };
    });

    if (
      siteAudit.bodyBg !== 'rgb(255, 255, 255)' ||
      siteAudit.storyBg !== 'rgb(243, 239, 230)' ||
      siteAudit.safetyBg !== 'rgb(17, 18, 20)' ||
      siteAudit.roadmapBg !== 'rgb(250, 249, 245)' ||
      !siteAudit.roadmapGlassFilter.includes('blur') ||
      !siteAudit.founderCardBg.includes('0.9') ||
      !siteAudit.faqCardBg.includes('0.35')
    ) {
      throw new Error(`Expected Light Mode muted glass palette (#FFFFFF/#F3EFE6/#111214/#FAF9F5 + frosted glass), got: ${JSON.stringify(siteAudit)}`);
    }
    if (!siteAudit.marqueeExists || siteAudit.miniSceneCount < 3 || siteAudit.hasSoloPronounInWebsite || !siteAudit.hasHomepageEmojis) {
      throw new Error(`Expected marquee ribbon, 3 mounted mini-scenes, emojis, and team voice: ${JSON.stringify(siteAudit)}`);
    }
    if (siteAudit.navWidth < 1300 || siteAudit.marginChips !== 0 || siteAudit.floatingPopups !== 4 || !siteAudit.stickyChapterExists) {
      throw new Error(`Expected wide stage (>=1300px), zero margin chips, 4 floating popups, and sticky chapter: ${JSON.stringify(siteAudit)}`);
    }
    if (siteAudit.startBtnBg !== 'rgb(17, 18, 20)') {
      throw new Error(`Expected Matte Ink Black #111214 Start Sharing button, got: ${siteAudit.startBtnBg}`);
    }
    if (siteAudit.coloredSafetyPills !== 0) {
      throw new Error(`Expected zero colored pills in Safety section, got: ${siteAudit.coloredSafetyPills}`);
    }
    if (
      siteAudit.serifCount !== 2 ||
      !siteAudit.bodyFont.includes('Plus Jakarta Sans') ||
      !siteAudit.serifFont.includes('Instrument Serif') ||
      !siteAudit.monoFont.includes('JetBrains Mono') ||
      siteAudit.hasGoogleSans
    ) {
      throw new Error(`Expected Plus Jakarta Sans, 2 Instrument Serif moments, JetBrains Mono, and zero Google Sans: ${JSON.stringify(siteAudit)}`);
    }
    if (
      siteAudit.hasEmOrEnDash ||
      siteAudit.hasLiteralArrow ||
      siteAudit.hasSingleTPinnPoint ||
      siteAudit.hasLeakedEmail ||
      siteAudit.hasPublicDiscordMention
    ) {
      throw new Error(`Banned em/en dash, arrow, typo, Discord text, or email leak found: ${JSON.stringify(siteAudit)}`);
    }
    if (!siteAudit.hasHeroFreeBadge || !siteAudit.hasScrollHairline || siteAudit.navLinks.length !== 3 || siteAudit.roadmapCols !== 3) {
      throw new Error(`Unexpected homepage structure counts: ${JSON.stringify(siteAudit)}`);
    }
    if (!siteAudit.founderSignoff.includes('Ankit Patra, Founder of PinnPointt')) {
      throw new Error(`Unexpected Founder signoff: ${siteAudit.founderSignoff}`);
    }

    const polishAudit = await pageWebsite.evaluate(() => {
      const storyRect = document.querySelector('#how-it-works')?.getBoundingClientRect();
      const nonChatText = [
        ...Array.from(document.querySelectorAll('h1, h2, h3, h4, button, [data-testid="hero-start-sharing"], [data-testid="hero-floating-popup"], [data-testid="marquee-ribbon"]')),
        document.querySelector('#roadmap'),
        document.querySelector('#faq'),
        document.querySelector('#developer-note'),
      ]
        .filter(Boolean)
        .map((el) => el?.textContent || '')
        .join(' ');
      const hasEmojiInUiControls = /\p{Extended_Pictographic}/u.test(nonChatText);
      const threatH3 = document.querySelector('#threat-sandbox h3') as HTMLElement | null;
      const threatH3Height = threatH3?.getBoundingClientRect().height || 0;
      const roadmapText = document.querySelector('#roadmap')?.textContent || '';
      const founderTransform = getComputedStyle(document.querySelector('[data-testid="founder-stationery-card"]')!).transform;
      const popups = Array.from(document.querySelectorAll('[data-testid="hero-floating-popup"]')).map((el) =>
        el.getBoundingClientRect()
      );
      const frames = Array.from(
        document.querySelectorAll('.aspect-\\[9\\/17\\], .aspect-\\[16\\/10\\]')
      ).map((el) => el.getBoundingClientRect());
      let popupOverlapsBezel = false;
      for (const p of popups) {
        for (const f of frames) {
          const overlaps =
            p.left < f.right + 12 &&
            p.right > f.left - 12 &&
            p.top < f.bottom + 12 &&
            p.bottom > f.top - 12;
          if (overlaps) popupOverlapsBezel = true;
        }
      }
      return {
        storyHeight: storyRect?.height || 0,
        hasEmojiInUiControls,
        threatH3Height,
        hasShortOpenSourceTitle: roadmapText.includes('Open source for everyone'),
        hasSingleLineThreatHeading: (threatH3?.textContent?.trim() || '') === 'Checking files before you save.' && threatH3Height <= 46,
        founderIsStraight: founderTransform === 'none',
        popupOverlapsBezel,
      };
    });
    if (
      polishAudit.hasEmojiInUiControls ||
      polishAudit.popupOverlapsBezel ||
      polishAudit.storyHeight > 950 ||
      !polishAudit.hasShortOpenSourceTitle ||
      !polishAudit.hasSingleLineThreatHeading ||
      !polishAudit.founderIsStraight
    ) {
      throw new Error(`Surgical polish cleanup check failed: ${JSON.stringify(polishAudit)}`);
    }
    console.log(`✓ Verified flagship Light Mode homepage (${siteAudit.h1}, width=${Math.round(siteAudit.navWidth)}px, storyH=${Math.round(polishAudit.storyHeight)}px, zero bezel overlap, zero non-chat emojis, straight banner, glass=${siteAudit.roadmapGlassFilter})`);

    // Test Interactive Hero Demo Buttons (Chat, 4K Video, Reaction Burst)
    const beforeBubbleText = await pageWebsite.$eval('[data-testid="hero-live-bubble"]', (el) => el.textContent || '').catch(() => '');
    await pageWebsite.click('[data-testid="demo-send-message"]');
    await pageWebsite.waitForFunction(
      (prev: string) => {
        const txt = document.querySelector('[data-testid="hero-live-bubble"]')?.textContent || '';
        return txt.length > 0 && txt !== prev;
      },
      { timeout: 3000 },
      beforeBubbleText
    );
    await pageWebsite.click('[data-testid="demo-send-video"]');
    await pageWebsite.waitForFunction(
      () => (document.querySelector('[data-testid="hero-video-percent"]')?.textContent || '').includes('100%'),
      { timeout: 3000 }
    );
    await pageWebsite.click('[data-testid="demo-react-burst"]');
    await pageWebsite.waitForSelector('[data-testid="hero-reaction-burst"]', { timeout: 2000 });
    console.log('✓ Verified Hero interactive chat, 4K video, and reaction burst demos.');

    // Test Comparison Chat Section
    await pageWebsite.waitForSelector('[data-testid="comparison-usual-card"]', { timeout: 2500 });
    await pageWebsite.waitForSelector('[data-testid="comparison-pinnpointt-card"]', { timeout: 2500 });
    await pageWebsite.click('[data-testid="comparison-copy-link"]');
    await pageWebsite.waitForFunction(
      () => (document.querySelector('[data-testid="comparison-copy-link"]')?.textContent || '').includes('Copied'),
      { timeout: 2000 }
    );
    console.log('✓ Verified Comparison Chat section and interactive link copy chip.');

    // Test Movement 2: Sticky 3-Step Product Story
    await pageWebsite.click('[data-story-beat="02"]');
    await pageWebsite.waitForSelector('[data-testid="story-visual-02"]', { timeout: 2500 });
    await pageWebsite.click('[data-story-beat="03"]');
    await pageWebsite.waitForSelector('[data-testid="story-visual-03"]', { timeout: 2500 });
    await pageWebsite.waitForSelector('[data-testid="gif-tab-poof"]', { timeout: 2000 });
    const beat03Text = await pageWebsite.$eval('[data-testid="story-visual-03"]', (el) => el.textContent || '');
    if (!beat03Text.includes('0 bytes stored')) {
      throw new Error(`Story Step 03 missing zero-trace dissolve state: ${beat03Text}`);
    }
    await pageWebsite.click('[data-story-beat="01"]');
    await pageWebsite.waitForSelector('[data-testid="story-visual-01"]', { timeout: 2500 });
    console.log('✓ Verified Sticky 3-Step Story progression & jump clicks (01 -> 02 -> 03).');

    await pageWebsite.evaluate(async () => {
      for (const id of ['#comparison', '#how-it-works', '#safety', '#roadmap', '#faq', '#developer-note']) {
        document.querySelector(id)?.scrollIntoView({ behavior: 'instant', block: 'center' });
        await new Promise((r) => setTimeout(r, 90));
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await new Promise((r) => setTimeout(r, 500));
    const hiddenHeadings = await pageWebsite.evaluate(() => {
      return Array.from(document.querySelectorAll('h1, h2')).filter(
        (h) => parseFloat(getComputedStyle(h).opacity || '1') < 0.99
      ).length;
    });
    if (hiddenHeadings > 0) {
      throw new Error(`Found ${hiddenHeadings} heading(s) stuck below opacity 1 after scroll!`);
    }
    console.log('✓ Verified zero stuck opacity: 0 headings across all sections.');

    try {
      await pageWebsite.screenshot({ path: path.join('C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb', 'website_flagship_light_1440p.png'), fullPage: true });
    } catch {}

    // Test Unboxed Interactive Dual-Layer X-Ray Privacy Lens & Tactile 4-Card File Deck
    await pageWebsite.waitForSelector('#xray-privacy-stage');
    await pageWebsite.evaluate(() => {
      document.querySelector('[data-testid="xray-track"]')?.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await new Promise((r) => setTimeout(r, 300));
    const trackBox = await pageWebsite.$eval('[data-testid="xray-track"]', (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    await pageWebsite.mouse.move(trackBox.left + trackBox.width * 0.25, trackBox.top + trackBox.height * 0.5, { steps: 5 });
    await new Promise((r) => setTimeout(r, 200));
    const cipherCheck = await pageWebsite.evaluate(() => {
      const lens = document.querySelector('[data-testid="xray-glass-lens"]') as HTMLElement | null;
      const cipherText = document.querySelector('[data-testid="xray-cipher-text"]')?.textContent || '';
      return {
        lensLeft: lens?.style.left || '',
        cipherText,
      };
    });
    if (!cipherCheck.lensLeft.includes('25') || !cipherCheck.cipherText.includes('9f#K2')) {
      throw new Error(`X-Ray Privacy Lens failed pointer tracking or cipher check: ${JSON.stringify(cipherCheck)}`);
    }
    console.log(`✓ Verified Dual-Layer X-Ray Privacy Lens (left=${cipherCheck.lensLeft}, cipher=${cipherCheck.cipherText}).`);

    await pageWebsite.waitForSelector('#threat-sandbox');
    const sandboxButtons = await pageWebsite.$$eval('.sandbox-btn', (els) => els.length);
    if (sandboxButtons !== 4) throw new Error(`Expected 4 horizontal file deck cards, got ${sandboxButtons}`);

    await pageWebsite.click('.sandbox-btn[data-sample="double-ext"]');
    await new Promise((r) => setTimeout(r, 450));
    const sandboxBadge = await pageWebsite.$eval('#sandbox-badge', (el) => el.textContent || '');
    if (!sandboxBadge.includes('disguised program')) {
      throw new Error(`Safety deck failed to flag double-extension: ${sandboxBadge}`);
    }
    try {
      await pageWebsite.screenshot({ path: path.join('C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb', 'website_flagship_xray_1440p.png') });
    } catch {}
    console.log('✓ Verified Tactile 4-Card File Deck scan & dash-free readout.');

    // Test Editorial Dark Mode Toggle & Full Token Palette
    await pageWebsite.evaluate(() => {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    });
    await pageWebsite.click('[data-testid="website-theme-toggle"]');
    await new Promise((r) => setTimeout(r, 650));
    const darkAudit = await pageWebsite.evaluate(() => ({
      hasDarkClass: document.documentElement.classList.contains('dark'),
      heroBg: getComputedStyle(document.body).backgroundColor,
      storyBg: getComputedStyle(document.querySelector('#how-it-works')!).backgroundColor,
      safetyBg: getComputedStyle(document.querySelector('#safety')!).backgroundColor,
      roadmapBg: getComputedStyle(document.querySelector('#roadmap')!).backgroundColor,
      founderBg: getComputedStyle(document.querySelector('[data-testid="founder-stationery-card"]')!).backgroundColor,
      startBtnBg: getComputedStyle(document.querySelector('[data-testid="hero-start-sharing"]')!).backgroundColor,
    }));
    if (
      !darkAudit.hasDarkClass ||
      darkAudit.heroBg !== 'rgb(14, 15, 18)' ||
      darkAudit.storyBg !== 'rgb(21, 23, 28)' ||
      darkAudit.safetyBg !== 'rgb(8, 9, 11)' ||
      darkAudit.roadmapBg !== 'rgb(19, 21, 27)' ||
      !darkAudit.founderBg.includes('0.85') ||
      darkAudit.startBtnBg !== 'rgb(245, 244, 240)'
    ) {
      throw new Error(`Editorial Dark Mode token verification failed: ${JSON.stringify(darkAudit)}`);
    }
    try {
      await pageWebsite.screenshot({ path: path.join('C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb', 'website_flagship_dark_1440p.png'), fullPage: true });
    } catch {}
    // Toggle back to Light Mode before testing Light Contact Modal
    await pageWebsite.click('[data-testid="website-theme-toggle"]');
    await new Promise((r) => setTimeout(r, 650));
    console.log('✓ Verified Editorial Dark Mode palette (#0E0F12/#15161A/#08090B/#121520/#191815) & toggle.');

    // Verify Private Discord Webhook Contact Form & 3/week Rate Limit
    console.log('Testing Private Discord Contact Modal & 3/week API relay...');
    await pageWebsite.click('button[data-open-modal="contact"]');
    await pageWebsite.waitForSelector('#pinnpointt-contact-form', { timeout: 5000 });
    await pageWebsite.waitForFunction(
      () => (document.querySelector('#contact-allowance-text')?.textContent || '').includes('3 of 3 messages left this week'),
      { timeout: 3000 }
    );

    const contactAudit = await pageWebsite.evaluate(() => {
      const modalText = document.querySelector('.modal-dialog')?.textContent || '';
      const modalHtml = document.querySelector('.modal-body')?.innerHTML || '';
      const activeTab = document.querySelector('.modal-tab.active') as HTMLElement | null;
      const submitBtn = document.querySelector('#btn-submit-contact') as HTMLElement | null;
      return {
        hasLeakedAt: modalHtml.toLowerCase().includes('gmail.com') || modalHtml.toLowerCase().includes('mailto:'),
        hasDashInModal: /[\u2013\u2014]/.test(modalText),
        hasCopyEmailBtn: document.querySelector('#btn-copy-email') !== null,
        hasTopicSelect: document.querySelector('#contact-category') !== null,
        hasOptionalName: document.querySelector('#contact-name') !== null,
        hasOptionalEmail: document.querySelector('#contact-reply-email') !== null,
        activeTabBorder: activeTab ? getComputedStyle(activeTab).borderBottomColor : '',
        submitBg: submitBtn ? getComputedStyle(submitBtn).backgroundColor : '',
      };
    });
    if (
      contactAudit.hasLeakedAt ||
      contactAudit.hasDashInModal ||
      contactAudit.hasCopyEmailBtn ||
      !contactAudit.hasTopicSelect ||
      !contactAudit.hasOptionalName ||
      !contactAudit.hasOptionalEmail ||
      contactAudit.activeTabBorder !== 'rgb(255, 79, 0)' ||
      contactAudit.submitBg !== 'rgb(17, 18, 20)'
    ) {
      throw new Error(`Contact modal privacy/dash/theme check failed: ${JSON.stringify(contactAudit)}`);
    }

    // 1. Short message validation (<10 chars)
    await pageWebsite.type('#contact-message', 'short');
    await pageWebsite.click('#btn-submit-contact');
    await pageWebsite.waitForFunction(
      () => (document.querySelector('#contact-feedback-box')?.textContent || '').includes('at least 10 characters'),
      { timeout: 3000 }
    );

    // 2. First valid submission (3 -> 2 remaining)
    await pageWebsite.evaluate(() => {
      (document.querySelector('#contact-message') as HTMLTextAreaElement).value = '';
    });
    await pageWebsite.type('#contact-name', 'Alex');
    await pageWebsite.type('#contact-reply-email', 'alex@example.com');
    await pageWebsite.type('#contact-message', 'Loving the X-Ray lens and Dark Mode contrast!');
    await pageWebsite.click('#btn-submit-contact');
    await pageWebsite.waitForFunction(
      () => (document.querySelector('#contact-feedback-box')?.textContent || '').includes('Message sent') &&
            (document.querySelector('#contact-allowance-text')?.textContent || '').includes('2 of 3 messages left this week'),
      { timeout: 5000 }
    );

    try {
      await pageWebsite.screenshot({ path: path.join('C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb', 'website_flagship_contact_1440p.png') });
    } catch {}

    // 3. Second & Third valid submissions (2 -> 1 -> 0 remaining)
    await pageWebsite.type('#contact-message', 'Second Discord relay message testing rolling window.');
    await pageWebsite.click('#btn-submit-contact');
    await pageWebsite.waitForFunction(
      () => (document.querySelector('#contact-allowance-text')?.textContent || '').includes('1 of 3 messages left this week'),
      { timeout: 5000 }
    );

    await pageWebsite.type('#contact-message', 'Third Discord relay message exhausting the weekly allowance.');
    await pageWebsite.click('#btn-submit-contact');
    await pageWebsite.waitForFunction(
      () => (document.querySelector('#contact-allowance-text')?.textContent || '').includes('0 of 3 messages left this week') &&
            (document.querySelector('#btn-submit-contact') as HTMLButtonElement | null)?.disabled === true,
      { timeout: 5000 }
    );

    // 4. Fourth API request directly checks HTTP 429 enforcement and zero email leakage in JSON
    const fourthAttempt = await pageWebsite.evaluate(async () => {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: 'General Feedback',
          message: 'Fourth test message that should be rate limited cleanly.',
          website: '',
        }),
      });
      const text = await res.text();
      return { status: res.status, text };
    });
    if (
      fourthAttempt.status !== 429 ||
      !fourthAttempt.text.includes('3 messages for this week') ||
      fourthAttempt.text.toLowerCase().includes('gmail')
    ) {
      throw new Error(`Expected 429 3/week rate limit without email leak, got: ${JSON.stringify(fourthAttempt)}`);
    }
    console.log('✓ Private Discord Contact relay verified: zero dashes, 3/week quota, and 429 limit.');

    await pageWebsite.click('button[data-tab-target="privacy"]');
    const privacyBodyText = await pageWebsite.$eval('.modal-body', (el) => el.textContent || '');
    if (
      /[\u2013\u2014]/.test(privacyBodyText) ||
      /discord|webrtc|dtls|opfs|nostr|stun|sha-256/i.test(privacyBodyText) ||
      !privacyBodyText.includes('Zero Cloud Storage') ||
      !privacyBodyText.includes('3-messages-per-week limit')
    ) {
      throw new Error('Privacy modal tab failed dash-zero, secrecy, or relay disclosure check');
    }

    await pageWebsite.click('button[data-tab-target="fair-usage"]');
    const fairUsageText = await pageWebsite.$eval('.modal-body', (el) => el.textContent || '');
    if (
      fairUsageText.includes('Strictly Enforced') ||
      /[\u2013\u2014]/.test(fairUsageText) ||
      /discord|websocket|webrtc|stun|opfs/i.test(fairUsageText) ||
      !fairUsageText.includes('3 messages per week')
    ) {
      throw new Error('Fair Usage tab failed dash-zero, secrecy, badge, or relay limit check');
    }

    await pageWebsite.click('button[data-tab-target="changelog"]');
    const siteChangelogText = await pageWebsite.$eval('.modal-body', (el) => el.textContent || '');
    const missingReleases = ['v0.8-beta', 'v0.7-beta', 'v0.6-beta', 'v0.5-beta', 'v0.4-beta', 'v0.3-beta', 'v0.2-beta', 'v0.1-beta']
      .filter((v) => !siteChangelogText.includes(v));
    if (
      missingReleases.length > 0 ||
      /[\u2013\u2014]/.test(siteChangelogText) ||
      /discord|webrtc|dtls|opfs|nostr|stun|sha-256|dataview|datachannel|websocket|view transitions/i.test(siteChangelogText)
    ) {
      throw new Error(`Changelog tab missing releases (${missingReleases.join(',')}) or exposed technical/dash text`);
    }
    console.log('✓ Privacy, Fair Usage, & complete v0.1-v0.8 Changelog tabs verified clean.');
    await pageWebsite.click('.modal-close-btn');
    await pageWebsite.waitForSelector('.modal-dialog', { hidden: true, timeout: 5000 });

    // Verify FAQ "Still have a question?" Send a note button opens Contact modal
    await pageWebsite.click('[data-testid="faq-send-note"]');
    await pageWebsite.waitForSelector('#pinnpointt-contact-form', { timeout: 3000 });
    await pageWebsite.click('.modal-close-btn');
    await pageWebsite.waitForSelector('.modal-dialog', { hidden: true, timeout: 5000 });
    console.log('✓ Verified FAQ balance card "Send a note" opens Contact modal.');

    // Test Narrow Mobile Viewport (390px) -> Lite Mode
    console.log('Testing narrow mobile viewport layout, Lite Mode & menu drawer (390px)...');
    await pageWebsite.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await pageWebsite.evaluate(() => window.scrollTo(0, 0));
    await new Promise((r) => setTimeout(r, 250));
    const mobileAudit = await pageWebsite.evaluate(() => {
      const toggle = document.querySelector('.nav-mobile-toggle') as HTMLElement;
      const toggleRect = toggle.getBoundingClientRect();
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const startHref = document.querySelector('[data-testid="hero-start-sharing"]')?.getAttribute('href') || '';
      const perfTier = document.querySelector('[data-performance-tier]')?.getAttribute('data-performance-tier') || '';
      const marginChips = document.querySelectorAll('[data-testid="hero-margin-chip"]').length;
      return {
        toggleVisible: getComputedStyle(toggle).display !== 'none',
        toggleFits: toggleRect.right <= window.innerWidth - 10,
        overflow,
        startHref,
        perfTier,
        marginChips,
      };
    });
    if (!mobileAudit.toggleVisible || !mobileAudit.toggleFits || mobileAudit.overflow || mobileAudit.startHref !== '/app' || mobileAudit.perfTier !== 'lite' || mobileAudit.marginChips !== 0) {
      throw new Error(`Mobile 390px Lite Mode layout check failed: ${JSON.stringify(mobileAudit)}`);
    }

    await pageWebsite.click('[data-testid="mobile-demo-send-video"]');
    await pageWebsite.waitForFunction(
      () => (document.querySelector('[data-testid="mobile-video-percent"]')?.textContent || '').includes('100%'),
      { timeout: 3000 }
    );
    await pageWebsite.click('[data-testid="mobile-lens-toggle"]');
    await new Promise((r) => setTimeout(r, 200));
    const lensToggleLabel = await pageWebsite.$eval('[data-testid="mobile-lens-toggle"]', (el) => el.textContent || '');
    if (!lensToggleLabel.includes('Toggle Encrypted View')) {
      throw new Error(`Mobile X-Ray Lens toggle failed: ${lensToggleLabel}`);
    }
    await pageWebsite.click('[data-testid="mobile-lens-toggle"]');
    await new Promise((r) => setTimeout(r, 250));
    await pageWebsite.evaluate(async () => {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await new Promise((r) => setTimeout(r, 150));

    try {
      await pageWebsite.screenshot({ path: path.join('C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb', 'website_flagship_390p.png'), fullPage: true });
    } catch {}

    await pageWebsite.click('.nav-mobile-toggle');
    await pageWebsite.waitForSelector('#site-nav-links', { timeout: 2000 });
    await pageWebsite.click('#site-nav-links a[href="#safety"]');
    await pageWebsite.waitForSelector('#site-nav-links', { hidden: true, timeout: 2000 });

    // Test smooth Start Sharing route glide from / -> /app
    await pageWebsite.evaluate(() => window.scrollTo(0, 0));
    await new Promise((r) => setTimeout(r, 150));
    await Promise.all([
      pageWebsite.waitForNavigation({ waitUntil: 'networkidle0', timeout: 8000 }),
      pageWebsite.click('[data-testid="hero-start-sharing"]'),
    ]);
    await pageWebsite.waitForSelector('.nav-title', { timeout: 5000 });
    if (websiteErrors.length > 0) {
      throw new Error(`Unexpected console/page errors on website -> /app transition: ${JSON.stringify(websiteErrors)}`);
    }
    console.log('✓ Mobile 390px Lite Mode, zero horizontal overflow, drawer, and smooth / -> /app glide verified.');

    await pageWebsite.close();
    await pageSender.bringToFront();

    // Check navbar and brand on web app (/app)
    const brandTitle = await pageSender.$eval('.nav-title', (el) => el.textContent?.trim());
    console.log(`✓ Found navbar brand: "${brandTitle}"`);
    if (brandTitle !== 'PinnPointt') throw new Error(`Unexpected brand title: ${brandTitle}`);

    // Check footer credit text
    const footerText = await pageSender.$eval('.footer-credit', (el) => el.textContent?.trim());
    console.log(`✓ Found footer credit: "${footerText}"`);
    if (!footerText?.includes('Developed by Ankit Patra for the community')) {
      throw new Error(`Footer credit missing expected text: ${footerText}`);
    }

    // Check version at the bottom matching package.json
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string };
    const expectedVersion = `v${pkg.version}`;
    const versionText = await pageSender.$eval('.footer-version', (el) => el.textContent?.trim());
    console.log(`✓ Found footer version tag: "${versionText}" (expected ${expectedVersion})`);
    if (versionText !== expectedVersion) {
      throw new Error(`Expected ${expectedVersion}, got: ${versionText}`);
    }

    // Test Privacy Policy & Changelog tabs from /app footer modal
    await pageSender.evaluate(() => {
      const contactBtn = Array.from(document.querySelectorAll('button.footer-link')).find(
        (b) => b.textContent?.trim() === 'Contact'
      ) as HTMLElement | undefined;
      contactBtn?.click();
    });
    await pageSender.waitForSelector('#pinnpointt-contact-form', { timeout: 5000 });
    await pageSender.click('button[data-tab-target="privacy"]');
    const privacyText = await pageSender.$eval('.modal-body', (el) => el.textContent || '');
    if (!privacyText.includes('Zero Cloud Storage')) {
      throw new Error('Privacy Policy modal missing Zero Cloud Storage term');
    }
    await pageSender.click('button[data-tab-target="changelog"]');
    const changelogText = await pageSender.$eval('.modal-body', (el) => el.textContent || '');
    if (!changelogText.includes(expectedVersion)) {
      throw new Error(`Changelog tab missing ${expectedVersion} section`);
    }
    await pageSender.click('.modal-close-btn');
    await pageSender.waitForSelector('.modal-dialog', { hidden: true, timeout: 5000 });
    console.log('✓ App footer Legal/Privacy/Changelog modal verified.');

    // Verify redesigned /app Pairing Lobby (Host a room | Join a room segmented control & inline validation)
    await pageSender.waitForSelector('[data-testid="lobby-tab-host"]', { timeout: 5000 });
    await pageSender.waitForSelector('[data-testid="lobby-tab-join"]', { timeout: 5000 });

    const appUiHygiene = await pageSender.evaluate(() => {
      const uiText = Array.from(document.querySelectorAll('h1, h2, h3, button, a, label'))
        .map((el) => el.textContent || '')
        .join(' ');
      return {
        hasUiEmoji: /\p{Extended_Pictographic}/u.test(uiText),
        hasEmOrEnDash: /[\u2013\u2014]/.test(document.body.innerText || ''),
        hasDiscord: document.body.innerText.toLowerCase().includes('discord'),
      };
    });
    if (appUiHygiene.hasUiEmoji || appUiHygiene.hasEmOrEnDash || appUiHygiene.hasDiscord) {
      throw new Error(`/app UI hygiene check failed: ${JSON.stringify(appUiHygiene)}`);
    }
    console.log('✓ Verified zero UI emojis, zero em/en dashes, and zero Discord mentions on /app.');

    // Verify inline form validation error on empty Join submit + Back to Host
    await pageSender.click('[data-testid="lobby-tab-join"]');
    await pageSender.waitForSelector('.btn-connect-room', { timeout: 2500 });
    await pageSender.click('.btn-connect-room');
    await pageSender.waitForSelector('[role="alert"]', { timeout: 2500 });
    console.log('✓ Verified accessible inline validation alert on empty Join submit.');

    // Verify Host a room QR frame & segmented room code tabs, and zero pre-queue clutter
    await pageSender.waitForSelector('.btn-scan-qr-inline', { timeout: 3000 });
    await pageSender.click('[data-testid="lobby-tab-host"]');
    await pageSender.waitForSelector('.room-code-display .digit', { timeout: 5000 });
    const hasPreQueueStrip = await pageSender.evaluate(() =>
      document.body.innerText.includes('Queue files early')
    );
    if (hasPreQueueStrip) {
      throw new Error('Expected pre-queue strip to be removed from Pairing Lobby');
    }
    console.log('✓ Verified Host a room QR frame, segmented room code tabs, and zero pre-queue clutter.');

    // Check theme toggle (Light / Dark mode continuity + circular View Transition button)
    const initialTheme = await pageSender.evaluate(() => document.documentElement.getAttribute('data-theme'));
    console.log(`Initial /app theme: ${initialTheme}`);
    await pageSender.click('.btn-theme-toggle');
    await new Promise((r) => setTimeout(r, 750));
    const toggledTheme = await pageSender.evaluate(() => document.documentElement.getAttribute('data-theme'));
    console.log(`✓ Theme toggled to: ${toggledTheme}`);
    if (toggledTheme === initialTheme) throw new Error(`Expected /app theme toggle to switch from ${initialTheme}`);
    await pageSender.setViewport({ width: 1440, height: 900 });
    await pageSender.screenshot({ path: path.join('C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb', 'app_lobby_light_1440p.png') });
    await pageSender.click('.btn-theme-toggle');
    await new Promise((r) => setTimeout(r, 750));

    // Host customizes username cleanly with focus on .username-input
    await pageSender.focus('.username-input');
    await pageSender.evaluate(() => {
      const inp = document.querySelector('.username-input') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inp, 'Alice-Architect');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.blur();
    });

    await pageSender.setViewport({ width: 1440, height: 900 });
    await pageSender.bringToFront();
    await pageSender.waitForFunction(
      () => {
        const digits = Array.from(document.querySelectorAll('.room-code-display .digit'));
        const text = digits.map((d) => d.textContent?.trim() || '').join('');
        return text.length === 6 && !text.includes('\u00B7');
      },
      { timeout: 10000, polling: 100 }
    );
    await new Promise((r) => setTimeout(r, 200));
    await pageSender.screenshot({ path: path.join('C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb', 'app_polish_pairing_desktop.png') });

    const artifactDir = 'C:\\Users\\pc\\.gemini\\antigravity\\brain\\56c6ee2d-d3ad-412d-92a3-f70040fe71eb';
    try {
      await pageSender.screenshot({ path: path.join(artifactDir, 'app_phase3_split_view_dropzone_1440p.png') });
    } catch {}

    const digits = await pageSender.$$eval('.room-code-display .digit', (els) =>
      els.map((el) => el.textContent?.trim() || '').join('')
    );
    console.log(`Host created room with 6-digit code: [${digits}]`);
    if (digits.length !== 6) {
      throw new Error(`Expected 6-digit room code, got: "${digits}"`);
    }

    // 5. Guest (Receiver) loads /app, sets username, switches to Join a room, pastes code into 6-slot input, connects
    console.log(`Step B: Guest joins room ${digits} with custom username...`);
    await pageReceiver.bringToFront();
    await pageReceiver.goto('http://127.0.0.1:5174/app', { waitUntil: 'domcontentloaded' });
    await pageReceiver.waitForSelector('.username-input', { timeout: 10000 });

    await new Promise((r) => setTimeout(r, 450));
    await pageReceiver.evaluate(() => {
      const modalBtn = document.querySelector('.onboarding-cta-btn') as HTMLElement | null;
      modalBtn?.click();
    });

    await pageReceiver.evaluate(() => {
      const inp = document.querySelector('.username-input') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inp, 'Bob-Builder');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('blur', { bubbles: true }));
    });

    await pageReceiver.click('[data-testid="lobby-tab-join"]');
    await pageReceiver.waitForSelector('[data-testid="join-code-slot-0"]', { timeout: 5000 });
    console.log(`Entering formatted code "${digits.slice(0, 3)} ${digits.slice(3)}" into 6-slot Join input...`);
    await pageReceiver.evaluate((code: string) => {
      const slot0 = document.querySelector('[data-testid="join-code-slot-0"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(slot0, code);
      slot0.dispatchEvent(new Event('input', { bubbles: true }));
    }, digits);

    console.log('Clicking Connect button...');
    await pageReceiver.click('.btn-connect-room');

    // 6. Verify WebRTC P2P connection established on both peers
    console.log('Step C: Waiting for WebRTC DataChannel connection and workspace...');
    await Promise.all([
      pageSender.waitForSelector('.status-dot.connected', { timeout: 20000 }),
      pageReceiver.waitForSelector('.status-dot.connected', { timeout: 20000 }),
    ]);
    console.log('P2P WebRTC RTCDataChannel connected successfully on both peers!');

    // Verify connected top workspace bar loaded & polish attributes
    await pageSender.bringToFront();
    await Promise.all([
      pageSender.waitForSelector('header .peer-name', { timeout: 5000 }),
      pageSender.waitForSelector('.stage-dropzone', { timeout: 5000 }),
    ]);
    const peerHeader = await pageSender.$eval('header .peer-name', (el) => el.textContent || '');
    console.log(`✓ Verified connected top bar peer: "${peerHeader.trim()}"`);

    const polishBarCheck = await pageSender.evaluate(() => {
      const soundBtn = document.querySelector('[data-testid="app-sound-toggle"]');
      const helpBtn = document.querySelector('[data-testid="app-help-trigger"]');
      const themeBtn = document.querySelector('[data-testid="app-theme-toggle"]');
      const dropEl = document.querySelector('.stage-dropzone') as HTMLElement | null;
      const dropText = dropEl?.textContent || '';
      const emptyStageText = document.querySelector('.empty-transfer-stage')?.textContent || '';
      return {
        soundTitle: soundBtn?.getAttribute('title') || '',
        soundAria: soundBtn?.getAttribute('aria-label') || '',
        helpTitle: helpBtn?.getAttribute('title') || '',
        helpAria: helpBtn?.getAttribute('aria-label') || '',
        themeTitle: themeBtn?.getAttribute('title') || '',
        themeAria: themeBtn?.getAttribute('aria-label') || '',
        dropCompactHeight: dropEl ? dropEl.getBoundingClientRect().height < 220 : false,
        hasDropCopy: dropText.includes('Drop files or folders here, or click to browse'),
        hasPasteHint: dropText.includes('Paste files or links directly'),
        hasEmptyStage:
          emptyStageText.includes('No files shared yet') &&
          emptyStageText.includes('Direct browser to browser'),
      };
    });
    if (
      !polishBarCheck.soundTitle ||
      !polishBarCheck.soundAria ||
      !polishBarCheck.helpTitle ||
      !polishBarCheck.helpAria ||
      !polishBarCheck.themeTitle ||
      !polishBarCheck.themeAria ||
      !polishBarCheck.dropCompactHeight ||
      !polishBarCheck.hasDropCopy ||
      !polishBarCheck.hasPasteHint ||
      !polishBarCheck.hasEmptyStage
    ) {
      throw new Error(`Polish header/dropzone check failed: ${JSON.stringify(polishBarCheck)}`);
    }

    // Verify "/" keyboard shortcut focuses chat composer (ui-ux-pro-max keyboard accessibility)
    await pageSender.keyboard.press('/');
    await new Promise((r) => setTimeout(r, 40));
    const chatFocused = await pageSender.evaluate(
      () => document.activeElement?.classList.contains('chat-input') || false
    );
    if (!chatFocused) {
      throw new Error('Keyboard shortcut "/" did not focus .chat-input');
    }
    await pageSender.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    // Verify responsive viewports (375px, 768px, 1024px, 1440px) have zero horizontal overflow & crisp mobile tabs
    for (const vp of [
      { width: 375, height: 667 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await pageSender.setViewport(vp);
      const vpCheck = await pageSender.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        headerFits: (document.querySelector('header')?.getBoundingClientRect().right || 0) <= window.innerWidth + 1,
      }));
      if (vpCheck.overflow || !vpCheck.headerFits) {
        throw new Error(`Viewport ${vp.width}x${vp.height} failed overflow check: ${JSON.stringify(vpCheck)}`);
      }
    }
    await pageSender.setViewport({ width: 375, height: 667 });
    const mobileFilesCheck = await pageSender.evaluate(() => {
      const drop = document.querySelector('.stage-dropzone') as HTMLElement | null;
      const mobileBar = document.querySelector('[data-testid="mobile-peer-bar"]') as HTMLElement | null;
      const mobilePeer = mobileBar?.querySelector('.mobile-peer-name') as HTMLElement | null;
      return {
        hasDrop: Boolean(drop && drop.getBoundingClientRect().height > 0),
        hasMobilePeerBar: Boolean(mobileBar && mobileBar.getBoundingClientRect().height > 0),
        mobileBarText: mobileBar?.textContent?.trim() || '',
        mobilePeerText: mobilePeer?.textContent?.trim() || '',
        mobilePeerTruncated: mobilePeer ? mobilePeer.scrollWidth > mobilePeer.clientWidth + 1 : true,
        mobileBarFits: Boolean(mobileBar && mobileBar.getBoundingClientRect().right <= window.innerWidth + 1),
      };
    });
    if (
      !mobileFilesCheck.hasDrop ||
      !mobileFilesCheck.hasMobilePeerBar ||
      !mobileFilesCheck.mobileBarText.includes('Connected to') ||
      !mobileFilesCheck.mobilePeerText.includes('Bob-Builder') ||
      mobileFilesCheck.mobilePeerTruncated ||
      !mobileFilesCheck.mobileBarFits
    ) {
      throw new Error(`Mobile Tab 1 (Files) / peer bar check failed: ${JSON.stringify(mobileFilesCheck)}`);
    }
    console.log(`✓ Verified 375px mobile peer strip: "${mobileFilesCheck.mobilePeerText}" (unclipped)`);

    // Switch to Chat tab on mobile to verify composer & Send button alignment
    await pageSender.evaluate(() => {
      (document.querySelector('.mobile-tab-btn[data-mobile-tab="chat"]') as HTMLElement | null)?.click();
    });
    await new Promise((r) => setTimeout(r, 150));
    const isSendBtnVisible = await pageSender.evaluate(() => {
      const btn = document.querySelector('.chat-send-btn') as HTMLElement | null;
      if (!btn) return false;
      const rect = btn.getBoundingClientRect();
      return rect.right <= window.innerWidth && rect.width > 0;
    });
    console.log(`✓ Verified Send button aligns within 375px mobile window without overflow: ${isSendBtnVisible}`);
    if (!isSendBtnVisible) throw new Error('Send button is out of window on mobile phone viewport!');
    await pageSender.evaluate(() => {
      (document.querySelector('.mobile-tab-btn[data-mobile-tab="transfers"]') as HTMLElement | null)?.click();
    });
    await pageSender.setViewport({ width: 1280, height: 800 });

    // Wait for username exchange handshake
    await pageSender.waitForFunction(
      () => document.querySelector('.peer-name')?.textContent === 'Bob-Builder',
      { timeout: 10000 }
    );
    await pageReceiver.waitForFunction(
      () => document.querySelector('.peer-name')?.textContent === 'Alice-Architect',
      { timeout: 10000 }
    );
    console.log('✓ Username exchange handshake verified: Alice-Architect <-> Bob-Builder');

    // 7. Test Real-time Chat
    console.log('Step D: Testing real-time chat...');
    // Verify IME-safe Enter & Shift+Enter inside chat composer
    await pageSender.evaluate(() => {
      const inp = document.querySelector('.chat-input') as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(inp, 'Draft IME line');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const imeEvt = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      Object.defineProperty(imeEvt, 'isComposing', { value: true });
      inp.dispatchEvent(imeEvt);
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    });
    await new Promise((r) => setTimeout(r, 150));
    const prematureSend = await pageReceiver.evaluate(() => document.body.textContent?.includes('Draft IME line') || false);
    if (prematureSend) {
      throw new Error('IME composing Enter or Shift+Enter prematurely sent chat message!');
    }

    // Alice sends chat message
    await pageSender.evaluate(() => {
      const inp = document.querySelector('.chat-input') as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(inp, 'Hello from host device');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const sendBtn = document.querySelector('.chat-send-btn') as HTMLElement;
      sendBtn?.click();
    });

    // Verify cobalt primary outgoing bubble (#2563EB = rgb(37, 99, 235)) with crisp white ink (#FFFFFF = rgb(255, 255, 255))
    await pageSender.waitForSelector('.chat-msg.mine .chat-bubble', { timeout: 3000 });
    const butterAudit = await pageSender.evaluate(() => {
      const b = document.querySelector('.chat-msg.mine .chat-bubble') as HTMLElement;
      const st = getComputedStyle(b);
      return { bg: st.backgroundColor, color: st.color };
    });
    if (!butterAudit.bg.includes('37, 99, 235') || !butterAudit.color.includes('255, 255, 255')) {
      throw new Error(`Expected cobalt #2563EB bubble with #FFFFFF ink, got ${JSON.stringify(butterAudit)}`);
    }
    console.log('✓ Verified IME-safe Enter, Shift+Enter newline, and cobalt primary outgoing bubble!');

    // Bob receives chat message
    await pageReceiver.waitForFunction(
      () => document.body.textContent?.includes('Hello from host device'),
      { timeout: 10000 }
    );
    console.log('✓ Bob received message from Alice!');

    // Bob replies
    await pageReceiver.evaluate(() => {
      const inp = document.querySelector('.chat-input') as HTMLInputElement;
      inp.value = 'Ready for direct payload transfer.';
      const sendBtn = document.querySelector('.chat-send-btn') as HTMLElement;
      sendBtn?.click();
    });

    // Alice receives reply
    await pageSender.waitForFunction(
      () => document.body.textContent?.includes('Ready for direct payload transfer.'),
      { timeout: 10000 }
    );
    console.log('✓ Alice received reply from Bob!');

    // Alice sends a link note to test URL auto-highlighting & copy note button
    await pageSender.evaluate(() => {
      const inp = document.querySelector('.chat-input') as HTMLInputElement;
      inp.value = 'Check notes at https://example.com/specs';
      const sendBtn = document.querySelector('.chat-send-btn') as HTMLElement;
      sendBtn?.click();
    });

    await pageReceiver.waitForFunction(
      () => document.querySelector('.chat-link') !== null,
      { timeout: 10000 }
    );
    const chipAudit = await pageSender.evaluate(() => {
      const linkCard = document.querySelector('.chat-msg.mine .chat-bubble a[aria-label="Open link in new tab"]')?.closest('.rounded-xl') as HTMLElement | null;
      const copyBtn = linkCard?.querySelector('button[aria-label="Copy link"]') as HTMLElement | null;
      const footerCopyBtn = document.querySelector('.chat-msg.mine .btn-copy-note') as HTMLElement | null;
      return {
        cardBg: linkCard ? getComputedStyle(linkCard).backgroundColor : '',
        copyBg: copyBtn ? getComputedStyle(copyBtn).backgroundColor : '',
        copyColor: copyBtn ? getComputedStyle(copyBtn).color : '',
        footerOpacityAtRest: footerCopyBtn ? getComputedStyle(footerCopyBtn).opacity : '',
      };
    });
    if (
      !chipAudit.cardBg.includes('255, 255, 255') ||
      !chipAudit.copyColor.includes('17, 18, 20') ||
      chipAudit.footerOpacityAtRest !== '0'
    ) {
      throw new Error(`Warm Butter link chip / quiet footer audit failed: ${JSON.stringify(chipAudit)}`);
    }
    console.log('✓ URL auto-highlighting, Dark Mode link chip contrast, and quiet bubble footer confirmed.');

    // Bob clicks copy button on the note
    await pageReceiver.evaluate(() => {
      const copyBtns = document.querySelectorAll('.btn-copy-note');
      const lastCopyBtn = copyBtns[copyBtns.length - 1] as HTMLElement;
      lastCopyBtn?.click();
    });

    await pageReceiver.waitForSelector('.pinnpointt-toast.visible', { timeout: 5000 });
    console.log('✓ Whisper glass toast confirmed on note copy.');

    try {
      await pageSender.screenshot({ path: path.join(artifactDir, 'app_phase4_live_notes_desktop_1440p.png') });
      await pageReceiver.screenshot({ path: path.join(artifactDir, 'app_phase4_whisper_toast.png') });
    } catch {}

    // 8. Test 10 MB File Streaming Transfer
    console.log('Step E: Alice selecting and sending 10 MB binary file...');
    const fileInput = await pageSender.$('input.file-hidden-input');
    if (!fileInput) throw new Error('File input not found');
    await fileInput.uploadFile(TEST_FILE_PATH);

    // Wait for in-feed file card to complete on both sides
    console.log('Monitoring 10 MB transfer stream...');
    const startTime = Date.now();

    await Promise.all([
      pageSender.waitForSelector('.feed-file-verified', { timeout: 60000 }),
      pageReceiver.waitForSelector('.feed-file-verified', { timeout: 60000 }),
    ]);

    const durationSec = (Date.now() - startTime) / 1000;
    const throughputMBps = (10 / durationSec).toFixed(2);
    console.log(`✓ Transfer completed in ${durationSec.toFixed(2)}s (${throughputMBps} MB/s)!`);

    // Verify Bob has the Download button and crisp uppercase file-type badge
    const downloadBtn = await pageReceiver.$('.feed-file-done button');
    if (!downloadBtn) {
      throw new Error('Receiver download button not found');
    }
    const typeBadgeText = await pageReceiver.$eval('.file-type-badge', (el) => el.textContent?.trim() || '');
    if (typeBadgeText !== 'BIN') {
      throw new Error(`Expected .file-type-badge "BIN", got "${typeBadgeText}"`);
    }
    console.log('✓ Receiver download button and BIN file-type badge confirmed ready in activity stream.');

    try {
      await pageSender.setViewport({ width: 1440, height: 900 });
      await pageSender.bringToFront();
      await pageSender.screenshot({ path: path.join(artifactDir, 'app_phase3_connected_workspace_sender.png') });
      await pageSender.click('.btn-theme-toggle');
      await new Promise((r) => setTimeout(r, 750));
      await pageSender.screenshot({ path: path.join(artifactDir, 'app_workspace_light_1440p.png') });
      await pageSender.click('.btn-theme-toggle');
      await new Promise((r) => setTimeout(r, 750));
      await pageReceiver.bringToFront();
      await pageReceiver.setViewport({ width: 1440, height: 900 });
      await pageReceiver.screenshot({ path: path.join(artifactDir, 'app_phase3_connected_workspace_receiver.png') });
      await pageReceiver.setViewport({ width: 375, height: 812, deviceScaleFactor: 2 });
      await pageReceiver.evaluate(() => {
        const transBtn = document.querySelectorAll('.mobile-tab-btn')[0] as HTMLElement;
        transBtn?.click();
      });
      await new Promise(r => setTimeout(r, 200));
      await pageReceiver.screenshot({ path: path.join(artifactDir, 'app_phase3_connected_workspace_mobile_375p.png') });
      await pageReceiver.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
      console.log('✓ Captured Phase 3 precision transfer card screenshots (desktop & mobile).');
    } catch (err) {
      console.warn('Screenshot capture error:', err);
    }

    // 9. Verify Demo UI Cleanup & Two-Lane Architecture Invariants
    console.log('Step F: Verifying demo UI cleanup, 2-tab mobile nav, and chat wrapping...');
    const uiCheck = await pageSender.evaluate(() => {
      const hasSharedFolderTab = Array.from(document.querySelectorAll('.workspace-tab-btn, .mobile-tab-btn')).some((el) =>
        el.textContent?.includes('Shared Folder')
      );
      const hasStripGps = document.body.textContent?.includes('Strip GPS') || false;
      const hasAutoClear = document.body.textContent?.includes('Auto-clear') || false;
      const hasEncryptedFooter = document.body.textContent?.includes('Encrypted Direct P2P') || false;
      const mobileLabels = Array.from(document.querySelectorAll('.mobile-tab-btn .mobile-tab-label')).map((el) => el.textContent?.trim());
      const bubble = document.querySelector('.chat-bubble-body') as HTMLElement | null;
      const bubbleStyle = bubble ? getComputedStyle(bubble) : null;
      return {
        hasSharedFolderTab,
        hasStripGps,
        hasAutoClear,
        hasEncryptedFooter,
        mobileLabels,
        wordBreak: bubbleStyle?.wordBreak || '',
        overflowWrap: bubbleStyle?.overflowWrap || '',
      };
    });

    if (uiCheck.hasSharedFolderTab || uiCheck.hasStripGps || uiCheck.hasAutoClear || uiCheck.hasEncryptedFooter) {
      throw new Error(`Removed UI clutter still present: ${JSON.stringify(uiCheck)}`);
    }
    if (uiCheck.mobileLabels.length !== 2 || !uiCheck.mobileLabels[0].startsWith('Files') || !uiCheck.mobileLabels[1].startsWith('Chat')) {
      throw new Error(`Expected 2 mobile tabs ['Files', 'Chat'], got ${JSON.stringify(uiCheck.mobileLabels)}`);
    }
    if (uiCheck.wordBreak !== 'normal' || uiCheck.overflowWrap !== 'break-word') {
      throw new Error(`Unexpected chat wrapping CSS: ${uiCheck.wordBreak} / ${uiCheck.overflowWrap}`);
    }
    console.log('✓ Demo UI cleanup, 2-tab mobile nav, and natural chat wrapping verified.');

    // 10. Test Instant Universal Clipboard Sync
    console.log('Step G: Testing Instant Universal Clipboard Sync...');

    // Alice dispatches clipboard sync event (simulating paste of a code snippet)
    await pageSender.evaluate(`
      (() => {
        const pasteEvt = new Event('paste', { bubbles: true });
        Object.defineProperty(pasteEvt, 'clipboardData', {
          value: {
            items: [],
            getData: function(format) {
              return format === 'text' ? 'const PINNPOINTT_SPEED = 1000;\\nexport default PINNPOINTT_SPEED;' : '';
            }
          }
        });
        window.dispatchEvent(pasteEvt);
      })()
    `);

    // Bob receives clipboard card
    await pageReceiver.waitForSelector('.clipboard-sync-card', { timeout: 10000 });
    const clipType = await pageReceiver.$eval('.clipboard-type-badge', (el) => el.textContent || '');
    if (!clipType.includes('CODE')) {
      throw new Error(`Expected CODE clipboard badge, got: ${clipType}`);
    }
    console.log('✓ Bob received code block via Instant Universal Clipboard.');

    // Bob clicks [Copy to Clipboard]
    await pageReceiver.bringToFront();
    await pageReceiver.click('.btn-copy-clipboard');
    await pageReceiver.waitForSelector('.pinnpointt-toast.visible', { timeout: 5000 });
    const toastMsg = await pageReceiver.$eval('.pinnpointt-toast', (el) => el.textContent || '');
    console.log(`✓ Toast confirmed on copy: "${toastMsg}"`);

    // 11. Test Concurrent Chat Delivery During Second Binary File Transfer (Control vs File Lane Isolation)
    console.log('Step H: Testing concurrent Live Notes chat during active binary file transfer...');
    await pageSender.bringToFront();
    const concurrentInput = await pageSender.$('input.file-hidden-input');
    if (!concurrentInput) throw new Error('File input not found for concurrent transfer test');
    await concurrentInput.uploadFile(TEST_FILE_PATH);

    const concurrentNote = `Concurrent check ${Date.now()} supercalifragilisticexpialidocious long-paragraph wrapping verification`;
    await pageSender.evaluate((txt) => {
      const inp = document.querySelector('.chat-input') as HTMLInputElement;
      inp.value = txt;
      const sendBtn = document.querySelector('.chat-send-btn') as HTMLElement;
      sendBtn?.click();
    }, concurrentNote);

    await pageReceiver.waitForFunction(
      (txt: string) => document.body.innerText.includes(txt),
      { timeout: 5000 },
      concurrentNote
    );
    console.log('✓ Live Notes message delivered cleanly while file lane active!');

    try {
      await Promise.all([
        pageSender.waitForFunction(() => document.querySelectorAll('.feed-file-verified').length >= 2, { polling: 200, timeout: 15000 }),
        pageReceiver.waitForFunction(() => document.querySelectorAll('.feed-file-verified').length >= 2, { polling: 200, timeout: 15000 }),
      ]);
    } catch (err) {
      const sDiag = await pageSender.evaluate(() => ({
        verified: document.querySelectorAll('.feed-file-verified').length,
        rows: document.querySelectorAll('.feed-file-row').length,
        fails: Array.from(document.querySelectorAll('.feed-file-done')).map((el) => el.textContent),
      }));
      const rDiag = await pageReceiver.evaluate(() => ({
        verified: document.querySelectorAll('.feed-file-verified').length,
        rows: document.querySelectorAll('.feed-file-row').length,
        fails: Array.from(document.querySelectorAll('.feed-file-done')).map((el) => el.textContent),
      }));
      throw new Error(`Second transfer check failed: sender=${JSON.stringify(sDiag)} receiver=${JSON.stringify(rDiag)} err=${String(err)}`);
    }
    console.log('✓ Second 10 MB binary file completed & verified with zero stalls.');

    // 12. Test Leave Room, New Room Re-Host, and Clean Re-Pairing (No SDP Race Conditions)
    console.log('Step I: Testing leave room, re-host, and rapid re-pairing...');
    await pageSender.bringToFront();
    await pageSender.click('.btn-leave-room');
    await pageSender.waitForSelector('.room-code-display .digit', { timeout: 10000 });
    await pageSender.waitForFunction(
      () => {
        const digits = Array.from(document.querySelectorAll('.room-code-display .digit'));
        const text = digits.map((d) => d.textContent?.trim() || '').join('');
        return text.length === 6 && !text.includes('\u00B7');
      },
      { timeout: 10000, polling: 100 }
    );
    const secondRoomDigits = await pageSender.$$eval('.room-code-display .digit', (els) =>
      els.map((el) => el.textContent?.trim() || '').join('')
    );

    await pageReceiver.bringToFront();
    // Dismiss disconnect recovery screen via "Enter another code" and pair with the fresh room
    await pageReceiver.waitForFunction(
      () => Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('Enter another code')),
      { timeout: 10000 }
    );
    await pageReceiver.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Enter another code')
      ) as HTMLElement | undefined;
      btn?.click();
    });
    await pageReceiver.waitForSelector('[data-testid="join-code-slot-0"]', { timeout: 5000 });
    await pageReceiver.evaluate((code: string) => {
      const slot0 = document.querySelector('[data-testid="join-code-slot-0"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(slot0, code);
      slot0.dispatchEvent(new Event('input', { bubbles: true }));
    }, secondRoomDigits);
    await pageReceiver.click('.btn-connect-room');

    await Promise.all([
      pageSender.waitForSelector('.status-dot.connected', { timeout: 20000 }),
      pageReceiver.waitForSelector('.status-dot.connected', { timeout: 20000 }),
    ]);
    console.log(`✓ Re-paired cleanly into new room [${secondRoomDigits}] with zero SDP state errors.`);

    console.log('\n======================================================');
    console.log('✓ ALL TESTS PASSED:');
    console.log('  1. Custom usernames successfully set & exchanged.');
    console.log('  2. Two-lane control + file DataChannel communication.');
    console.log('  3. 10 MB binary streaming with 100% SHA-256 verification.');
    console.log('  4. Concurrent Live Notes delivery during active binary transfer.');
    console.log('  5. Instant Universal Clipboard sync & copy confirmation.');
    console.log('  6. Clean desktop & 2-tab mobile UI with zero clutter.');
    console.log('======================================================\n');
  } finally {
    if (browser) await browser.close();
    await viteServer.close();
    wss.close();
    httpServer.close();
    if (fs.existsSync(TEST_FILE_PATH)) fs.unlinkSync(TEST_FILE_PATH);
    const vfsCleanup = path.resolve('test/vfs-sample.md');
    if (fs.existsSync(vfsCleanup)) {
      try { fs.unlinkSync(vfsCleanup); } catch {}
    }
    const imgCleanup = path.resolve('test/test-image.png');
    if (fs.existsSync(imgCleanup)) {
      try { fs.unlinkSync(imgCleanup); } catch {}
    }
    if (fs.existsSync(profileDir)) {
      try {
        fs.rmSync(profileDir, { recursive: true, force: true });
      } catch {}
    }
  }
}

run().catch((err) => {
  console.error('\nE2E TEST FAILED:', err);
  process.exit(1);
});
