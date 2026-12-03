/**
 * PinnPointt — Tabbed Legal, Changelog & Private Backend-Routed Contact Modal
 *
 * Strictly zero hardcoded emails in client code:
 *   - GET /api/contact/status checks rolling 7-day remaining messages (2 max)
 *   - POST /api/contact dispatches message via server-side environment variables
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

  // ── Header & Tabs ──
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

  // ── Body Content Container ──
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
        <p>PinnPointt is engineered on a zero-cloud-storage foundation. Your files and notes stay strictly between your paired devices.</p>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconHardDrive({ size: 15 })}</span>
            <h4>1. Zero Cloud Storage &amp; Direct Device-to-Device Link</h4>
          </div>
          <p>PinnPointt does not maintain file servers, databases, or intermediary cloud storage. When you send files or chat messages, data streams straight from your browser to your recipient's browser via WebRTC.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconLock({ size: 15 })}</span>
            <h4>2. Transport-Layer Encryption (DTLS / SRTP)</h4>
          </div>
          <p>Every direct peer-to-peer connection uses WebRTC's native DTLS transport encryption. Intermediary networks, ISPs, and the signaling server cannot read transferred file payloads or chat notes.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconRefresh({ size: 15 })}</span>
            <h4>3. Ephemeral Signaling Relay</h4>
          </div>
          <p>The lightweight signaling relay only introduces devices during initial pairing. <strong>No file bytes, filenames, or chat messages pass through the signaling server.</strong> Rooms clear automatically upon disconnect or inactivity.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconCheck({ size: 15 })}</span>
            <h4>4. Local Integrity Verification &amp; Safety Checks</h4>
          </div>
          <p>Transfers are verified in-browser using SHA-256 checksums where applicable, and incoming filenames are screened locally inside your browser before saving to disk.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconEye({ size: 15 })}</span>
            <h4>5. Zero Tracking &amp; No Analytics Cookies</h4>
          </div>
          <p>PinnPointt contains no third-party analytics trackers, advertising pixels, or profiling cookies. Local preferences (display name and theme) stay in browser storage on your device.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconShare({ size: 15 })}</span>
            <h4>6. Intended Use Cases</h4>
          </div>
          <p>• <strong>Private Documents:</strong> Share sensitive files between devices without uploading to cloud drives.<br/>
          • <strong>Uncompressed Media:</strong> Move original photos, 4K video reels, and archives directly across OS boundaries.<br/>
          • <strong>Quick Links &amp; Chat:</strong> Message or pass URLs between phone and desktop in real time.</p>
        </div>
      `;
      break;

    case 'fair-usage':
      container.innerHTML = `
        <h3>Fair Usage Policy</h3>
        <p>PinnPointt provides a direct peer-to-peer transport utility for lawful personal, academic, and professional file exchange between consenting devices.</p>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconCheck({ size: 15 })}</span>
            <h4>Permitted Usage</h4>
          </div>
          <p>You may use PinnPointt for personal backups, creative media workflows, cross-device links, research, and legitimate team collaboration.</p>
        </div>

        <div class="policy-card prohibited-activities-card">
          <div class="policy-card-header">
            <span class="policy-icon warning">${iconAlertTriangle({ size: 15 })}</span>
            <h4>Prohibited Activities</h4>
          </div>
          <p class="prohibited-intro">You agree not to use PinnPointt to transmit, distribute, or facilitate any unlawful or harmful material, including:</p>
          <div class="prohibited-grid">
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Malware &amp; Exploits</strong></div>
              <p>Viruses, ransomware, spyware, keyloggers, or payloads intended to compromise another device or network.</p>
            </div>
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Abusive or Illegal Content</strong></div>
              <p>Any unlawful exploitation material, non-consensual imagery, or harassment prohibited by applicable law.</p>
            </div>
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Stolen Credentials &amp; Data</strong></div>
              <p>Exfiltrated personal records, stolen login databases, or unauthorized copyrighted distributions.</p>
            </div>
            <div class="prohibited-item">
              <div class="prohibited-item-head">${iconAlertCircle({ size: 14 })} <strong>Signaling Abuse</strong></div>
              <p>Automated bots, flooding, or denial-of-service traffic targeting the public WebSocket pairing relay.</p>
            </div>
          </div>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconShield({ size: 15 })}</span>
            <h4>User Responsibility</h4>
          </div>
          <p>Because PinnPointt operates strictly peer-to-peer with zero centralized content inspection or storage, users remain solely responsible for the files and messages they exchange.</p>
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
            <h4>Neutral Peer-to-Peer Conduit</h4>
          </div>
          <p>PinnPointt acts purely as a technical conduit enabling direct browser-to-browser transfers. We do not host, store, inspect, curate, or have access to transferred files or messages.</p>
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
          <p>To the maximum extent permitted by law, Ankit Patra and contributors disclaim liability for any direct, indirect, incidental, or consequential damages arising from peer transfers, network drops, or user-shared payloads.</p>
        </div>

        <div class="policy-card">
          <div class="policy-card-header">
            <span class="policy-icon">${iconWifi({ size: 15 })}</span>
            <h4>Direct Network Traversal</h4>
          </div>
          <p>Connections use free public STUN discovery without centralized file relays. Restrictive VPNs, browser shields, or symmetric NAT firewalls may prevent direct peer-to-peer links unless both devices share local Wi-Fi or a hotspot.</p>
        </div>
      `;
      break;

    case 'changelog':
      container.innerHTML = `
        <h3>Changelog</h3>
        <p>Recent engineering and interface updates for PinnPointt.</p>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.6-beta</span>
            <span class="changelog-date">Warm Modern Craft &amp; Two-Lane P2P Engine</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Two-Lane WebRTC Transfer Engine:</strong> Dedicated ordered <code>control</code> channel for Live Notes/chat and unordered reliable <code>file</code> channel with 16-byte DataView framing, 512 KB backpressure watermarks, and zero-copy disk streaming for files over 50 MB.</li>
            <li><strong>100% Free STUN-Only Direct Discovery:</strong> Removed external TURN dependencies, fixed DataChannel readiness races, and added live ICE/DataChannel diagnostic telemetry during pairing.</li>
            <li><strong>Warm Modern Craft Website &amp; Private Contact Relay:</strong> Refreshed homepage showcasing instant files + live browser chat and replaced exposed email routing with a private rate-limited backend relay.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.0.66-beta</span>
            <span class="changelog-date">Workspace Alignment &amp; Stability</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Clean 2-Column Studio Workspace:</strong> Consolidated desktop peer header, Live Notes stream, and aligned transfer table with responsive 2-tab mobile navigation (<em>Files</em> and <em>Messages</em>).</li>
            <li><strong>Local File Triage &amp; SHA-256 Verification:</strong> Added automatic double-extension trap detection and client-side integrity checks before saving received payloads.</li>
            <li><strong>Network-First PWA Updates:</strong> Updated Service Worker caching to prevent stale mobile bundles after deployments.</li>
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
            Spotted a bug, have an idea, or want to share feedback? Send it straight through here.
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
                  <option value="Security Issue">Security Issue</option>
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
                  Your Email <span class="form-label-optional">(optional — only if you'd like a reply)</span>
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
              <span class="contact-allowance-text" id="contact-allowance-text">2 of 2 messages available this week</span>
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

        const applyRemainingState = (remaining: number, limit = 2) => {
          if (remaining <= 0) {
            allowanceEl.textContent = `0 of ${limit} messages available this week`;
            allowanceEl.classList.add('is-exhausted');
            submitBtn.disabled = true;
            topicEl.disabled = true;
            nameEl.disabled = true;
            emailEl.disabled = true;
            messageEl.disabled = true;
          } else {
            allowanceEl.textContent = `${remaining} of ${limit} messages available this week`;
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
              applyRemainingState(status.remaining, status.limit || 2);
              if (status.remaining <= 0) {
                showFeedback(
                  'error',
                  "You've reached the limit of 2 messages per week. Please try again later.",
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
                applyRemainingState(data.remaining, data.limit || 2);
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
            const rem = typeof data.remaining === 'number' ? data.remaining : 1;
            applyRemainingState(rem, data.limit || 2);
            if (rem > 0) {
              submitBtn.disabled = false;
            }
            showFeedback('success', 'Message sent — thanks for helping improve PinnPointt!');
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
