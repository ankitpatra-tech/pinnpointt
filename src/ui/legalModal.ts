/**
 * PinnPointt Tabbed Legal, Changelog & Private Contact Modal
 *
 * Strictly zero hardcoded emails in client code:
 *   - GET /api/contact/status checks rolling 7-day remaining messages (3 max)
 *   - POST /api/contact forwards feedback to server-side Discord webhook proxy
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

let activeOverlay: HTMLElement | null = null;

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
      window.removeEventListener('keydown', handleKeydown);
      closeModal();
    }
  };
  window.addEventListener('keydown', handleKeydown);

  document.body.append(overlay);
  document.body.classList.add('modal-open');
  activeOverlay = overlay;
}

export function closeModal(): void {
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
    document.body.classList.remove('modal-open');
  }
}

function switchTab(overlay: HTMLElement, tab: DocTab): void {
  const tabs = overlay.querySelectorAll('.modal-tab');
  tabs.forEach((t) => {
    const target = t.getAttribute('data-tab-target');
    t.classList.toggle('active', target === tab);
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
        <p>PinnPointt is built so your files, photos, and messages stay strictly between the two browsers in your room, never stored on a server.</p>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconHardDrive({ size: 15 })}</span>
            <h4>1. Zero Cloud Storage &amp; Direct Device Link</h4>
          </div>
          <p>PinnPointt does not operate file servers, cloud drives, or databases. When you drop files or send messages, bytes stream straight from your browser to the other person's browser over WebRTC. Closing your tab erases the room and memory buffers immediately.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconLock({ size: 15 })}</span>
            <h4>2. End-to-End Transport Encryption (DTLS / SRTP)</h4>
          </div>
          <p>Every peer-to-peer connection uses WebRTC native DTLS transport encryption. Public Wi-Fi networks, ISPs, and the pairing server cannot read your file contents or live chat notes while they travel between devices.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconRefresh({ size: 15 })}</span>
            <h4>3. Ephemeral Signaling &amp; Public STUN Discovery</h4>
          </div>
          <p>Opening a room uses a lightweight ephemeral WebSocket signaling relay (with decentralized Nostr fallback and public STUN discovery via Google and Cloudflare) purely to help your two browsers find a direct path. <strong>No file bytes, filenames, or chat messages ever pass through signaling or STUN.</strong> Rooms clear automatically when either peer leaves or goes inactive.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconMail({ size: 15 })}</span>
            <h4>4. Private Contact Relay &amp; Anti-Spam IP Hashing</h4>
          </div>
          <p>When you send feedback using the Contact tab (<code>POST /api/contact</code>), your note is forwarded directly through our server proxy to the creator's private Discord alerts. Your name and reply email are completely optional. We do not log contact histories or store your raw IP address; only a one-way SHA-256 hash of your IP address is held temporarily in memory for 7 days solely to enforce the 3-messages-per-week anti-spam limit.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconCheck({ size: 15 })}</span>
            <h4>5. Local OPFS Streaming, Safety Checks &amp; Integrity</h4>
          </div>
          <p>Large videos and archives stream directly to your browser's local Origin Private File System (OPFS) without cloud buffering. Incoming filenames are inspected locally on your device for disguised double extensions and executable scripts before saving, and transfers are verified using SHA-256 checksums.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconEye({ size: 15 })}</span>
            <h4>6. Zero Trackers, Zero Ad Pixels &amp; Browser Preferences</h4>
          </div>
          <p>PinnPointt uses zero third-party analytics trackers, zero advertising scripts, and zero tracking cookies. Only your display name, onboarding dismissal, and Light or Dark theme setting (<code>pinnpointt-theme</code>) stay locally inside your browser storage.</p>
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
          <p>You can use PinnPointt as much as you want for personal photo and 4K video transfers, moving documents across your own devices, sharing study notes, sending quick links, and collaborating directly with friends or teammates.</p>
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
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Signaling &amp; Contact Spam</strong></div>
              <p>Automated scripts, flood traffic, or abusive bots hitting the WebSocket pairing server or Discord feedback proxy.</p>
            </div>
          </div>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconShield({ size: 15 })}</span>
            <h4>Shared Relay Limits &amp; User Responsibility</h4>
          </div>
          <p>To keep this free tool fast without logins, Contact submissions are limited to 3 messages per week per network, and abusive room-creation spikes may be throttled automatically. Because PinnPointt never reads or stores what you send, only you and your recipient are responsible for the files and messages you share.</p>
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
            <h4>Neutral Peer Conduit</h4>
          </div>
          <p>PinnPointt acts purely as a technical conduit enabling direct browser to browser transfers. We do not host, store, inspect, curate, or have access to transferred files or messages.</p>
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
          <p>To the maximum extent permitted by law, Ankit Patra and contributors disclaim liability for any direct, indirect, incidental, or consequential damages arising from peer transfers, network drops, or user shared payloads.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconWifi({ size: 15 })}</span>
            <h4>Direct Network Traversal</h4>
          </div>
          <p>Connections use free public STUN discovery without centralized file relays. Restrictive VPNs, browser shields, or symmetric NAT firewalls may prevent direct peer links unless both devices share local WiFi or a hotspot.</p>
        </div>
      `;
      break;

    case 'changelog':
      container.innerHTML = `
        <h3>Changelog</h3>
        <p>Recent engineering and interface updates for PinnPointt.</p>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.8-beta</span>
            <span class="changelog-date">Build v0.8.0-beta · Authentic Release &amp; Privacy Update</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Human Voice &amp; Warm Product Stage:</strong> Rewrote homepage copy in direct, plain-spoken language with diffused ambient hero lighting, four live floating device pop-ups, illustrated Roadmap milestone cards, and a balanced FAQ contact card.</li>
            <li><strong>Circular Ripple Theme Transition &amp; Adaptive Favicon:</strong> Added a native View Transitions API circular wipe from the theme toggle across Light and Dark modes, paired with light and dark adaptive SVG favicons.</li>
            <li><strong>Discord Contact Proxy &amp; Transparent Policies:</strong> Routed all contact submissions through a private server proxy with a 3-messages-per-week SHA-256 IP-hash rate limit and expanded Privacy Policy and Fair Usage disclosures.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.6-beta</span>
            <span class="changelog-date">Editorial Light &amp; Dark Release</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Two Lane WebRTC Transfer Engine:</strong> Dedicated ordered <code>control</code> channel for Live Notes chat and unordered reliable <code>file</code> channel with 16 byte DataView framing and zero copy disk streaming for files over 50 MB.</li>
            <li><strong>Free STUN Direct Discovery:</strong> Direct browser pairing with live ICE and DataChannel diagnostics during connection setup.</li>
            <li><strong>X-Ray Privacy Lens &amp; Private Feedback Proxy:</strong> Interactive website showcase in Editorial Light and Dark modes plus a private server side feedback relay.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.0.66-beta</span>
            <span class="changelog-date">Workspace Alignment &amp; Stability</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Clean 2 Column Studio Workspace:</strong> Consolidated desktop peer header, Live Notes stream, and aligned transfer table with responsive 2 tab mobile navigation (<em>Files</em> and <em>Messages</em>).</li>
            <li><strong>Local File Triage &amp; Verification:</strong> Added automatic double extension trap detection and local integrity checks before saving received files.</li>
            <li><strong>Network First PWA Updates:</strong> Updated Service Worker caching to prevent stale mobile bundles after deployments.</li>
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

        void fetch('/api/contact/status', { cache: 'no-store' })
          .then((res) => (res.ok ? (res.json() as Promise<ContactStatusResponse>) : null))
          .then((status) => {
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
            const res = await fetch('/api/contact', {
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
