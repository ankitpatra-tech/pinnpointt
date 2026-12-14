/**
 * PinnPointt Tabbed Legal, Changelog & Private Contact Modal
 *
 * Strictly zero hardcoded emails in client code:
 *   - Checks rolling 7-day remaining messages (3 max)
 *   - Forwards feedback through private server-side notification relay
 */

import {
  iconX,
  iconMail,
  iconCheck,
  iconShield,
  iconLock,
  iconHardDrive,
  iconRefresh,
  iconEye,
  iconAlertTriangle,
  iconAlertCircle,
  iconTerminal,
  iconWifi,
  iconShare,
} from './icons';

export type DocTab = 'privacy' | 'fair-usage' | 'disclaimer' | 'changelog' | 'contact';

function getApiBaseUrl(): string {
  const env = (
    import.meta as unknown as {
      env?: { VITE_API_URL?: string; VITE_SIGNAL_URL?: string; VITE_SIGNALING_URL?: string };
    }
  )?.env;
  const explicitApi = env?.VITE_API_URL?.trim();
  if (explicitApi) return explicitApi.replace(/\/+$/, '');

  const signalUrl = (env?.VITE_SIGNAL_URL || env?.VITE_SIGNALING_URL || '').trim();
  if (signalUrl && /^wss?:\/\//i.test(signalUrl)) {
    try {
      const parsed = new URL(signalUrl.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:'));
      return parsed.origin;
    } catch {
      // Fallback to same-origin
    }
  }
  return '';
}

const API_BASE_URL = getApiBaseUrl();

let activeOverlay: HTMLElement | null = null;
let activeKeydownHandler: ((e: KeyboardEvent) => void) | null = null;
let previousFocusedEl: HTMLElement | null = null;

interface ContactStatusResponse {
  remaining: number;
  limit: number;
  resetInDays?: number;
}

export function openDocModal(initialTab: DocTab = 'privacy'): void {
  if (activeOverlay) {
    switchTab(activeOverlay, initialTab);
    return;
  }

  previousFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  const dialog = document.createElement('div');
  dialog.className = 'modal-dialog';

  const header = document.createElement('div');
  header.className = 'modal-header';

  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'modal-tabs';
  tabsWrap.setAttribute('role', 'tablist');

  const tabsConfig: { id: DocTab; label: string }[] = [
    { id: 'privacy', label: 'Privacy Policy' },
    { id: 'fair-usage', label: 'Fair Usage' },
    { id: 'disclaimer', label: 'Disclaimer' },
    { id: 'changelog', label: 'Changelog' },
    { id: 'contact', label: 'Contact' },
  ];

  tabsConfig.forEach(({ id, label }) => {
    const tabBtn = document.createElement('button');
    tabBtn.className = `modal-tab ${id === initialTab ? 'active' : ''}`;
    tabBtn.type = 'button';
    tabBtn.setAttribute('role', 'tab');
    tabBtn.setAttribute('aria-selected', id === initialTab ? 'true' : 'false');
    tabBtn.textContent = label;
    tabBtn.setAttribute('data-tab-target', id);
    tabBtn.addEventListener('click', () => switchTab(overlay, id));
    tabsWrap.append(tabBtn);
  });

  const closeBtn = document.createElement('button');
  closeBtn.className = 'modal-close-btn';
  closeBtn.type = 'button';
  closeBtn.innerHTML = iconX({ size: 16 });
  closeBtn.title = 'Close (Esc)';
  closeBtn.setAttribute('aria-label', 'Close modal');
  closeBtn.addEventListener('click', () => closeModal());

  header.append(tabsWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';
  body.append(renderTabContent(initialTab));

  dialog.append(header, body);
  overlay.append(dialog);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  activeKeydownHandler = handleKeydown;
  window.addEventListener('keydown', handleKeydown);

  document.body.append(overlay);
  document.body.classList.add('modal-open');
  activeOverlay = overlay;
  const activeTabBtn = tabsWrap.querySelector<HTMLElement>('.modal-tab.active');
  (activeTabBtn || closeBtn).focus();
}

export function closeModal(): void {
  if (activeKeydownHandler) {
    window.removeEventListener('keydown', activeKeydownHandler);
    activeKeydownHandler = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
    document.body.classList.remove('modal-open');
  }
  if (previousFocusedEl && previousFocusedEl.isConnected) {
    previousFocusedEl.focus();
  }
  previousFocusedEl = null;
}

function switchTab(overlay: HTMLElement, tab: DocTab): void {
  const tabs = overlay.querySelectorAll('.modal-tab');
  tabs.forEach((t) => {
    const target = t.getAttribute('data-tab-target');
    const isActive = target === tab;
    t.classList.toggle('active', isActive);
    t.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  const body = overlay.querySelector('.modal-body');
  if (body) {
    body.innerHTML = '';
    body.append(renderTabContent(tab));
  }
}

function renderTabContent(tab: DocTab): HTMLElement {
  const container = document.createElement('div');
  container.className = 'modal-section fade-in';

  switch (tab) {
    case 'privacy':
      container.innerHTML = `
        <h3>Privacy Policy</h3>
        <p>PinnPointt is built so your files, photos, and messages stay strictly between the two browsers in your room, never saved on a server.</p>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconHardDrive({ size: 15 })}</span>
            <h4>1. Zero Cloud Storage &amp; Direct Device Link</h4>
          </div>
          <p>PinnPointt does not run file servers, cloud drives, or databases. When you share files or send messages, everything moves straight from your browser to the other person's browser. Closing your tab clears the room completely.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconLock({ size: 15 })}</span>
            <h4>2. Encrypted Direct Transfer &amp; Chat</h4>
          </div>
          <p>Every room connects two browsers directly using encrypted browser-to-browser connections. Outside networks, internet providers, and our pairing helper cannot read the files or messages you send.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconRefresh({ size: 15 })}</span>
            <h4>3. Temporary Room Pairing Only</h4>
          </div>
          <p>When you open a room, a lightweight pairing helper introduces your two devices so they can link directly. <strong>No file contents, filenames, or chat messages pass through that pairing helper.</strong> Temporary room entries clear automatically as soon as you disconnect.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconMail({ size: 15 })}</span>
            <h4>4. Private Feedback Form &amp; Anti-Spam Counter</h4>
          </div>
          <p>When you send a note in the Contact tab, your message goes through a private server relay straight to our team without exposing any personal inbox. Name and reply email fields are optional. We do not save contact histories or store your raw address; only an anonymous one-way spam counter stays temporarily in memory for 7 days to enforce the 3-messages-per-week limit.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconCheck({ size: 15 })}</span>
            <h4>5. On-Device Safety Checks &amp; Direct Saving</h4>
          </div>
          <p>Large videos and archives stream directly to your device storage instead of piling up in memory. Incoming filenames are checked locally right inside your browser for disguised double extensions or risky scripts before saving, and received files are checked intact before you download them.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconEye({ size: 15 })}</span>
            <h4>6. Zero Trackers, Zero Ad Pixels &amp; Local Settings</h4>
          </div>
          <p>PinnPointt uses zero third-party analytics trackers, zero ad pixels, and zero tracking cookies. Only your display name, onboarding dismissal, and Light or Dark theme choice stay locally in your browser.</p>
        </div>
      `;
      break;

    case 'fair-usage':
      container.innerHTML = `
        <h3>Fair Usage Policy</h3>
        <p>PinnPointt is a free, independent browser-to-browser tool built for everyday file sharing, creative workflows, and private conversations between people you trust.</p>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconCheck({ size: 15 })}</span>
            <h4>Permitted Everyday Use</h4>
          </div>
          <p>You can use PinnPointt freely for personal photo and 4K video transfers, moving documents across your own devices, sharing study notes, sending quick links, and collaborating directly with friends or teammates.</p>
        </div>

        <div class="policy-card prohibited-activities-card">
          <div class="policy-card-header">
            <span class="policy-icon warning">${iconAlertTriangle({ size: 15 })}</span>
            <h4>Prohibited Activities</h4>
          </div>
          <p class="prohibited-intro">Please keep PinnPointt safe for everyone. Do not use it to send, share, or assist with any harmful or unlawful activity:</p>
          <div class="prohibited-grid">
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Malware &amp; Exploits</strong></div>
              <p>Viruses, ransomware, spyware, keyloggers, or disguised scripts meant to harm or access someone else's device.</p>
            </div>
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Abusive or Illegal Content</strong></div>
              <p>Any exploitative material, nonconsensual imagery, harassment, or content prohibited under applicable law.</p>
            </div>
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Stolen Data &amp; Piracy</strong></div>
              <p>Leaked personal records, stolen credentials, or unauthorized distributions of copyrighted software or media.</p>
            </div>
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Pairing &amp; Contact Spam</strong></div>
              <p>Automated scripts, flood traffic, or abusive bots overloading room creation or the Contact form.</p>
            </div>
          </div>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconShield({ size: 15 })}</span>
            <h4>Shared Limits &amp; User Responsibility</h4>
          </div>
          <p>To keep this free tool fast without logins, Contact submissions are limited to 3 messages per week per network, and abusive room-creation spikes may be slowed automatically. Because PinnPointt never reads or stores what you send, only you and your recipient are responsible for the files and messages you share.</p>
        </div>
      `;
      break;

    case 'disclaimer':
      container.innerHTML = `
        <h3>Legal Disclaimer</h3>
        <p>Please review the terms below before using PinnPointt.</p>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconShield({ size: 15 })}</span>
            <h4>Neutral Direct Tool</h4>
          </div>
          <p>PinnPointt acts purely as a direct browser-to-browser connection tool. We do not host, store, inspect, curate, or have access to any transferred files or messages.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconTerminal({ size: 15 })}</span>
            <h4>"AS IS" Software Provision</h4>
          </div>
          <p>PinnPointt is provided free of charge on an "AS IS" and "AS AVAILABLE" basis without warranties of any kind, express or implied, including fitness for a particular purpose.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconAlertTriangle({ size: 15 })}</span>
            <h4>Limitation of Liability</h4>
          </div>
          <p>To the maximum extent permitted by law, founder Ankit Patra and the PinnPointt team disclaim liability for any direct, indirect, incidental, or consequential damages arising from direct transfers, network drops, or user shared files.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconWifi({ size: 15 })}</span>
            <h4>Network &amp; Firewall Conditions</h4>
          </div>
          <p>Direct browser links work best across everyday home, mobile, and office connections. Very strict corporate VPNs, privacy shields, or tightly locked firewalls may block direct device-to-device connections unless both screens share the same Wi-Fi or hotspot.</p>
        </div>
      `;
      break;

    case 'changelog':
      container.innerHTML = `
        <h3>Changelog</h3>
        <p>Release notes from v1.0.2 back through our public beta builds.</p>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.0.2</span>
            <span class="changelog-date">Security Audit Hardening, Server Stability &amp; Streaming Fixes</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Signaling Server &amp; Rate-Limit Hardening:</strong> Fixed a signaling startup compile error, added server TypeScript checking to CI, gated TURN credentials behind active 2-peer rooms, enforced server-side relay bandwidth quotas, and switched IP rate limiting to trusted-proxy + HMAC-SHA256 hashing.</li>
            <li><strong>WebRTC &amp; Relay Cryptography:</strong> Bound built-in E2E WebSocket relay keys with ECDH + HKDF-SHA256 per room, encrypted serverless Nostr signaling payloads with room passphrases, and added graceful WS relay fallback when custom TURN relays fail.</li>
            <li><strong>Zero-Stall Streaming &amp; OPFS Cleanup:</strong> Added metadata acknowledgment and deeper out-of-order frame buffering across unordered DataChannels, plus automatic startup cleanup of orphaned OPFS temporary files.</li>
            <li><strong>Strict CSP, Input Bounds &amp; Modal Accessibility:</strong> Removed inline script allowances from Content Security Policy, added receiver-side 3 MB public relay enforcement, sanitized incoming chat/display names, improved JPEG EXIF marker stripping, and added keyboard focus traps across modals.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.0.1</span>
            <span class="changelog-date">Video Save Fix, Transfer Reliability &amp; Security Hardening</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Large Video &amp; Media Save Fix:</strong> Fixed a bug where large videos over 50 MB appeared as saved before download completed. Finished transfers now keep a Save button and proper media file types on desktop and mobile.</li>
            <li><strong>Folder Drops, Queuing &amp; Relay Polish:</strong> Added recursive folder drop support, automatic queuing for mid-transfer file drops, cleaner pause/resume recovery, and accurate custom relay vs. direct connection badges.</li>
            <li><strong>Mobile Layout, Accessibility &amp; PWA Fixes:</strong> Fixed mobile room scrolling, keyboard modal focus and tab navigation, QR camera cleanup, offline service worker caching, and browser navigation guards during active transfers.</li>
            <li><strong>Security &amp; Safety Hardening:</strong> Added spoofed filename detection and sanitization, strict incoming transfer size bounds, safe in-memory preview URLs, server rate limiting, and tightened browser security headers.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.0.0</span>
            <span class="changelog-date">Community Open-Source Edition · Smart Relay Guard &amp; BYO-Relay</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Smart Direct vs. Relayed Detection:</strong> Inspects active ICE candidate pairs so direct local transfers run uncapped while public relayed transfers stay free forever with a 3 MB file guard and unrestricted chat &amp; clipboard sync.</li>
            <li><strong>Bring-Your-Own-Relay (Settings):</strong> Added browser-local custom TURN / Metered Open Relay settings to lift the 3 MB relayed file cap cleanly.</li>
            <li><strong>Open-Source v1.0.0 Release:</strong> Shipped MIT License, multi-stage Docker self-hosting, and connection retry controls.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.8-beta</span>
            <span class="changelog-date">Build v0.8.0-beta · Homepage Refresh &amp; Privacy Polish</span>
          </div>
          <ul class="changelog-list">
            <li><strong>New Interactive Comparison &amp; Playful Hero Demo:</strong> Added the side-by-side chat comparison section, live chat typing bubbles, video demo trigger, reaction burst, and floating desktop cards.</li>
            <li><strong>Smooth Light &amp; Dark Theme Polish:</strong> Refined theme switching with a clean circular reveal, adaptive light and dark tab icon, balanced FAQ contact card, and updated milestone cards.</li>
            <li><strong>Private Feedback Relay &amp; Policy Updates:</strong> Updated the in-app Contact form with weekly spam protection, expanded Privacy and Fair Usage notes in plain language, and fixed narrow mobile menu spacing.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.7-beta</span>
            <span class="changelog-date">Widescreen Layout &amp; Interactive Privacy Tour</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Widescreen Editorial Redesign:</strong> Widened desktop sections, introduced serif display headlines, and cleaned up visual clutter across the landing page.</li>
            <li><strong>Interactive Privacy Lens &amp; Safety Previews:</strong> Added the draggable privacy lens slider and four sample files to preview local warning checks before saving.</li>
            <li><strong>Heading Visibility &amp; Scroll Fixes:</strong> Fixed an issue where fast scrolling could leave some section headings hidden off-screen.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.6-beta</span>
            <span class="changelog-date">Chat &amp; Large File Stability Update</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Live Chat Stay-Responsive Fix:</strong> Separated chat delivery from big file sending so messages arrive immediately even while transferring multi-gigabyte videos.</li>
            <li><strong>Reliable Pairing &amp; Connection Diagnostics:</strong> Fixed stalls during initial phone-to-laptop room connection and added clearer status feedback.</li>
            <li><strong>Large File Memory Fix:</strong> Improved direct-to-disk saving so huge files do not freeze or crash mobile browser tabs.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.5-beta</span>
            <span class="changelog-date">Studio Workspace &amp; Safety Warnings</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Clean 2-Column Workspace:</strong> Organized the connected room into a clear files area beside the live notes feed with a simpler two-tab mobile view.</li>
            <li><strong>Suspicious File Checks:</strong> Added local warnings for disguised double extensions and executable scripts before saving downloaded files.</li>
            <li><strong>Mobile Cache Refresh Fix:</strong> Fixed an issue where phones sometimes loaded older app screens after an update.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.4-beta</span>
            <span class="changelog-date">QR Pairing &amp; Clipboard Sharing</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Built-In Camera QR Scanner:</strong> Added point-and-scan room joining alongside the 6-character code input.</li>
            <li><strong>One-Tap Clipboard Sync &amp; Link Previews:</strong> Made URLs clickable in chat and added quick copy-to-clipboard with confirmation feedback.</li>
            <li><strong>Connection Drop Recovery:</strong> Fixed layout overlapping on smaller phone screens and improved reconnect handling.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.3-beta</span>
            <span class="changelog-date">Unlimited File Sizes &amp; Speed Gauge</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Smooth Progress &amp; Speed Display:</strong> Added live transfer speed, remaining time estimates, and pause/cancel controls for outgoing and incoming files.</li>
            <li><strong>Zero-Trace Tab Exit:</strong> Ensured closing the browser tab clears room sessions and buffered items immediately.</li>
            <li><strong>Multi-File Queue Fix:</strong> Fixed progress bar flickering when dropping several photos and videos together.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.2-beta</span>
            <span class="changelog-date">Live Room Chat &amp; Device Nicknames</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Live Browser Chat:</strong> Added real-time text messaging inside every shared room alongside file drops.</li>
            <li><strong>Editable Device Names &amp; Sound Cues:</strong> Added customizable nicknames shown on both screens and subtle opt-in notification sounds.</li>
            <li><strong>Message Wrapping Bug Fix:</strong> Fixed long links stretching mobile chat bubbles horizontally.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.1-beta</span>
            <span class="changelog-date">First Public Beta Launch</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Initial Direct File Sharing:</strong> Launched instant room creation and direct phone-to-computer file transfers with no login required.</li>
            <li><strong>Pre-Queue Support:</strong> Added the ability to pick files while waiting for your second device to join the room.</li>
            <li><strong>Early Layout Bug Fixes:</strong> Smoothed dark and light contrast on desktop and mobile browsers.</li>
          </ul>
        </div>
      `;
      break;

    case 'contact': {
      const formWrap = document.createElement('div');
      formWrap.className = 'contact-form-wrap';

      formWrap.innerHTML = `
        <div class="contact-header">
          <h3 class="contact-title">Send a note</h3>
          <p class="contact-subtitle">
            Spotted a bug, have a feature idea, or want to share feedback? Drop it here and it goes straight to the team.
          </p>
        </div>

        <div class="contact-card">
          <form id="pinnpointt-contact-form" class="contact-form" novalidate>
            <input
              type="text"
              name="website"
              id="contact-website-hp"
              class="hp-website-field"
              tabindex="-1"
              autocomplete="off"
              aria-hidden="true"
            />

            <div class="form-group">
              <label class="form-label" for="contact-category">Topic</label>
              <div class="form-select-wrapper">
                <select id="contact-category" class="form-select">
                  <option value="Bug Report">Bug Report</option>
                  <option value="Feature Idea">Feature Idea</option>
                  <option value="General Feedback">General Feedback</option>
                  <option value="Security Note">Security Note</option>
                </select>
              </div>
            </div>

            <div class="contact-grid-row">
              <div class="form-group">
                <label class="form-label" for="contact-name">
                  Your Name <span class="form-label-optional">(optional)</span>
                </label>
                <input
                  id="contact-name"
                  class="form-input"
                  type="text"
                  maxlength="80"
                  placeholder="Optional"
                  autocomplete="name"
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="contact-reply-email">
                  Reply Email <span class="form-label-optional">(only if you want a reply)</span>
                </label>
                <input
                  id="contact-reply-email"
                  class="form-input"
                  type="email"
                  maxlength="120"
                  placeholder="Optional"
                  autocomplete="email"
                />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="contact-message">Message</label>
              <textarea
                id="contact-message"
                class="form-textarea"
                rows="4"
                placeholder="Tell us what happened or what we can improve..."
                required
                minlength="10"
                maxlength="2000"
              ></textarea>
            </div>

            <div id="contact-feedback-box" class="contact-feedback-box" style="display: none;"></div>

            <div class="contact-footer-row">
              <span class="contact-allowance-text" id="contact-allowance-text">3 of 3 messages left this week</span>
              <button type="submit" class="btn-contact-submit" id="btn-submit-contact">
                ${iconMail({ size: 15 })} <span>Send Message</span>
              </button>
            </div>
          </form>
        </div>
      `;

      setTimeout(() => {
        const form = formWrap.querySelector('#pinnpointt-contact-form') as HTMLFormElement | null;
        if (!form) return;

        const topicEl = form.querySelector('#contact-category') as HTMLSelectElement;
        const nameEl = form.querySelector('#contact-name') as HTMLInputElement;
        const emailEl = form.querySelector('#contact-reply-email') as HTMLInputElement;
        const messageEl = form.querySelector('#contact-message') as HTMLTextAreaElement;
        const hpEl = form.querySelector('#contact-website-hp') as HTMLInputElement;
        const submitBtn = form.querySelector('#btn-submit-contact') as HTMLButtonElement;
        const allowanceEl = form.querySelector('#contact-allowance-text') as HTMLElement;
        const feedbackBox = form.querySelector('#contact-feedback-box') as HTMLElement;

        const applyRemainingState = (remaining: number, limit = 3) => {
          if (remaining <= 0) {
            allowanceEl.textContent = `0 of ${limit} messages left this week`;
            allowanceEl.classList.add('is-exhausted');
            submitBtn.disabled = true;
            topicEl.disabled = true;
            nameEl.disabled = true;
            emailEl.disabled = true;
            messageEl.disabled = true;
          } else {
            allowanceEl.textContent = `${remaining} of ${limit} messages left this week`;
            allowanceEl.classList.remove('is-exhausted');
          }
        };

        const showFeedback = (kind: 'success' | 'error', text: string) => {
          feedbackBox.style.display = 'flex';
          feedbackBox.className = `contact-feedback-box is-${kind}`;
          feedbackBox.innerHTML = `${
            kind === 'success' ? iconCheck({ size: 15 }) : iconAlertCircle({ size: 15 })
          } <span></span>`;
          const span = feedbackBox.querySelector('span');
          if (span) span.textContent = text;
        };

        void fetch(`${API_BASE_URL}/api/contact/status`, { cache: 'no-store' })
          .then((res) => (res.ok ? (res.json() as Promise<ContactStatusResponse>) : null))
          .then((status) => {
            if (!formWrap.isConnected) return;
            if (status && typeof status.remaining === 'number') {
              applyRemainingState(status.remaining, status.limit || 3);
              if (status.remaining <= 0) {
                showFeedback(
                  'error',
                  'You have reached the limit of 3 messages for this week. Please check back in a few days.',
                );
              }
            }
          })
          .catch(() => {});

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          feedbackBox.style.display = 'none';

          const message = messageEl.value.trim();
          const replyEmail = emailEl.value.trim();
          if (message.length < 10) {
            showFeedback('error', 'Please enter a message of at least 10 characters.');
            messageEl.focus();
            return;
          }
          if (replyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(replyEmail)) {
            showFeedback('error', 'Please enter a valid email address or leave it blank.');
            emailEl.focus();
            return;
          }

          submitBtn.disabled = true;
          const originalHtml = submitBtn.innerHTML;
          submitBtn.textContent = 'Sending...';

          try {
            const res = await fetch(`${API_BASE_URL}/api/contact`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                topic: topicEl.value,
                name: nameEl.value.trim(),
                replyEmail,
                message,
                website: hpEl.value,
              }),
            });

            const data = (await res.json().catch(() => ({}))) as {
              ok?: boolean;
              error?: string;
              remaining?: number;
              limit?: number;
            };

            if (!res.ok) {
              if (typeof data.remaining === 'number') {
                applyRemainingState(data.remaining, data.limit || 3);
              } else {
                submitBtn.disabled = false;
              }
              submitBtn.innerHTML = originalHtml;
              showFeedback(
                'error',
                data.error || 'Could not send your message right now. Please try again later.',
              );
              return;
            }

            form.reset();
            submitBtn.innerHTML = originalHtml;
            const rem = typeof data.remaining === 'number' ? data.remaining : 2;
            applyRemainingState(rem, data.limit || 3);
            if (rem > 0) {
              submitBtn.disabled = false;
            }
            showFeedback('success', 'Message sent. Thanks for helping improve PinnPointt!');
          } catch {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalHtml;
            showFeedback('error', 'Unable to reach the server. Please check your connection and try again.');
          }
        });
      }, 0);

      container.append(formWrap);
      break;
    }
  }

  return container;
}
