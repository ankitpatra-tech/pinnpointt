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
        <p>Simple notes on what is new and what we fixed, from v1.2.5 back through our early beta builds.</p>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.2.5</span>
            <span class="changelog-date">Hotspot Speed Fix &amp; Layout Glitch Fix</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Restored Fast Phone Hotspot Speeds:</strong> Stopped opening multiple competing links at once and returned direct buffers to a safer 2 MB baseline with automatic step-down on congested networks. Prevents stalls that could slow large video transfers down to under 200 KB/s.</li>
            <li><strong>Lighter Mobile Sending:</strong> Uses the leaner direct file reader by default so phones avoid extra memory copies when sending big videos.</li>
            <li><strong>Fixed Screen Shift After Connecting:</strong> Moved the reconnect notice above the two-column workspace so a quick connection blip never pushes the panels off-screen or shifts the layout.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.2.4</span>
            <span class="changelog-date">Faster Pairing, Stronger Connections &amp; Hotspot Fixes</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Faster, More Reliable Pairing:</strong> Retries brief hiccups automatically before switching to backup mode, waits cleanly for a waking server, and keeps trying if the other device is still opening a room. The pairing server stays warm so QR joins feel quick.</li>
            <li><strong>Direct Hotspot Links Protected:</strong> Keeps a late backup relay from taking over a direct phone hotspot connection that just finished linking.</li>
            <li><strong>Better Background Recovery:</strong> Switching apps, locking your phone, or changing networks now tries to reconnect smoothly for up to 60 seconds instead of ending the room right away.</li>
            <li><strong>QR Retry &amp; Camera Fix:</strong> Tapping Retry while joining keeps your private invite key from the QR code, and the backup camera reader kicks in faster on phones.</li>
            <li><strong>Smoother Large Files:</strong> Moves heavy reading and checking to the background, saves progress when leaving the app, supports direct disk saves on desktop browsers for large safe files, and adds parallel direct lanes for fast Wi-Fi.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.2.3</span>
            <span class="changelog-date">Faster Transfers &amp; Live Speed</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Faster Direct Transfers:</strong> Bigger send buffers, smoother read-ahead, and automatic tuning for slower or longer-distance connections keep direct transfers moving quickly.</li>
            <li><strong>Faster Backup Relay:</strong> Relayed connections now send compact encrypted packets with much less overhead, making backup transfers faster and lighter.</li>
            <li><strong>Smoother Large File Saving:</strong> Larger staging buffers help big files finish cleanly without extra disk re-reads on phones and laptops.</li>
            <li><strong>Live Speed in Status Pill:</strong> The connection pill at the top of Transfers now shows your live transfer speed while files are moving.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.2.2</span>
            <span class="changelog-date">Smoother Transfers, Safer Rooms &amp; Lighter App</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Smoother Transfers &amp; Chat:</strong> Separated the room panels so fast progress updates never slow down typing or scrolling in chat, and paused jittery card resizing while files move.</li>
            <li><strong>Safety Code Always Within Reach:</strong> Tap the connection pill at the top of Transfers on desktop or mobile to see your 6-digit safety code, with a clear reminder when joining by room code on a relayed connection.</li>
            <li><strong>Honest Checkmarks &amp; Cleaner Popovers:</strong> Outgoing messages show a single check when sent and a double check once confirmed received. Connection popovers close reliably on outside tap or Escape, and stay open if you hover then click.</li>
            <li><strong>Safer &amp; More Reliable Saving:</strong> Save all spaces downloads apart so browsers are less likely to block them, large downloads reuse one link until dismissed, and memory limits protect phone tabs.</li>
            <li><strong>Clearer Server Limits &amp; Lighter Startup:</strong> Added daily relay safety limits with clear error notices if a cap is reached, tightened production connection rules, fixed room reconnect bugs, loaded heavy popups only when opened, and unified workspace colors.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.2.0</span>
            <span class="changelog-date">Faster Transfers, Local Fonts &amp; Stronger Safety</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Much Faster Large Files:</strong> Big files are checked in quick 1 MB blocks right in your browser, making transfers noticeably faster with low memory use.</li>
            <li><strong>Clearer File Badges:</strong> Finished files always show the real check that ran instead of guessing by file size.</li>
            <li><strong>Better QR Code Scanning:</strong> Added a backup scanner when a browser camera reader comes back empty, and gave QR codes a wider white border for quicker scanning.</li>
            <li><strong>Built-In Fonts:</strong> Fonts now load straight from the app with zero outside requests, keeping page loads private and working offline.</li>
            <li><strong>Safer Downloads &amp; Server Rules:</strong> Added warnings for more risky file types, caught more disguised names, added a two-step confirm before saving dangerous files, and blocked untrusted websites from connecting.</li>
            <li><strong>Easier Controls &amp; Lighter App:</strong> Improved popup keyboard focus, tidied scanner buttons, and removed unused code so the app stays light and fast.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.1.0</span>
            <span class="changelog-date">Safer Connections, Fixed QR Codes &amp; Smarter File Checks</span>
          </div>
          <ul class="changelog-list">
            <li><strong>QR Codes Actually Scan Everywhere:</strong> Fixed a core bug that scrambled QR codes for longer room links and emojis, and made QR codes fit cleanly on small phone screens.</li>
            <li><strong>Private Invite Keys &amp; Safety Codes:</strong> QR codes and copied room links now carry a private key that stays out of our server. Both screens also show a matching 6-digit safety code so you can confirm you are connected to the right device.</li>
            <li><strong>Stronger Backup Relay Protection:</strong> Messages sent over the backup relay now use separate send and receive locks and automatically drop duplicate or altered data. Typing a 6-character code manually also keeps working during outages.</li>
            <li><strong>Large File Integrity Checks:</strong> Files over 32 MB are now verified piece by piece inside your browser without slowing down your screen or running out of memory.</li>
            <li><strong>Safer Downloads &amp; Save All Fix:</strong> Fixed a bug where clicking Save all could also download flagged files. Added warnings for more risky file types, caught disguised names with trailing dots or hidden characters, and updated labels to be clear and honest.</li>
            <li><strong>Better Photo Cleaning &amp; Contact Form Fixes:</strong> Fixed edge cases when removing hidden location info from photos, stopped huge fake images from crashing tabs, fixed long feedback messages failing to send, and improved keyboard navigation, contrast, and reduced-motion support across the website.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.0.2</span>
            <span class="changelog-date">Stability &amp; Smooth Streaming Fixes</span>
          </div>
          <ul class="changelog-list">
            <li><strong>More Reliable Pairing:</strong> Improved connection recovery on slow or restricted networks and kept backup connections ready when direct links fail.</li>
            <li><strong>Cleaner Large Transfers:</strong> Stopped fast bursts of data from arriving out of order before file details, and cleared leftover temporary browser files automatically when you open the app.</li>
            <li><strong>Safer Defaults:</strong> Enforced the 3 MB public relay file cap on both sides, cleaned up device names and chat text, and strengthened browser privacy protections.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.0.1</span>
            <span class="changelog-date">Video Save Fix &amp; Everyday Polish</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Large Video Save Fix:</strong> Fixed videos over 50 MB looking saved before they finished downloading. Finished transfers now keep a clear Save button and proper file type.</li>
            <li><strong>Folder Drops &amp; Queuing:</strong> Added folder drag-and-drop, automatic queuing while another file is sending, and smoother pause and resume.</li>
            <li><strong>Mobile &amp; Safety Polish:</strong> Fixed mobile room scrolling, camera cleanup after scanning a code, warnings before closing a tab mid-transfer, and warnings for disguised filenames.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v1.0.0</span>
            <span class="changelog-date">Free Open-Source Release</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Smart Direct vs. Relayed Mode:</strong> Direct Wi-Fi and hotspot transfers run with no file size limit, while public relayed routes keep chat, clipboard sync, and files up to 3 MB free forever.</li>
            <li><strong>Bring Your Own Relay:</strong> Added Settings so anyone can paste their own free relay key to lift the 3 MB relayed file limit.</li>
            <li><strong>Open Source for Everyone:</strong> Released under the MIT License with simple one-command self-hosting.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.8-beta</span>
            <span class="changelog-date">Homepage Refresh &amp; Privacy Polish</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Side-by-Side Comparison &amp; Interactive Hero:</strong> Added the comparison chat, live typing demo, video preview button, and reaction burst.</li>
            <li><strong>Light &amp; Dark Theme Polish:</strong> Smoothed theme switching, refreshed icons, and balanced the FAQ contact card.</li>
            <li><strong>Private Feedback Form:</strong> Added weekly spam protection to the contact form and rewrote Privacy and Fair Usage notes in plain language.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.7-beta</span>
            <span class="changelog-date">Widescreen Layout &amp; Privacy Tour</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Cleaner Widescreen Design:</strong> Widened desktop sections and removed visual clutter across the homepage.</li>
            <li><strong>Interactive Privacy Lens &amp; Safety Samples:</strong> Added the draggable privacy slider and four sample files showing how local file warnings work.</li>
            <li><strong>Scroll Visibility Fix:</strong> Fixed an issue where fast scrolling left some section headings hidden.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.6-beta</span>
            <span class="changelog-date">Chat &amp; Large File Stability</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Instant Chat During Transfers:</strong> Separated chat from big file sending so messages arrive right away even during huge videos.</li>
            <li><strong>Smoother Pairing:</strong> Fixed stalls during initial phone-to-laptop pairing and added clearer connection status messages.</li>
            <li><strong>Better Memory Handling:</strong> Saved large files straight to browser storage so phone tabs do not freeze or crash.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.5-beta</span>
            <span class="changelog-date">Workspace Layout &amp; Safety Warnings</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Two-Column Room Layout:</strong> Placed files beside the live chat with a simple two-tab view on phones.</li>
            <li><strong>Suspicious File Alerts:</strong> Added local warnings for disguised extensions and script files before you save them.</li>
            <li><strong>Faster App Updates:</strong> Fixed phones sometimes showing older screens after a new release.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.4-beta</span>
            <span class="changelog-date">QR Scanning &amp; Clipboard Sync</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Camera QR Scanner:</strong> Added point-and-scan joining right beside the 6-character code input.</li>
            <li><strong>One-Tap Clipboard &amp; Links:</strong> Made links clickable in chat and added quick copy buttons with confirmation.</li>
            <li><strong>Better Drop Recovery:</strong> Fixed overlapping items on small phone screens and improved reconnecting.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.3-beta</span>
            <span class="changelog-date">Pause, Resume &amp; Speed Display</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Live Progress &amp; Controls:</strong> Added transfer speed, time remaining, and pause/cancel buttons.</li>
            <li><strong>Clean Tab Close:</strong> Closing the browser tab clears room sessions and temporary data immediately.</li>
            <li><strong>Multi-File Queue Fix:</strong> Fixed flickering progress bars when dropping several files at once.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.2-beta</span>
            <span class="changelog-date">Live Room Chat &amp; Device Names</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Live Room Chat:</strong> Added real-time text messaging inside every shared room.</li>
            <li><strong>Custom Device Names &amp; Sounds:</strong> Added editable nicknames shown on both screens and subtle optional sounds.</li>
            <li><strong>Long Link Wrap Fix:</strong> Fixed long links stretching mobile chat bubbles horizontally.</li>
          </ul>
        </div>

        <div class="changelog-release">
          <div class="changelog-badge-row">
            <span class="changelog-version">v0.1-beta</span>
            <span class="changelog-date">First Public Beta</span>
          </div>
          <ul class="changelog-list">
            <li><strong>Direct Device Sharing:</strong> Launched instant rooms for phone-to-computer file transfers with no login.</li>
            <li><strong>Send Queue Before Connect:</strong> Added picking files while waiting for your second device to join.</li>
            <li><strong>Early Contrast Fixes:</strong> Improved light and dark mode readability across desktop and mobile.</li>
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
