/**
 * PinnPointt — Human, Tactile Design System Components
 * Inspired by Apple AirDrop, WeTransfer, and Arc Browser.
 * Clean, spacious, and free of engineering jargon.
 */

import type { TransferProgress } from '../lib/webrtc/BinaryStreamer';
import type { ThemeMode } from './theme';
import { openDocModal, type DocTab } from './legalModal';
import { inspectFileSafety } from '../lib/safety';
import { type VfsFileEntry, isPreviewable } from '../lib/webrtc/virtualDrive';
import { copyTextToClipboard, type ClipboardItemData } from '../lib/clipboardSync';
import {
  iconLogo,
  iconSun,
  iconMoon,
  iconWifi,
  iconLock,
  iconShield,
  iconCheck,
  iconX,
  iconPause,
  iconPlay,
  iconCopy,
  iconPaperclip,
  iconTerminal,
  iconDownload,
  iconEye,
  iconFolder,
  iconFileText,
  iconFile,
  iconAlertTriangle,
  iconAlertCircle,
  iconHelpCircle,
  iconInfo,
  iconChevronDown,
  iconMessageSquare,
  iconHardDrive,
  iconZap,
  iconUsers,
  iconActivity,
  iconShare,
  iconUpload,
  iconKey,
  iconQrCode,
  iconRefresh,
  iconCamera,
  iconMonitor,
  iconSmartphone,
  iconVolume,
  iconVolumeX,
  iconLinkBroken,
  iconArrowLeft,
  iconEdit,
} from './icons';
import { isSoundMuted, toggleSoundMuted, playCompleteSound } from '../lib/audioHaptics';
import { startCameraQRScanner, extractRoomCode, type QRScannerSession } from '../lib/qrScanner';

// ─── DOM Helper ─────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  ...children: (string | Node)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') node.className = v;
      else if (k === 'textContent') node.textContent = v;
      else node.setAttribute(k, v);
    }
  }
  for (const child of children) {
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/**
 * Utilitarian, accessible toast feedback for clipboard copies and state actions.
 */
export function showToast(message: string, durationMs = 2400): void {
  const existing = document.querySelector('.pinnpointt-toast');
  if (existing) existing.remove();

  const toast = el('div', {
    className: 'pinnpointt-toast whisper-glass-toast text-xs',
  });
  const dot = el('span', { className: 'toast-dot' });
  const text = el('span', { className: 'toast-text', textContent: message });
  toast.append(dot, text);

  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  document.body.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.add('visible');
  });

  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 250);
  }, durationMs);
}

export function renderNoteTextWithLinks(container: HTMLElement, text: string): void {
  const urlRegex = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = urlRegex.exec(text)) !== null) {
    const textBefore = text.slice(lastIndex, match.index);
    if (textBefore) {
      container.appendChild(document.createTextNode(textBefore));
    }
    const url = match[0];
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'chat-link';
    link.textContent = url;
    link.addEventListener('click', (e) => e.stopPropagation());
    container.appendChild(link);
    lastIndex = match.index + url.length;
  }

  const textAfter = text.slice(lastIndex);
  if (textAfter) {
    container.appendChild(document.createTextNode(textAfter));
  }
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatSpeed(bps: number): string {
  if (bps === 0) return '0 B/s';
  const val = formatBytes(bps);
  return `${val}/s`;
}

export function formatETA(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return 'Just a moment';
  if (seconds < 60) return `About ${Math.ceil(seconds)}s left`;
  const m = Math.floor(seconds / 60);
  const s = Math.ceil(seconds % 60);
  if (s === 0) return `About ${m}m left`;
  return `About ${m}m ${s}s left`;
}

function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

// ─── Top Mode Bar (1-to-1, Broadcast, Virtual Drive) ──

export type AppWorkspaceMode = 'direct' | 'broadcast' | 'drive';

export function createModeBar(
  activeMode: AppWorkspaceMode,
  onSelect: (mode: AppWorkspaceMode) => void
): HTMLElement {
  const bar = el('div', { className: 'workspace-mode-bar' });
  const modes: { id: AppWorkspaceMode; label: string; icon: string }[] = [
    { id: 'direct', label: 'Direct Share', icon: iconActivity({ size: 14 }) },
    { id: 'broadcast', label: 'Broadcast to Multiple', icon: iconUsers({ size: 14 }) },
    { id: 'drive', label: 'Browse Other Device', icon: iconHardDrive({ size: 14 }) },
  ];

  modes.forEach(({ id, label, icon }) => {
    const btn = el('button', {
      type: 'button',
      className: `mode-tab-btn ${activeMode === id ? 'active' : ''}`,
    });
    btn.innerHTML = `${icon} <span>${label}</span>`;
    btn.addEventListener('click', () => onSelect(id));
    bar.append(btn);
  });

  return bar;
}

// ─── Nearby Wi-Fi Radar Banner ───────────────────────

export function createNearbyRadar(
  deviceCount: number = 1,
  onPair?: () => void
): HTMLElement {
  const banner = el('div', { className: 'wifi-radar-banner fade-in' });
  banner.innerHTML = `
    <div class="radar-pulse-dot"></div>
    ${iconWifi({ size: 14, className: 'radar-wifi-icon' })}
    <span class="radar-text">Nearby on your Wi-Fi: <strong>${deviceCount} Device Detected</strong> — Tap to Connect</span>
  `;

  if (onPair) {
    banner.style.cursor = 'pointer';
    banner.addEventListener('click', onPair);
  }

  return banner;
}

// ─── Desktop & Mobile Navigation Bar (Clean 64px Header) ─

export interface NavbarPeerInfo {
  name: string;
  roomCode: string;
  onDisconnect: () => void;
}

export function createNavbar(
  theme: ThemeMode,
  onToggleTheme: () => void,
  onBrandClick?: () => void,
  onOpenGuide?: () => void,
  _peerInfo?: NavbarPeerInfo,
  _onSwitchView?: (view: 'files' | 'notes' | 'shield') => void
): HTMLElement {
  const nav = el('header', { className: 'app-navbar pp-navbar', id: 'site-navbar' });
  const inner = el('div', { className: 'app-navbar-inner pp-nav-container' });

  // Left Brand Area: Logo + Wordmark + Subtle Plain-Text beta Label (No Border Box)
  const brand = el('a', {
    className: 'nav-brand pp-brand',
    href: '/',
    'aria-label': 'PinnPointt Home',
  });
  const logo = el('div', { className: 'nav-logo pp-logo-wrap' });
  logo.innerHTML = iconLogo(22);
  const titleWrap = el('div', { className: 'nav-title-wrap' });
  const title = el('span', { className: 'nav-title pp-brand-name', textContent: 'PinnPointt' });
  const badge = el('span', { className: 'nav-beta-plain', textContent: 'beta' });
  titleWrap.append(title, badge);
  brand.append(logo, titleWrap);

  if (onBrandClick) {
    brand.addEventListener('click', (e) => {
      e.preventDefault();
      onBrandClick();
    });
  }

  // Right: Borderless Ghost Icon Controls ONLY (Sound, Help '?' Menu, Theme)
  const actions = el('div', { className: 'nav-actions pp-nav-actions' });

  const isMuted = isSoundMuted();
  const soundBtn = el('button', {
    type: 'button',
    className: `nav-ghost-icon-btn btn-sound-toggle ${isMuted ? 'is-muted' : ''}`,
    title: isMuted ? 'Unmute sound effects' : 'Mute sound effects',
    'aria-label': isMuted ? 'Unmute sound effects' : 'Mute sound effects',
  });
  soundBtn.innerHTML = isMuted ? iconVolumeX({ size: 16 }) : iconVolume({ size: 16 });
  soundBtn.addEventListener('click', () => {
    const muted = toggleSoundMuted();
    soundBtn.classList.toggle('is-muted', muted);
    soundBtn.title = muted ? 'Unmute sound effects' : 'Mute sound effects';
    soundBtn.setAttribute('aria-label', muted ? 'Unmute sound effects' : 'Mute sound effects');
    soundBtn.innerHTML = muted ? iconVolumeX({ size: 16 }) : iconVolume({ size: 16 });
    if (!muted) {
      playCompleteSound();
    }
  });

  // Single '?' Dropdown Menu (Guide, Roadmap, Direct P2P Diagnostics)
  const helpWrap = el('div', { className: 'nav-help-menu-wrap' });
  const helpBtn = el('button', {
    type: 'button',
    className: 'nav-ghost-icon-btn btn-help-trigger',
    title: 'Help, Roadmap & Diagnostics',
    'aria-label': 'Help and resources',
    'aria-expanded': 'false',
    'aria-haspopup': 'menu',
  });
  helpBtn.innerHTML = iconHelpCircle({ size: 16 });

  const dropdown = el('div', { className: 'nav-help-dropdown', role: 'menu' });
  dropdown.style.display = 'none';

  const closeMenu = () => {
    dropdown.style.display = 'none';
    helpBtn.setAttribute('aria-expanded', 'false');
    helpBtn.classList.remove('active');
  };

  if (onOpenGuide) {
    const guideItem = el('button', {
      type: 'button',
      className: 'nav-dropdown-item',
      role: 'menuitem',
    });
    guideItem.innerHTML = `${iconHelpCircle({ size: 14 })} <span>Guide</span>`;
    guideItem.addEventListener('click', () => {
      closeMenu();
      onOpenGuide();
    });
    dropdown.append(guideItem);
  }

  const roadmapItem = el('a', {
    className: 'nav-dropdown-item',
    href: '/',
    role: 'menuitem',
  });
  roadmapItem.innerHTML = `${iconShare({ size: 14 })} <span>Roadmap ↗</span>`;
  dropdown.append(roadmapItem);

  const diagItem = el('button', {
    type: 'button',
    className: 'nav-dropdown-item',
    role: 'menuitem',
  });
  diagItem.innerHTML = `${iconActivity({ size: 14 })} <span>Direct P2P Diagnostics</span>`;
  diagItem.addEventListener('click', () => {
    closeMenu();
    const hasRtc = typeof RTCPeerConnection !== 'undefined';
    const hasOpfs = typeof navigator !== 'undefined' && Boolean(navigator.storage?.getDirectory);
    showToast(`Diagnostics: WebRTC ${hasRtc ? 'Ready' : 'Unavailable'} · OPFS ${hasOpfs ? 'Active' : 'Fallback'}`);
  });
  dropdown.append(diagItem);

  helpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = dropdown.style.display === 'flex';
    if (isOpen) {
      closeMenu();
    } else {
      dropdown.style.display = 'flex';
      helpBtn.setAttribute('aria-expanded', 'true');
      helpBtn.classList.add('active');
    }
  });

  document.addEventListener('click', (e) => {
    if (!helpWrap.contains(e.target as Node)) {
      closeMenu();
    }
  });

  helpWrap.append(helpBtn, dropdown);

  const themeBtn = el('button', {
    className: 'nav-ghost-icon-btn btn-theme-toggle',
    type: 'button',
    title: `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`,
    'aria-label': `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`,
  });
  themeBtn.innerHTML = theme === 'dark' ? iconSun({ size: 16 }) : iconMoon({ size: 16 });
  themeBtn.addEventListener('click', onToggleTheme);

  actions.append(soundBtn, themeBtn, helpWrap);
  inner.append(brand, actions);
  nav.append(inner);
  return nav;
}

// ─── PWA Install Banner ─────────────────────────────

import { promptPWAInstall, onInstallAvailabilityChange, isStandalone, isIOS } from '../lib/pwaInstaller';

export function createInstallBanner(): HTMLElement {
  const banner = el('div', { className: 'install-banner' });
  banner.style.display = 'none';

  const left = el('div', { className: 'install-banner-left' });
  const icon = el('span', { className: 'install-icon' });
  icon.innerHTML = iconDownload({ size: 16 });
  const textWrap = el('div');
  const title = el('div', { className: 'install-title', textContent: 'Install PinnPointt App' });
  const desc = el('div', { className: 'install-desc', textContent: 'Launch full-screen from your dock or home screen.' });
  textWrap.append(title, desc);
  left.append(icon, textWrap);

  const actions = el('div', { className: 'install-actions' });
  const installBtn = el('button', {
    className: 'btn btn-primary btn-sm btn-install-app trigger-pwa-install',
    type: 'button',
    textContent: 'Install',
  });
  const dismissBtn = el('button', {
    className: 'btn btn-ghost btn-sm',
    type: 'button',
    textContent: 'Not Now',
  });

  actions.append(installBtn, dismissBtn);
  banner.append(left, actions);

  const DISMISS_KEY = 'pinnpointt_install_dismissed';
  const isDismissed = localStorage.getItem(DISMISS_KEY) === '1';

  if (!isStandalone() && !isDismissed) {
    onInstallAvailabilityChange((canInstall) => {
      if (canInstall || isIOS()) {
        banner.style.display = 'flex';
      }
    });
  }

  installBtn.addEventListener('click', async () => {
    const outcome = await promptPWAInstall();
    if (outcome === 'accepted') {
      banner.style.display = 'none';
    } else if (outcome === 'ios') {
      alert(
        'To install on iPhone/iPad:\n' +
        '1. Tap the Share button in Safari (box with upward arrow).\n' +
        '2. Scroll down and tap "Add to Home Screen".'
      );
    }
  });

  dismissBtn.addEventListener('click', () => {
    banner.style.display = 'none';
    localStorage.setItem(DISMISS_KEY, '1');
  });

  return banner;
}

// ─── Footer ─────────────────────────────────────────

export function createFooter(onOpenDocModal?: (tab: DocTab) => void): HTMLElement {
  const footer = el('footer', { className: 'app-footer' });
  const inner = el('div', { className: 'app-footer-inner' });

  const linksRow = el('div', { className: 'footer-links' });

  const siteLink = el('a', {
    className: 'footer-link footer-pill-link',
    href: '/',
    textContent: 'Home & Roadmap',
    title: 'Why PinnPointt, Features & Open Source Roadmap',
  });
  linksRow.append(siteLink);

  const docLinks: { id: DocTab; label: string }[] = [
    { id: 'privacy', label: 'Privacy Policy' },
    { id: 'fair-usage', label: 'Fair Usage' },
    { id: 'disclaimer', label: 'Disclaimer' },
    { id: 'changelog', label: 'Changelog' },
  ];

  docLinks.forEach(({ id, label }) => {
    const btn = el('button', {
      className: 'footer-link footer-pill-link',
      type: 'button',
      textContent: label,
      title: `View ${label}`,
    });
    btn.addEventListener('click', () => {
      if (onOpenDocModal) onOpenDocModal(id);
      else openDocModal(id);
    });
    linksRow.append(btn);
  });

  const contactBtn = el('button', {
    className: 'footer-link footer-pill-link',
    type: 'button',
    textContent: 'Contact',
    title: 'Send a message directly from PinnPointt',
  });
  contactBtn.addEventListener('click', () => {
    if (onOpenDocModal) onOpenDocModal('contact');
    else openDocModal('contact');
  });
  linksRow.append(contactBtn);

  const bottomRow = el('div', { className: 'footer-bottom-row' });

  const credit = el('div', { className: 'footer-credit' });
  credit.innerHTML = `Developed by <span>Ankit Patra</span> for the community`;

  const meta = el('div', { className: 'footer-meta' });
  const subtitle = el('span', { className: 'footer-subtitle quiet-trust-line' });
  subtitle.innerHTML = `${iconLock({ size: 12, className: 'trust-lock-icon' })} <span>Encrypted Direct P2P · Zero Server Storage</span>`;
  const version = el('span', {
    className: 'footer-version tabular-nums',
    textContent: 'v0.0.66-beta',
    title: 'PinnPointt Version 0.0.66 Beta',
  });
  meta.append(subtitle, version);

  bottomRow.append(credit, meta);
  inner.append(linksRow, bottomRow);
  footer.append(inner);
  return footer;
}

// ─── Username & Identity Card ───────────────────────

import { generateDefaultUsername } from '../lib/username';

export function createUsernameBar(
  username: string,
  onUpdate: (newName: string) => void
): HTMLElement {
  const card = el('div', { className: 'identity-card identity-chip' });

  const labelTag = el('span', { className: 'identity-chip-label text-xs muted', textContent: 'Device' });

  const inputWrap = el('div', { className: 'identity-input-wrap' });
  const editIconBtn = el('button', {
    type: 'button',
    className: 'btn-edit-device-name',
    title: 'Rename this device',
    'aria-label': 'Rename this device',
  });
  editIconBtn.innerHTML = iconEdit({ size: 12 });

  const input = el('input', {
    className: 'identity-input username-input',
    type: 'text',
    value: username,
    placeholder: 'Device name...',
    maxlength: '24',
    title: 'Click to edit your device name',
  }) as HTMLInputElement;

  editIconBtn.addEventListener('click', () => {
    input.focus();
    input.select();
  });

  const randBtn = el('button', {
    className: 'btn-randomize',
    type: 'button',
    title: 'Generate random name',
    'aria-label': 'Generate random device name',
  });
  randBtn.innerHTML = iconRefresh({ size: 13 });

  randBtn.addEventListener('click', () => {
    const generated = generateDefaultUsername();
    input.value = generated;
    onUpdate(generated);
  });

  input.addEventListener('change', () => {
    const clean = input.value.trim();
    if (clean) onUpdate(clean);
  });

  input.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      input.blur();
    }
  });

  inputWrap.append(editIconBtn, input, randBtn);
  card.append(labelTag, inputWrap);
  return card;
}

// ─── Intuitive 3-Step Setup Tracker ─────────────────

export function createOnboarding(
  activeStep: number,
  onSelectStep?: (step: 1 | 2 | 3) => void,
  onOpenTour?: () => void
): HTMLElement {
  const wrap = el('div', { className: 'onboarding-stepper onboarding' });

  const headerRow = el('div', { className: 'stepper-header onboarding-header' });
  const titleSpan = el('span', { className: 'stepper-label text-xs font-semibold', textContent: 'Quick Transfer Setup' });
  const controls = el('div', { className: 'stepper-controls onboarding-controls' });

  if (onOpenTour) {
    const tourBtn = el('button', {
      className: 'stepper-guide-btn onboarding-guide-btn text-xs',
      type: 'button',
      title: 'Open visual walkthrough guide',
    });
    tourBtn.innerHTML = `${iconHelpCircle({ size: 13 })} <span>How it works</span>`;
    tourBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenTour();
    });
    controls.append(tourBtn);
  }

  headerRow.append(titleSpan, controls);

  const steps = el('div', { className: 'onboarding-steps' });

  const stepData = [
    {
      num: 1 as const,
      title: '1. Name',
      desc: 'Name this device',
    },
    {
      num: 2 as const,
      title: '2. Connect',
      desc: 'Pair code or QR',
    },
    {
      num: 3 as const,
      title: '3. Send',
      desc: 'Drop files directly',
    },
  ];

  stepData.forEach(({ num, title, desc }) => {
    const isActive = num === activeStep;
    const stepAttrs: Record<string, string> = {
      className: `onboarding-step ${isActive ? 'active' : ''} ${onSelectStep ? 'clickable' : ''}`,
      title: `Step ${num}: ${desc}`,
    };
    if (onSelectStep) {
      stepAttrs.role = 'button';
      stepAttrs.tabindex = '0';
    }
    const step = el('div', stepAttrs);
    const badge = el('div', {
      className: `step-badge ${isActive ? 'active' : ''}`,
      textContent: String(num),
    });
    const content = el('div', { className: 'step-content' });
    const titleEl = el('span', { className: 'step-title font-semibold', textContent: title });
    content.append(titleEl);
    step.append(badge, content);

    if (onSelectStep) {
      step.addEventListener('click', () => onSelectStep(num));
      step.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectStep(num);
        }
      });
    }

    steps.append(step);
  });

  wrap.append(headerRow, steps);
  return wrap;
}

// ─── Pair Selection ─────────────────────────────────

export interface PairCallbacks {
  onCreateRoom: () => void;
  onJoinRoom: () => void;
  activeMode?: 'share' | 'receive' | 'idle';
}

export function createPairSelection(callbacks: PairCallbacks): HTMLElement {
  const container = el('div', { className: 'pair-selection-wrap' });

  // Sliding Segmented Control (Apple HIG pill switch)
  const options = el('div', { className: 'pair-options segmented-control' });

  const createOpt = el('button', {
    type: 'button',
    className: `pair-option ${callbacks.activeMode === 'share' || callbacks.activeMode === 'idle' ? 'active' : ''}`,
  });
  createOpt.setAttribute('data-mode', 'share');
  createOpt.innerHTML = `
    <span class="pair-option-icon">${iconShare({ size: 15 })}</span>
    <span class="pair-option-label">Send Files</span>
  `;
  createOpt.addEventListener('click', callbacks.onCreateRoom);

  const joinOpt = el('button', {
    type: 'button',
    className: `pair-option ${callbacks.activeMode === 'receive' ? 'active' : ''}`,
  });
  joinOpt.setAttribute('data-mode', 'receive');
  joinOpt.innerHTML = `
    <span class="pair-option-icon">${iconKey({ size: 15 })}</span>
    <span class="pair-option-label">Receive Files</span>
  `;
  joinOpt.addEventListener('click', callbacks.onJoinRoom);

  options.append(createOpt, joinOpt);
  container.append(options);

  return container;
}

// ─── Room Display (QR + Code) ───────────────────────

export function createRoomDisplay(
  roomCode: string,
  canvasElement: HTMLCanvasElement,
  onBack?: () => void,
  onJoinCode?: (code: string) => void,
  onScanQr?: () => void
): HTMLElement {
  const container = el('div', { className: 'pairing-left-col fade-in pp-pairing-card' });

  if (onBack) {
    const headerRow = el('div', { className: 'room-header-row row-between' });
    const backBtn = el('button', {
      className: 'btn-subtle-back btn-back-room',
      type: 'button',
      title: 'Return to pairing setup',
    });
    backBtn.innerHTML = `<span>←</span> <span>Back</span>`;
    backBtn.addEventListener('click', onBack);
    headerRow.append(backBtn);
    container.append(headerRow);
  }

  // Unified QR & Room Code Block (Collapsible on Mobile for 1-screen Join+Share density)
  const myRoomSection = el('div', { className: 'my-room-section' });

  const mobileQrBar = el('div', { className: 'mobile-qr-bar' });
  const mobileQrTitle = el('span', { className: 'mobile-qr-bar-title', textContent: 'My Room Code & QR' });
  const mobileQrToggleBtn = el('button', {
    type: 'button',
    className: 'btn-secondary btn-mobile-qr-toggle',
    'aria-expanded': 'false',
  });
  mobileQrToggleBtn.innerHTML = `${iconQrCode({ size: 14 })} <span>Show QR</span>`;
  mobileQrBar.append(mobileQrTitle, mobileQrToggleBtn);

  const titleWrap = el('div', { className: 'pairing-title-wrap' });
  const heading = el('h2', { className: 'pairing-card-heading', textContent: 'Pair Device' });
  const subtitle = el('p', {
    className: 'pairing-card-subtitle',
    textContent: 'Scan QR or share room code to link another device',
  });
  titleWrap.append(heading, subtitle);

  const qrWrap = el('div', { className: 'qr-container' });
  const qrMat = el('div', { className: 'qr-soft-mat qr-canvas-wrap' });
  if (roomCode) {
    qrMat.append(canvasElement);
  } else {
    qrMat.innerHTML = `<div class="qr-loading-placeholder mono">Generating QR...</div>`;
  }
  qrWrap.append(qrMat);

  mobileQrToggleBtn.addEventListener('click', () => {
    const isOpen = qrWrap.classList.toggle('is-open');
    mobileQrToggleBtn.setAttribute('aria-expanded', String(isOpen));
    mobileQrToggleBtn.innerHTML = `${iconQrCode({ size: 14 })} <span>${isOpen ? 'Hide QR' : 'Show QR'}</span>`;
  });

  // Tabular Click-to-Copy Code Pill ("Y52 RW8") + Crisp Secondary Controls
  const codeStrip = el('div', { className: 'room-code-strip' });

  const codePill = el('button', {
    type: 'button',
    className: 'room-code-display room-code-pill mono',
    title: 'Click to copy room code',
  });

  const grp1 = el('span', { className: 'code-group' });
  const grp2 = el('span', { className: 'code-group' });
  const displayChars = (roomCode || '······').split('');
  displayChars.slice(0, 3).forEach((ch) => grp1.append(el('span', { className: 'digit tabular-nums', textContent: ch })));
  displayChars.slice(3).forEach((ch) => grp2.append(el('span', { className: 'digit tabular-nums', textContent: ch })));
  codePill.append(grp1, el('span', { className: 'code-group-gap', 'aria-hidden': 'true' }), grp2);

  const inlineBtns = el('div', { className: 'room-code-inline-actions' });

  const copyCodeBtn = el('button', {
    className: 'ghost-icon-btn btn-copy-code',
    type: 'button',
    title: 'Copy code',
    'aria-label': 'Copy code',
  });
  copyCodeBtn.innerHTML = iconCopy({ size: 15 });

  const triggerCopyCode = () => {
    if (!roomCode) return;
    void copyTextToClipboard(roomCode).then(() => {
      showToast(`Room code ${formatRoomCodeDisplay(roomCode)} copied`);
      copyCodeBtn.innerHTML = iconCheck({ size: 15 });
      copyCodeBtn.classList.add('is-copied');
      setTimeout(() => {
        copyCodeBtn.innerHTML = iconCopy({ size: 15 });
        copyCodeBtn.classList.remove('is-copied');
      }, 1500);
    });
  };
  codePill.addEventListener('click', triggerCopyCode);
  copyCodeBtn.addEventListener('click', triggerCopyCode);

  const copyLinkBtn = el('button', {
    className: 'btn-secondary btn-copy-link-chip btn-copy-link',
    type: 'button',
    title: 'Copy direct link',
  });
  copyLinkBtn.innerHTML = `${iconShare({ size: 13 })} <span>Copy Link</span>`;
  copyLinkBtn.addEventListener('click', () => {
    if (!roomCode) return;
    const joinUrl = `${window.location.origin}/app?room=${roomCode}`;
    void copyTextToClipboard(joinUrl).then(() => {
      showToast('Direct connect link copied');
      copyLinkBtn.innerHTML = `${iconCheck({ size: 13 })} <span>Copied</span>`;
      copyLinkBtn.classList.add('is-copied');
      setTimeout(() => {
        copyLinkBtn.innerHTML = `${iconShare({ size: 13 })} <span>Copy Link</span>`;
        copyLinkBtn.classList.remove('is-copied');
      }, 1500);
    });
  });

  inlineBtns.append(copyCodeBtn, copyLinkBtn);
  codeStrip.append(codePill, inlineBtns);
  myRoomSection.append(mobileQrBar, titleWrap, qrWrap, codeStrip);
  container.append(myRoomSection);

  // Compact Join / Scan QR Bar (Bottom on Desktop, Top on Mobile via CSS order)
  if (onJoinCode) {
    const joinRow = el('div', { className: 'room-inline-join-row' });
    const joinLabel = el('span', { className: 'room-inline-join-label', textContent: 'Join a room' });

    const inputGroup = el('div', { className: 'quick-join-input-group' });
    const quickInput = el('input', {
      type: 'text',
      className: 'quick-join-input mono',
      placeholder: 'ABC 123',
      maxlength: '6',
      autocomplete: 'off',
      'aria-label': 'Enter 6-character room code',
    }) as HTMLInputElement;

    const quickJoinBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm btn-connect-room',
      textContent: 'Join',
    });

    const submitQuick = () => {
      const val = quickInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (val.length === 6) {
        onJoinCode(val);
      } else {
        showToast('Enter all 6 characters of the room code.');
      }
    };

    quickJoinBtn.addEventListener('click', submitQuick);
    quickInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitQuick();
    });

    inputGroup.append(quickInput, quickJoinBtn);

    if (onScanQr) {
      const scanBtn = el('button', {
        type: 'button',
        className: 'btn-secondary btn-sm btn-scan-qr-inline',
        title: 'Scan QR code with camera',
      });
      scanBtn.innerHTML = `${iconCamera({ size: 14 })} <span>Scan QR</span>`;
      scanBtn.addEventListener('click', onScanQr);
      inputGroup.append(scanBtn);
    }

    joinRow.append(joinLabel, inputGroup);
    container.append(joinRow);
  }

  return container;
}

function formatRoomCodeDisplay(code: string): string {
  const clean = (code || '').trim().toUpperCase();
  if (clean.length === 6) {
    return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  }
  return clean || 'DIRECT';
}

// ─── Join Input View ────────────────────────────────

export function createJoinInputWithBack(onSubmit: (code: string) => void): {
  element: HTMLElement;
  backBtn: HTMLButtonElement;
} {
  const container = el('div', { className: 'stack stack-md text-center fade-in receive-join-container' });

  // Top Header Row with prominent Back Button & Status Badge
  const headerRow = el('div', { className: 'room-header-row row-between' });
  const backBtn = el('button', {
    className: 'btn-subtle-back btn-back-room',
    type: 'button',
    title: 'Return to pairing setup',
  }) as HTMLButtonElement;
  backBtn.innerHTML = `<span>←</span> <span>Back</span>`;

  const statusBadge = el('div', { className: 'ready-to-connect-badge' });
  statusBadge.innerHTML = `<span class="ready-status-dot"></span> <span>Ready to Connect</span>`;
  headerRow.append(backBtn, statusBadge);

  const titleWrap = el('div', { className: 'stack stack-xs text-left' });
  const title = el('h2', { className: 'pairing-title font-semibold text-base', textContent: 'Receive Files' });
  const subtitle = el('p', {
    className: 'pairing-subtitle text-xs muted',
    textContent: 'Scan the sender device QR code with your camera, or enter their 6-letter room code below.',
  });
  titleWrap.append(title, subtitle);

  // 1. Camera QR Scanner Section
  const scannerCard = el('div', { className: 'camera-scanner-card' });
  const scanTriggerBtn = el('button', {
    type: 'button',
    className: 'btn-scan-qr',
    title: 'Open camera to scan QR code and connect instantly',
  });
  scanTriggerBtn.innerHTML = `${iconCamera({ size: 16 })} <span>Scan QR Code with Camera</span>`;

  const scannerLiveWrap = el('div', { className: 'scanner-live-wrap' });
  scannerLiveWrap.style.display = 'none';

  const video = el('video', { className: 'scanner-video' }) as HTMLVideoElement;
  video.autoplay = true;
  video.muted = true;

  const reticle = el('div', { className: 'scanner-reticle' });
  reticle.innerHTML = `
    <div class="reticle-corner top-left"></div>
    <div class="reticle-corner top-right"></div>
    <div class="reticle-corner bottom-left"></div>
    <div class="reticle-corner bottom-right"></div>
    <div class="reticle-laser"></div>
  `;

  const scannerHint = el('div', {
    className: 'scanner-hint text-xs',
    textContent: 'Aim camera at the QR code on the sender screen',
  });

  const stopCameraBtn = el('button', {
    type: 'button',
    className: 'btn-stop-camera',
    textContent: '✕ Stop Camera',
  });

  scannerLiveWrap.append(video, reticle, scannerHint, stopCameraBtn);
  scannerCard.append(scanTriggerBtn, scannerLiveWrap);

  let activeSession: QRScannerSession | null = null;

  const stopScanner = () => {
    if (activeSession) {
      activeSession.stop();
      activeSession = null;
    }
    scannerLiveWrap.style.display = 'none';
    scanTriggerBtn.style.display = 'inline-flex';
  };

  scanTriggerBtn.addEventListener('click', async () => {
    scanTriggerBtn.style.display = 'none';
    scannerLiveWrap.style.display = 'flex';
    scannerHint.textContent = 'Requesting camera access...';

    activeSession = await startCameraQRScanner(
      video,
      (detectedCode) => {
        showToast(`QR Code Detected! Joining Room ${detectedCode}...`);
        stopScanner();
        onSubmit(detectedCode);
      },
      (err) => {
        console.warn('Camera scan error:', err);
        showToast('Camera access denied or unavailable. Enter code below.');
        stopScanner();
      }
    );
  });

  stopCameraBtn.addEventListener('click', () => {
    stopScanner();
  });

  backBtn.addEventListener('click', () => {
    stopScanner();
  });

  // 2. Divider
  const divider = el('div', { className: 'pairing-divider' });
  divider.innerHTML = `<span>OR ENTER 6-LETTER CODE</span>`;

  // 3. Manual 6-character Code Inputs
  const inputRow = el('div', { className: 'room-code-input' });
  const inputs: HTMLInputElement[] = [];

  for (let i = 0; i < 6; i++) {
    const input = el('input', {
      type: 'text',
      inputmode: 'text',
      maxlength: '1',
      className: 'code-char mono',
      autocomplete: 'off',
      autocapitalize: 'characters',
    }) as HTMLInputElement;

    input.addEventListener('input', () => {
      input.value = input.value.toUpperCase();
      if (input.value && i < 5) {
        inputs[i + 1].focus();
      }
    });

    input.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Backspace' && !input.value && i > 0) {
        inputs[i - 1].focus();
      }
      if (e.key === 'Enter') {
        const code = inputs.map((inp) => inp.value).join('');
        if (code.length === 6) {
          stopScanner();
          onSubmit(code);
        }
      }
    });

    // Handle full paste into any box
    input.addEventListener('paste', (e: ClipboardEvent) => {
      e.preventDefault();
      const pasted = e.clipboardData?.getData('text') || '';
      const parsed = extractRoomCode(pasted);
      if (parsed) {
        for (let j = 0; j < 6; j++) {
          inputs[j].value = parsed[j] || '';
        }
        stopScanner();
        onSubmit(parsed);
      }
    });

    inputs.push(input);
    inputRow.append(input);
  }

  const submitBtn = el('button', {
    className: 'btn btn-primary w-full mt-md btn-connect-room',
    textContent: 'Connect to Room →',
  });
  submitBtn.addEventListener('click', () => {
    const code = inputs.map((inp) => inp.value).join('');
    if (code.length === 6) {
      stopScanner();
      onSubmit(code);
    } else {
      showToast('Please enter all 6 letters of the room code.');
    }
  });

  container.append(headerRow, titleWrap, scannerCard, divider, inputRow, submitBtn);
  return { element: container, backBtn };
}

// ─── Drop Surface for State A (Right Canvas) ─────────

export interface DropSurfaceOptions {
  onFilesSelected: (files: FileList) => void;
  onTogglePrivacy: (enabled: boolean) => void;
  privacyEnabled: boolean;
  queuedFiles?: File[];
  onRemoveQueuedFile?: (index: number) => void;
}

export function createDropZoneReadySurface(opts: DropSurfaceOptions): HTMLElement {
  const canvas = el('div', { className: 'pairing-drop-surface magnetic-dropzone' });

  const fileInput = el('input', {
    type: 'file',
    multiple: '',
    className: 'file-hidden-input',
    style: 'display: none;',
  }) as HTMLInputElement;

  const folderInput = el('input', {
    type: 'file',
    multiple: '',
    style: 'display: none;',
  }) as HTMLInputElement;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.setAttribute('directory', '');

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      opts.onFilesSelected(fileInput.files);
    }
  });

  folderInput.addEventListener('change', () => {
    if (folderInput.files && folderInput.files.length > 0) {
      opts.onFilesSelected(folderInput.files);
    }
  });

  canvas.append(fileInput, folderInput);

  // Clean Open Drop Surface (Standalone geometric icon, zero decorative circular medallion)
  const centerPrompt = el('div', { className: 'drop-canvas-prompt' });
  const iconWrap = el('div', { className: 'drop-canvas-standalone-icon' });
  iconWrap.innerHTML = iconUpload({ size: 20 });

  const title = el('h3', { className: 'drop-canvas-title', textContent: 'Queue files before connecting' });
  const subtitle = el('p', {
    className: 'drop-canvas-sub text-xs muted',
    textContent: 'Drop anywhere here or browse. Transfers start automatically.',
  });

  const btnRow = el('div', { className: 'drop-canvas-actions' });
  const browseFilesBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary btn-sm btn-choose-files',
  });
  browseFilesBtn.innerHTML = `${iconFile({ size: 14 })} <span>Select Files</span>`;
  browseFilesBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  const browseFolderBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm btn-choose-folder',
  });
  browseFolderBtn.innerHTML = `${iconFolder({ size: 14 })} <span>Select Folder</span>`;
  browseFolderBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    folderInput.click();
  });

  btnRow.append(browseFilesBtn, browseFolderBtn);
  centerPrompt.append(iconWrap, title, subtitle, btnRow);
  canvas.append(centerPrompt);

  // Queued Files Display (if any)
  if (opts.queuedFiles && opts.queuedFiles.length > 0) {
    const queueCard = el('div', { className: 'queued-files-card stack stack-xs' });
    const queueHead = el('div', { className: 'queued-files-head' });
    queueHead.innerHTML = `
      <span class="status-dot connected"></span>
      <span class="font-semibold text-xs">${opts.queuedFiles.length} file(s) ready</span>
    `;
    queueCard.append(queueHead);

    const queueList = el('div', { className: 'queued-files-list' });
    opts.queuedFiles.forEach((f, idx) => {
      const item = el('div', { className: 'queued-file-item row-between' });
      item.innerHTML = `
        <div class="queued-file-info">
          <span class="queued-file-name font-semibold text-xs">${f.name}</span>
          <span class="queued-file-size text-xs muted tabular-nums">· ${formatBytes(f.size)}</span>
        </div>
      `;
      const removeBtn = el('button', {
        type: 'button',
        className: 'btn-remove-queued text-xs muted',
        textContent: '✕',
        title: 'Remove from queue',
      });
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        opts.onRemoveQueuedFile?.(idx);
      });
      item.append(removeBtn);
      queueList.append(item);
    });

    queueCard.append(queueList);
    canvas.append(queueCard);
  }

  // Technical Strip GPS Chip cleanly at bottom of right column
  const footerStrip = el('div', { className: 'drop-canvas-footer' });
  const toggleLabel = el('label', {
    className: `tech-toggle-chip stage-privacy-toggle ${opts.privacyEnabled ? 'is-active' : ''}`,
    title: 'Remove camera and location metadata from photos',
  });
  const checkbox = el('input', {
    type: 'checkbox',
    id: 'toggle-privacy-shield',
    className: 'sr-only toggle-checkbox',
  }) as HTMLInputElement;
  checkbox.checked = opts.privacyEnabled;
  checkbox.addEventListener('change', (e) => {
    e.stopPropagation();
    toggleLabel.classList.toggle('is-active', checkbox.checked);
    opts.onTogglePrivacy(checkbox.checked);
  });
  const dot = el('span', { className: 'tech-chip-dot', 'aria-hidden': 'true' });
  const toggleText = el('span', { className: 'toggle-pill-label text-xs' });
  toggleText.innerHTML = `${iconShield({ size: 12 })} <span>Strip GPS</span>`;
  toggleLabel.append(checkbox, dot, toggleText);
  toggleLabel.addEventListener('click', (e) => e.stopPropagation());
  footerStrip.append(toggleLabel);
  canvas.append(footerStrip);

  canvas.addEventListener('click', () => fileInput.click());
  canvas.addEventListener('dragover', (e) => {
    e.preventDefault();
    canvas.classList.add('dragover');
  });
  canvas.addEventListener('dragleave', () => {
    canvas.classList.remove('dragover');
  });
  canvas.addEventListener('drop', (e) => {
    e.preventDefault();
    canvas.classList.remove('dragover');
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      opts.onFilesSelected(e.dataTransfer.files);
    }
  });

  return canvas;
}

// ─── Unified Connected Workspace (State B) ───────────

export interface WorkspaceCallbacks {
  onSendMessage: (text: string) => void;
  onFilesSelected: (files: FileList) => void;
  onMountFiles?: (files: FileList | File[]) => void;
  onUnmountDrive?: () => void;
  onPullRemoteFile?: (fileId: string) => void;
  onPreviewRemoteFile?: (file: VfsFileEntry) => void;
  onSendClipboard?: () => void;
  onDisconnect: () => void;
}

export interface FileCardController {
  updateProgress: (p: TransferProgress) => void;
  setMetadataStripped?: (stripped: boolean) => void;
  setZeroTrace?: (zeroTrace: boolean) => void;
  setPaused?: (isPaused: boolean, pausedBy?: 'you' | 'peer' | 'sender' | 'receiver') => void;
  setCancelled?: (cancelledBy?: 'you' | 'peer') => void;
  complete: (info: {
    sha256: string;
    onDownload?: () => void;
    isDirectDiskSave?: boolean;
    isMetadataStripped?: boolean;
    isZeroTrace?: boolean;
    onZeroTraceView?: () => void;
  }) => void;
  fail: (err: string) => void;
}

export interface WorkspaceController {
  element: HTMLElement;
  setPeerName: (name: string, role: string) => void;
  setWakeLockActive: (active: boolean) => void;
  addSystemNotice: (text: string) => void;
  addChatMessage: (msg: { sender: string; text: string; timestamp: number; isMine: boolean }) => void;
  addClipboardItem: (item: ClipboardItemData, isMine: boolean) => void;
  addFileTransfer: (opts: {
    fileId?: string;
    fileName: string;
    fileSize: number;
    isMine: boolean;
    isMetadataStripped?: boolean;
    isZeroTrace?: boolean;
    onPause?: () => void;
    onResume?: () => void;
    onCancel?: () => void;
  }) => FileCardController;
  getPrivacyShieldEnabled: () => boolean;
  getZeroTraceEnabled: () => boolean;
  setLocalVfsEntries: (entries: VfsFileEntry[]) => void;
  setRemoteVfsEntries: (entries: VfsFileEntry[]) => void;
  switchTab: (tab: 'activity' | 'drive') => void;
}

function inferShortType(mime: string, name: string): string {
  const ext = name.toLowerCase().split('.').pop() || '';
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'IMAGE';
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv'].includes(ext)) return 'VIDEO';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return 'AUDIO';
  if (mime === 'application/pdf' || ext === 'pdf') return 'PDF';
  if (mime.includes('markdown') || ext === 'md') return 'MD';
  if (mime.includes('json') || ext === 'json') return 'JSON';
  if (mime.includes('csv') || ext === 'csv') return 'CSV';
  if (['zip', 'tar', 'gz', '7z', 'rar'].includes(ext)) return 'ZIP';
  return ext ? ext.toUpperCase() : 'FILE';
}

function renderLocalVfsView(
  container: HTMLElement,
  entries: VfsFileEntry[],
  onUnmount?: () => void,
): void {
  container.innerHTML = '';

  if (entries.length === 0) {
    const hint = el('div', {
      className: 'vfs-local-empty text-xs muted',
      textContent: 'No local files mounted. Use "Mount Files" or "Mount Folder" to let the other device browse items.',
    });
    container.append(hint);
    return;
  }

  const totalBytes = entries.reduce((acc, f) => acc + f.size, 0);
  const card = el('div', { className: 'vfs-local-card' });

  const head = el('div', { className: 'row-between mb-xs' });
  const badge = el('div', { className: 'vfs-local-badge text-xs' });
  badge.innerHTML = `<span class="vfs-local-dot"></span> <span class="tabular-nums font-semibold">${entries.length} items shared (${formatBytes(totalBytes)})</span>`;

  const unmountBtn = el('button', {
    type: 'button',
    className: 'btn btn-ghost btn-xs',
    textContent: 'Stop Sharing',
  });
  unmountBtn.addEventListener('click', () => onUnmount?.());
  head.append(badge, unmountBtn);

  const note = el('div', {
    className: 'text-xs muted',
    textContent: 'The connected device can browse these files and preview or download items on demand.',
  });

  card.append(head, note);
  container.append(card);
}

function renderRemoteVfsView(
  container: HTMLElement,
  entries: VfsFileEntry[],
  peerName: string,
  onPreview?: (f: VfsFileEntry) => void,
  onPull?: (fileId: string) => void,
): void {
  container.innerHTML = '';

  if (entries.length === 0) {
    const empty = el('div', { className: 'vfs-empty-card' });
    empty.innerHTML = `
      <div class="vfs-empty-icon">${iconHardDrive({ size: 24 })}</div>
      <div class="vfs-empty-title font-semibold">No Shared Files Available</div>
      <div class="vfs-empty-desc text-xs muted">When ${peerName} shares files or folders, you can explore them and preview or download items here.</div>
    `;
    container.append(empty);
    return;
  }

  const totalBytes = entries.reduce((acc, f) => acc + f.size, 0);

  const sectionHead = el('div', { className: 'row-between vfs-section-head' });
  const title = el('div', { className: 'vfs-section-title font-semibold text-sm', textContent: `Files on ${peerName}'s Device` });
  const stats = el('div', { className: 'text-xs muted tabular-nums', textContent: `${entries.length} items • ${formatBytes(totalBytes)}` });
  sectionHead.append(title, stats);

  const tableWrap = el('div', { className: 'vfs-table-wrap' });
  const table = el('table', { className: 'vfs-table' });

  const thead = el('thead');
  thead.innerHTML = `
    <tr>
      <th>File / Relative Path</th>
      <th>Type</th>
      <th>Size</th>
      <th style="text-align: right;">Action</th>
    </tr>
  `;

  const tbody = el('tbody');

  for (const f of entries) {
    const tr = el('tr');

    const tdName = el('td');
    const nameEl = el('div', { className: 'vfs-table-filename font-semibold', textContent: f.name });
    const pathEl = el('div', { className: 'vfs-table-path text-xs muted', textContent: f.relativePath });
    tdName.append(nameEl, pathEl);

    const tdType = el('td');
    const typeBadge = el('span', { className: 'vfs-type-tag text-xs', textContent: inferShortType(f.mimeType, f.name) });
    tdType.append(typeBadge);

    const tdSize = el('td', { className: 'text-xs tabular-nums', textContent: formatBytes(f.size) });

    const tdAction = el('td', { className: 'vfs-action-cell', style: 'text-align: right;' });
    if (isPreviewable(f.mimeType, f.name)) {
      const prevBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-xs vfs-btn-preview mr-xs',
        textContent: 'Preview',
      });
      prevBtn.style.marginRight = '6px';
      prevBtn.addEventListener('click', () => onPreview?.(f));
      tdAction.append(prevBtn);
    }

    const pullBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-xs vfs-btn-pull',
      textContent: 'Pull File',
    });
    pullBtn.addEventListener('click', () => onPull?.(f.id));
    tdAction.append(pullBtn);

    tr.append(tdName, tdType, tdSize, tdAction);
    tbody.append(tr);
  }

  table.append(thead, tbody);
  tableWrap.append(table);
  container.append(sectionHead, tableWrap);
}

function getFileTypeSvg(fileName: string): string {
  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'bmp', 'tiff'].includes(ext)) {
    return iconEye({ size: 20 });
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext)) {
    return iconFolder({ size: 20 });
  }
  if (['mp4', 'mov', 'mkv', 'webm', 'avi', 'mp3', 'wav', 'flac', 'm4a'].includes(ext)) {
    return iconPlay({ size: 20 });
  }
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'json', 'csv', 'ts', 'js', 'html', 'css'].includes(ext)) {
    return iconFileText({ size: 20 });
  }
  return iconFile({ size: 20 });
}

export function createConnectedWorkspace(
  initialPeerName: string,
  _initialRole: string,
  callbacks: WorkspaceCallbacks,
  _isPreview: boolean = false,
  roomCode?: string,
  onRenderQR?: (canvas: HTMLCanvasElement) => void
): WorkspaceController {
  const container = el('div', { className: 'app-connected-workspace fade-in' });
  container.setAttribute('data-mobile-view', 'transfers');

  // Helper to build a QR canvas container
  const createQrBox = (size = 152): HTMLElement | null => {
    if (!roomCode) return null;
    const qrCanvas = document.createElement('canvas');
    qrCanvas.width = size;
    qrCanvas.height = size;
    if (onRenderQR) {
      setTimeout(() => onRenderQR(qrCanvas), 20);
    }
    const drawerContent = el('div', { className: 'cdc-drawer-content stack stack-xs text-center' });
    const whiteBox = el('div', { className: 'qr-canvas-white-box qr-canvas-wrap' });
    whiteBox.append(qrCanvas);
    const drawerHint = el('p', { className: 'text-xs muted', textContent: 'Scan to connect' });
    drawerContent.append(whiteBox, drawerHint);
    return drawerContent;
  };

  // ── MOBILE-ONLY 44PX PEER BAR (Single Source of Truth on Mobile) ──
  const mobileConnStripWrap = el('div', { className: 'mobile-connection-strip-wrap' });
  const mobileConnStrip = el('div', { className: 'mobile-connection-strip' });

  const mobPeerLeft = el('div', { className: 'mobile-strip-left' });
  const mobDot = el('span', { className: 'status-dot connected' });
  const mobPeerNameSpan = el('strong', {
    className: 'peer-name mobile-peer-name',
    textContent: initialPeerName || 'Peer Device',
  });
  mobPeerLeft.append(mobDot, mobPeerNameSpan);

  const mobStripRight = el('div', { className: 'mobile-strip-right' });
  const mobRoomCodeBtn = el('button', {
    type: 'button',
    className: 'mobile-room-code mono tabular-nums',
    textContent: formatRoomCodeDisplay(roomCode || 'DIRECT'),
    title: 'Copy room code',
  });
  mobRoomCodeBtn.addEventListener('click', () => {
    if (!roomCode) return;
    void copyTextToClipboard(roomCode).then(() => showToast(`Room code ${formatRoomCodeDisplay(roomCode)} copied`));
  });

  const mobQrBtn = el('button', {
    type: 'button',
    className: 'mobile-strip-icon-btn ghost-icon-btn btn-qr-mobile',
    title: 'Show QR code',
    'aria-label': 'Show QR code',
  });
  mobQrBtn.innerHTML = iconQrCode({ size: 15 });

  const mobDiscBtn = el('button', {
    type: 'button',
    className: 'mobile-strip-icon-btn ghost-icon-btn btn-disconnect-mobile',
    title: 'Disconnect session',
    'aria-label': 'Disconnect session',
  });
  mobDiscBtn.innerHTML = iconX({ size: 15 });
  mobDiscBtn.addEventListener('click', () => callbacks.onDisconnect());

  mobStripRight.append(mobRoomCodeBtn, mobQrBtn, mobDiscBtn);
  mobileConnStrip.append(mobPeerLeft, mobStripRight);
  mobileConnStripWrap.append(mobileConnStrip);

  // ── LEFT SIDEBAR (Desktop 320px Split-Pane + Mobile Tab 2: Live Notes) ──
  const leftStudio = el('aside', { className: 'workspace-left-studio studio-col-left' });

  // 1. Single Source of Truth Peer Card (Desktop)
  const sidebarSessionHeader = el('div', { className: 'sidebar-session-header' });

  const sessionTopRow = el('div', { className: 'session-header-top row-between' });
  const sessionPeerLeft = el('div', { className: 'session-peer-identity' });
  const peerDot = el('span', { className: 'status-dot connected cdc-dot' });
  const peerMeta = el('div', { className: 'session-peer-meta' });
  const peerNameSpan = el('strong', {
    className: 'peer-name font-semibold',
    textContent: initialPeerName || 'Peer Device',
  });
  const latencyText = el('span', { className: 'peer-latency tabular-nums', textContent: '<1ms · Direct' });
  peerMeta.append(peerNameSpan, latencyText);
  sessionPeerLeft.append(peerDot, peerMeta);

  const sessionTopActions = el('div', { className: 'session-top-actions' });
  const detailsToggleBtn = el('button', {
    type: 'button',
    className: 'ghost-icon-btn sidebar-icon-btn btn-conn-details',
    title: 'Connection Diagnostics',
    'aria-label': 'Connection Diagnostics',
    'aria-expanded': 'false',
  });
  detailsToggleBtn.innerHTML = iconInfo({ size: 15 });

  const toggleQrBtn = el('button', {
    type: 'button',
    className: 'ghost-icon-btn sidebar-icon-btn btn-show-qr btn-toggle-compact-qr',
    title: 'Show QR code',
    'aria-label': 'Show QR code',
  });
  toggleQrBtn.innerHTML = iconQrCode({ size: 15 });

  const disconnectBtn = el('button', {
    type: 'button',
    className: 'ghost-icon-btn sidebar-icon-btn btn-disconnect-card',
    title: 'Disconnect session',
    'aria-label': 'Disconnect session',
  });
  disconnectBtn.innerHTML = iconX({ size: 15 });
  disconnectBtn.addEventListener('click', () => callbacks.onDisconnect());

  sessionTopActions.append(detailsToggleBtn, toggleQrBtn, disconnectBtn);
  sessionTopRow.append(sessionPeerLeft, sessionTopActions);

  // Click-to-copy Room Code Pill with subtle 14px Copy Icon
  const sessionRoomRow = el('div', { className: 'session-room-row' });
  const roomCodeBtn = el('button', {
    type: 'button',
    className: 'room-code-chip mono tabular-nums btn-copy-chip',
    title: 'Copy room code',
  });
  const setRoomChipDefault = () => {
    roomCodeBtn.innerHTML = `<span>${formatRoomCodeDisplay(roomCode || 'DIRECT')}</span> ${iconCopy({ size: 14, className: 'chip-copy-icon' })}`;
    roomCodeBtn.classList.remove('is-copied');
  };
  setRoomChipDefault();
  roomCodeBtn.addEventListener('click', () => {
    if (!roomCode) return;
    void copyTextToClipboard(roomCode).then(() => {
      showToast(`Room code ${formatRoomCodeDisplay(roomCode)} copied`);
      roomCodeBtn.innerHTML = `${iconCheck({ size: 14 })} <span>Copied</span>`;
      roomCodeBtn.classList.add('is-copied');
      setTimeout(setRoomChipDefault, 1400);
    });
  });

  sessionRoomRow.append(roomCodeBtn);

  // Crisp Floating Monospace Connection Diagnostics Popover
  const detailsAccordion = el('div', { className: 'connection-details-popover', role: 'dialog', 'aria-label': 'Connection Diagnostics' });
  detailsAccordion.style.display = 'none';
  detailsAccordion.innerHTML = `
    <div class="conn-details-head row-between">
      <span class="conn-details-title">Diagnostics</span>
      <span class="conn-details-opfs"><span class="status-dot connected"></span> Direct</span>
    </div>
    <div class="storage-metrics-grid mono">
      <div class="storage-metric-row">
        <span class="metric-label">Route</span>
        <span class="metric-val tabular-nums">Direct P2P (ICE)</span>
      </div>
      <div class="storage-metric-row">
        <span class="metric-label">RTT</span>
        <span class="metric-val tabular-nums">&lt;1 ms</span>
      </div>
      <div class="storage-metric-row">
        <span class="metric-label">Channels</span>
        <span class="metric-val tabular-nums">4x Ordered DC</span>
      </div>
      <div class="storage-metric-row">
        <span class="metric-label">DTLS</span>
        <span class="metric-val tabular-nums">DTLS 1.3 · E2E</span>
      </div>
      <div class="storage-metric-row">
        <span class="metric-label">OPFS</span>
        <span class="storage-metric-val opfs-storage-val tabular-nums" id="opfs-storage-val">Active</span>
      </div>
    </div>
  `;

  let isDetailsOpen = false;
  const setDetailsOpen = (open: boolean) => {
    isDetailsOpen = open;
    detailsAccordion.style.display = isDetailsOpen ? 'block' : 'none';
    detailsToggleBtn.classList.toggle('active', isDetailsOpen);
    detailsToggleBtn.setAttribute('aria-expanded', String(isDetailsOpen));
  };
  detailsToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setDetailsOpen(!isDetailsOpen);
  });
  document.addEventListener('click', (e) => {
    if (isDetailsOpen && !detailsAccordion.contains(e.target as Node) && !detailsToggleBtn.contains(e.target as Node)) {
      setDetailsOpen(false);
    }
  });

  // Open crisp QR modal when QR trigger is clicked
  const openQrModal = () => {
    if (!roomCode) return;
    const existing = document.querySelector('.qr-modal-backdrop');
    if (existing) existing.remove();

    const backdrop = el('div', { className: 'qr-modal-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Room QR Code' });
    const modal = el('div', { className: 'qr-modal-card' });

    const head = el('div', { className: 'qr-modal-head row-between' });
    const title = el('span', { className: 'font-semibold text-sm', textContent: 'Connect another device' });
    const closeBtn = el('button', { type: 'button', className: 'qr-modal-close', 'aria-label': 'Close QR modal' });
    closeBtn.innerHTML = iconX({ size: 14 });
    head.append(title, closeBtn);

    const qrContent = createQrBox(176);
    const codeRow = el('div', { className: 'qr-modal-code-row' });
    codeRow.innerHTML = `<span class="text-xs muted">Room Code</span><span class="mono tabular-nums font-semibold">${roomCode}</span>`;

    modal.append(head);
    if (qrContent) modal.append(qrContent);
    modal.append(codeRow);
    backdrop.append(modal);
    document.body.append(backdrop);

    const closeModal = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onKeyDown);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    closeBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });
    document.addEventListener('keydown', onKeyDown);
  };

  mobQrBtn.addEventListener('click', openQrModal);
  toggleQrBtn.addEventListener('click', openQrModal);

  sidebarSessionHeader.append(sessionTopRow, sessionRoomRow, detailsAccordion);

  // ── MAIN SHARING STAGE (Right Pane on Desktop; Tab 1 & Tab 3 on Mobile) ──
  const mainStage = el('div', { className: 'connected-main-stage' });

  // Top Segmented Switcher (Transfers | Shared Folder)
  const tabBarOuter = el('div', { className: 'workspace-tab-bar-outer' });
  const tabRow = el('div', { className: 'workspace-tab-row segmented-pill-nav' });
  const activityTabBtn = el('button', {
    type: 'button',
    className: 'workspace-tab-btn active',
  });
  activityTabBtn.setAttribute('data-tab', 'activity');
  activityTabBtn.innerHTML = `<span>Transfers<span class="sr-only"> &amp; Activity</span></span>`;

  const driveTabBtn = el('button', {
    type: 'button',
    className: 'workspace-tab-btn',
  });
  driveTabBtn.setAttribute('data-tab', 'drive');
  const driveTabTitle = el('span', {}, 'Shared Folder');
  const driveTabBadge = el('span', { className: 'vfs-tab-badge tabular-nums' });
  driveTabBadge.style.display = 'none';
  driveTabBtn.append(driveTabTitle, driveTabBadge);

  tabRow.append(activityTabBtn, driveTabBtn);
  tabBarOuter.append(tabRow);
  mainStage.append(tabBarOuter);

  // Hidden File Inputs
  const fileInput = el('input', {
    type: 'file',
    multiple: '',
    className: 'file-hidden-input',
    style: 'display: none;',
  }) as HTMLInputElement;

  const folderInput = el('input', {
    type: 'file',
    multiple: '',
    style: 'display: none;',
  }) as HTMLInputElement;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.setAttribute('directory', '');

  let isMountMode = false;
  const handleIncomingFiles = (files: FileList) => {
    if (isMountMode || drivePanel.style.display !== 'none') {
      callbacks.onMountFiles?.(files);
      switchTab('drive');
    } else {
      callbacks.onFilesSelected(files);
    }
  };

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      handleIncomingFiles(fileInput.files);
      fileInput.value = '';
    }
  });

  folderInput.addEventListener('change', () => {
    if (folderInput.files && folderInput.files.length > 0) {
      handleIncomingFiles(folderInput.files);
      folderInput.value = '';
    }
  });

  // Panels
  const activityPanel = el('div', { className: 'workspace-panel activity-panel' });
  activityPanel.setAttribute('data-has-transfers', 'false');
  const drivePanel = el('div', { className: 'workspace-panel drive-panel' });
  drivePanel.style.display = 'none';

  // Anchored Native Translucent Mobile Bottom Navigation Bar (Transfers | Live Notes | Shared Folder)
  const mobileBottomNav = el('nav', {
    className: 'mobile-bottom-nav',
    'aria-label': 'Workspace navigation',
  });

  const mobTransfersBtn = el('button', {
    type: 'button',
    className: 'mobile-tab-btn active',
    'data-mobile-tab': 'transfers',
  });
  const mobTransfersIcon = el('span', { className: 'mobile-tab-icon' });
  mobTransfersIcon.innerHTML = iconShare({ size: 20, filled: true });
  mobTransfersBtn.append(mobTransfersIcon, el('span', { className: 'mobile-tab-label', textContent: 'Transfers' }));

  const mobChatBtn = el('button', {
    type: 'button',
    className: 'mobile-tab-btn',
    'data-mobile-tab': 'chat',
  });
  const mobChatIcon = el('span', { className: 'mobile-tab-icon' });
  mobChatIcon.innerHTML = iconMessageSquare({ size: 20, filled: false });
  const mobNotesDot = el('span', { className: 'mobile-notes-dot', 'aria-hidden': 'true' });
  mobNotesDot.style.display = 'none';
  mobChatBtn.append(mobChatIcon, el('span', { className: 'mobile-tab-label', textContent: 'Live Notes' }), mobNotesDot);

  const mobDriveBtn = el('button', {
    type: 'button',
    className: 'mobile-tab-btn',
    'data-mobile-tab': 'drive',
  });
  const mobDriveIcon = el('span', { className: 'mobile-tab-icon' });
  mobDriveIcon.innerHTML = iconHardDrive({ size: 20, filled: false });
  const mobDriveBadge = el('span', { className: 'mobile-tab-badge tabular-nums' });
  mobDriveBadge.style.display = 'none';
  mobDriveBtn.append(mobDriveIcon, el('span', { className: 'mobile-tab-label', textContent: 'Shared Folder' }), mobDriveBadge);

  mobileBottomNav.append(mobTransfersBtn, mobChatBtn, mobDriveBtn);

  const updateMobileTabIcons = (view: 'transfers' | 'chat' | 'drive') => {
    mobTransfersIcon.innerHTML = iconShare({ size: 20, filled: view === 'transfers' });
    mobChatIcon.innerHTML = iconMessageSquare({ size: 20, filled: view === 'chat' });
    mobDriveIcon.innerHTML = iconHardDrive({ size: 20, filled: view === 'drive' });
  };

  const animateViewEnter = (target: HTMLElement) => {
    target.classList.remove('view-enter');
    void target.offsetWidth;
    target.classList.add('view-enter');
  };

  function setMobileView(view: 'transfers' | 'chat' | 'drive') {
    mobTransfersBtn.classList.toggle('active', view === 'transfers');
    mobChatBtn.classList.toggle('active', view === 'chat');
    mobDriveBtn.classList.toggle('active', view === 'drive');
    updateMobileTabIcons(view);
    container.setAttribute('data-mobile-view', view);
    if (view === 'transfers') {
      switchTab('activity', true);
      animateViewEnter(activityPanel);
    } else if (view === 'drive') {
      switchTab('drive', true);
      animateViewEnter(drivePanel);
    } else {
      mobNotesDot.style.display = 'none';
      animateViewEnter(rightDrawer);
    }
  }

  mobTransfersBtn.addEventListener('click', () => setMobileView('transfers'));
  mobChatBtn.addEventListener('click', () => setMobileView('chat'));
  mobDriveBtn.addEventListener('click', () => setMobileView('drive'));

  function switchTab(tab: 'activity' | 'drive', fromMobile = false) {
    if (tab === 'activity') {
      activityTabBtn.classList.add('active');
      driveTabBtn.classList.remove('active');
      activityPanel.style.display = 'flex';
      drivePanel.style.display = 'none';
      isMountMode = false;
      animateViewEnter(activityPanel);
      if (!fromMobile && container.getAttribute('data-mobile-view') !== 'chat') {
        mobTransfersBtn.classList.add('active');
        mobDriveBtn.classList.remove('active');
        container.setAttribute('data-mobile-view', 'transfers');
      }
    } else {
      driveTabBtn.classList.add('active');
      activityTabBtn.classList.remove('active');
      activityPanel.style.display = 'none';
      drivePanel.style.display = 'flex';
      isMountMode = true;
      animateViewEnter(drivePanel);
      if (!fromMobile && container.getAttribute('data-mobile-view') !== 'chat') {
        mobDriveBtn.classList.add('active');
        mobTransfersBtn.classList.remove('active');
        container.setAttribute('data-mobile-view', 'drive');
      }
    }
  }

  activityTabBtn.addEventListener('click', () => switchTab('activity'));
  driveTabBtn.addEventListener('click', () => switchTab('drive'));

  // ── ACTIVITY PANEL CONTENT (Open Full-Canvas Drop Target + Crisp Transfer List) ──
  const activityInner = el('div', { className: 'stage-content-inner' });

  const dropToggles = el('div', { className: 'stage-dropzone-toggles row-center gap-md' });

  const privacyPill = el('label', {
    className: 'tech-toggle-chip stage-privacy-toggle is-active',
    title: 'Remove camera and location metadata from photos before sending',
  });
  const privacyCheckbox = el('input', {
    type: 'checkbox',
    id: 'toggle-privacy-shield',
    className: 'sr-only toggle-checkbox',
  }) as HTMLInputElement;
  privacyCheckbox.checked = true;
  privacyCheckbox.addEventListener('change', (e) => {
    e.stopPropagation();
    privacyShieldChecked = privacyCheckbox.checked;
    privacyPill.classList.toggle('is-active', privacyCheckbox.checked);
  });
  const privacyDot = el('span', { className: 'tech-chip-dot', 'aria-hidden': 'true' });
  const privacyLabel = el('span', { className: 'toggle-pill-label text-xs' });
  privacyLabel.innerHTML = `${iconShield({ size: 12 })} <span>Strip GPS</span>`;
  privacyPill.append(privacyCheckbox, privacyDot, privacyLabel);
  privacyPill.addEventListener('click', (e) => e.stopPropagation());

  const zeroTracePill = el('label', {
    className: 'tech-toggle-chip stage-zero-trace-toggle',
    title: 'Ephemeral view-only mode: preview directly in memory without saving to disk',
  });
  const zeroTraceCheckbox = el('input', {
    type: 'checkbox',
    id: 'toggle-zero-trace',
    className: 'sr-only toggle-checkbox',
  }) as HTMLInputElement;
  zeroTraceCheckbox.checked = false;
  zeroTraceCheckbox.addEventListener('change', (e) => {
    e.stopPropagation();
    zeroTracePill.classList.toggle('is-active', zeroTraceCheckbox.checked);
  });
  const zeroTraceDot = el('span', { className: 'tech-chip-dot', 'aria-hidden': 'true' });
  const zeroTraceLabel = el('span', { className: 'toggle-pill-label text-xs' });
  zeroTraceLabel.innerHTML = `${iconEye({ size: 12 })} <span>Auto-clear</span>`;
  zeroTracePill.append(zeroTraceCheckbox, zeroTraceDot, zeroTraceLabel);
  zeroTracePill.addEventListener('click', (e) => e.stopPropagation());

  dropToggles.append(privacyPill, zeroTracePill);

  // Top sub-header: Segmented Tabs (Transfers | Shared Folder)
  const topSubHeader = el('div', { className: 'workspace-top-subbar' });
  topSubHeader.append(tabRow);
  tabBarOuter.append(topSubHeader);

  const dropzone = el('div', { className: 'stage-dropzone' });
  dropzone.innerHTML = `
    <div class="stage-dropzone-lead">
      <div class="stage-dropzone-standalone-icon">${iconUpload({ size: 20 })}</div>
      <div class="stage-dropzone-text">
        <div class="stage-dropzone-title">Drop files or folders anywhere</div>
        <div class="stage-dropzone-sub text-xs muted">or press <kbd>Ctrl+V</kbd> to paste</div>
      </div>
    </div>
  `;

  const dropActions = el('div', { className: 'stage-dropzone-actions' });
  const browseFilesBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary btn-sm stage-dropzone-btn btn-choose-files',
  });
  browseFilesBtn.innerHTML = `${iconFile({ size: 14 })} <span>Select Files</span>`;
  browseFilesBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isMountMode = false;
    fileInput.click();
  });

  const browseFolderBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm btn-choose-folder',
  });
  browseFolderBtn.innerHTML = `${iconFolder({ size: 14 })} <span class="label-full">Select Folder</span><span class="label-compact-mobile">Folder</span>`;
  browseFolderBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isMountMode = false;
    folderInput.click();
  });

  dropActions.append(browseFilesBtn, browseFolderBtn);
  dropzone.append(dropActions);

  dropzone.addEventListener('click', () => fileInput.click());

  // Make entire open main canvas act as a smooth drop surface
  let panelDragCount = 0;
  activityPanel.addEventListener('dragenter', (e) => {
    e.preventDefault();
    panelDragCount++;
    activityPanel.classList.add('dragover');
    dropzone.classList.add('dragover');
  });
  activityPanel.addEventListener('dragover', (e) => {
    e.preventDefault();
    activityPanel.classList.add('dragover');
    dropzone.classList.add('dragover');
  });
  activityPanel.addEventListener('dragleave', () => {
    panelDragCount = Math.max(0, panelDragCount - 1);
    if (panelDragCount === 0) {
      activityPanel.classList.remove('dragover');
      dropzone.classList.remove('dragover');
    }
  });
  activityPanel.addEventListener('drop', (e) => {
    e.preventDefault();
    panelDragCount = 0;
    activityPanel.classList.remove('dragover');
    dropzone.classList.remove('dragover');
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      handleIncomingFiles(e.dataTransfer.files);
    }
  });

  // Transfer Progress Table (Hidden when empty)
  const transfersSection = el('div', { className: 'transfers-section' });
  transfersSection.style.display = 'none';

  const transfersHeader = el('div', { className: 'transfers-section-header row-between' });
  const transfersTitle = el('span', { className: 'transfers-section-title', textContent: 'Transfers' });
  const transfersHeaderRight = el('div', { className: 'transfers-header-right' });
  const transfersCountEl = el('span', { className: 'transfers-section-count tabular-nums', textContent: '0 items' });
  const completedDownloads: Array<() => void> = [];
  const saveAllBtn = el('button', {
    type: 'button',
    className: 'btn-secondary btn-save-all text-xs',
    textContent: 'Save All',
  });
  saveAllBtn.style.display = 'none';
  saveAllBtn.addEventListener('click', () => {
    completedDownloads.forEach((fn, idx) => {
      setTimeout(() => fn(), idx * 140);
    });
  });
  transfersHeaderRight.append(transfersCountEl, saveAllBtn);
  transfersHeader.append(transfersTitle, transfersHeaderRight);

  const transfersTableSurface = el('div', { className: 'transfers-table-surface' });
  const transferQueueHeader = el('div', { className: 'transfer-queue-header', 'aria-hidden': 'true' });
  transferQueueHeader.innerHTML = `
    <span class="tq-col tq-col-name">Name</span>
    <span class="tq-col tq-col-size">Size</span>
    <span class="tq-col tq-col-speed">Speed</span>
    <span class="tq-col tq-col-status">Status</span>
  `;

  let transferCount = 0;
  const fileFeed = el('div', { className: 'transfer-feed stack stack-sm' });
  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      activityPanel.scrollTop = activityPanel.scrollHeight;
    });
  };

  transfersTableSurface.append(transferQueueHeader, fileFeed);
  transfersSection.append(transfersHeader, transfersTableSurface);
  activityInner.append(dropzone, dropToggles, transfersSection);
  activityPanel.append(activityInner);

  // ── VIRTUAL DRIVE PANEL LAYOUT (Tab 3 on Mobile + Desktop Tab) ──
  const driveInner = el('div', { className: 'stage-content-inner' });

  const driveTopBar = el('div', { className: 'vfs-top-bar row-between' });
  const driveBarLeft = el('div');
  const driveBarTitle = el('div', { className: 'vfs-top-title font-semibold text-sm', textContent: 'Browse Files on Other Device' });
  const driveBarSub = el('div', { className: 'text-xs muted', textContent: 'Selectively preview or pull items' });
  driveBarLeft.append(driveBarTitle, driveBarSub);

  const mountActions = el('div', { className: 'vfs-mount-actions' });
  const mountFilesBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
  });
  mountFilesBtn.innerHTML = `${iconFile({ size: 13 })} <span>Mount Files</span>`;
  mountFilesBtn.addEventListener('click', () => {
    isMountMode = true;
    fileInput.click();
  });

  const mountFolderBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
  });
  mountFolderBtn.innerHTML = `${iconFolder({ size: 13 })} <span>Mount Folder</span>`;
  mountFolderBtn.addEventListener('click', () => {
    isMountMode = true;
    folderInput.click();
  });

  mountActions.append(mountFilesBtn, mountFolderBtn, fileInput, folderInput);
  driveTopBar.append(driveBarLeft, mountActions);

  const localVfsContainer = el('div', { className: 'vfs-local-container' });
  const remoteVfsContainer = el('div', { className: 'vfs-remote-container' });

  // Collapsible Storage & Performance Accordion inside Virtual Drive (Collapsed by default)
  const driveStorageDetails = el('details', { className: 'drive-storage-details' });
  driveStorageDetails.innerHTML = `
    <summary class="drive-storage-summary">
      <span class="drive-storage-summary-left">
        <span class="drive-storage-chevron">${iconChevronDown({ size: 14 })}</span>
        <span>Storage &amp; Performance</span>
      </span>
      <span class="drive-storage-summary-status"><span class="status-dot connected"></span> OPFS Active</span>
    </summary>
    <div class="drive-storage-body">
      <div class="storage-metric-row">
        <span class="metric-label">Available Storage</span>
        <span class="storage-metric-val opfs-storage-val tabular-nums">Estimating...</span>
      </div>
      <div class="storage-metric-row">
        <span class="metric-label">Active Buffer</span>
        <span class="metric-val tabular-nums">64 KB Multi-Channel Chunks</span>
      </div>
      <div class="storage-metric-row">
        <span class="metric-label">Transport Protocol</span>
        <span class="metric-val tabular-nums">WebRTC DTLS 1.3 · 0 Relays</span>
      </div>
    </div>
  `;

  driveInner.append(driveTopBar, localVfsContainer, remoteVfsContainer, driveStorageDetails);
  drivePanel.append(driveInner);
  mainStage.append(activityPanel, drivePanel);

  // Populate live OPFS storage estimate across both desktop & mobile collapsible panels
  const updateStorageEstimateText = (text: string) => {
    container.querySelectorAll('.opfs-storage-val').forEach((node) => {
      node.textContent = text;
    });
  };

  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    navigator.storage.estimate().then((est) => {
      if (est.quota) {
        const avail = Math.max(0, est.quota - (est.usage || 0));
        updateStorageEstimateText(`${formatBytes(avail)} Available`);
      } else {
        updateStorageEstimateText('50+ GB Available');
      }
    }).catch(() => {
      updateStorageEstimateText('50+ GB Available');
    });
  } else {
    updateStorageEstimateText('50+ GB Available');
  }

  // ── LIVE NOTES & LINKS (Sidebar Pane on Desktop; Full-Height Tab 2 on Mobile) ──
  const rightDrawer = el('div', { className: 'connected-notes-drawer' });

  const drawerHeader = el('div', { className: 'drawer-header row-between' });
  const drawerHeaderLeft = el('div', { className: 'drawer-header-left' });

  const mobileBackBtn = el('button', {
    type: 'button',
    className: 'btn-mobile-notes-back',
    title: 'Back to Files',
    'aria-label': 'Back to Files',
  });
  mobileBackBtn.innerHTML = `${iconArrowLeft({ size: 15 })} <span>Files</span>`;
  mobileBackBtn.addEventListener('click', () => setMobileView('transfers'));

  const drawerTitleGroup = el('div', { className: 'drawer-title-group' });
  const drawerTitle = el('div', { className: 'drawer-title font-semibold text-sm', textContent: 'Live Notes' });
  drawerTitleGroup.append(drawerTitle);
  drawerHeaderLeft.append(mobileBackBtn, drawerTitleGroup);

  const clipboardBtn = el('button', {
    type: 'button',
    className: 'ghost-text-btn btn-clipboard-sync text-xs',
    title: 'Share clipboard content with peer',
    textContent: 'Sync Clipboard',
  });
  clipboardBtn.addEventListener('click', () => {
    callbacks.onSendClipboard?.();
  });
  drawerHeader.append(drawerHeaderLeft, clipboardBtn);

  const chatFeed = el('div', { className: 'chat-feed' });
  const scrollToChatBottom = () => {
    requestAnimationFrame(() => {
      chatFeed.scrollTop = chatFeed.scrollHeight;
    });
  };

  // Linear-Style Anchored Bottom Console Composer
  const inputRow = el('div', { className: 'chat-input-row chat-composer' });

  const textInput = el('input', {
    type: 'text',
    className: 'chat-input',
    placeholder: 'Write a note or paste a link...',
    autocomplete: 'off',
  }) as HTMLInputElement;

  const composerToolbar = el('div', { className: 'chat-composer-toolbar' });
  const composerLeft = el('div', { className: 'chat-composer-actions-left' });

  const attachBtn = el('button', {
    className: 'btn-attach',
    type: 'button',
    title: 'Attach file to send',
  });
  attachBtn.innerHTML = `${iconPaperclip({ size: 13 })} <span>Attach</span>`;
  attachBtn.addEventListener('click', () => fileInput.click());

  const pasteBtn = el('button', {
    type: 'button',
    className: 'btn-paste-note text-xs',
    title: 'Paste text from clipboard',
  });
  pasteBtn.innerHTML = `${iconCopy({ size: 12 })} <span>Paste</span>`;
  pasteBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        textInput.value = (textInput.value ? textInput.value + ' ' : '') + text;
        textInput.focus();
        showToast('Pasted from clipboard!');
      }
    } catch {
      textInput.focus();
    }
  });

  composerLeft.append(attachBtn, pasteBtn);

  const sendBtn = el('button', {
    className: 'btn btn-primary chat-send-btn',
    textContent: 'Send',
    type: 'button',
  });

  const handleSend = () => {
    const text = textInput.value.trim();
    if (!text) return;
    callbacks.onSendMessage(text);
    textInput.value = '';
    textInput.focus();
  };

  sendBtn.addEventListener('click', handleSend);
  textInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSend();
    }
  });

  composerToolbar.append(composerLeft, sendBtn);
  inputRow.append(textInput, composerToolbar);
  rightDrawer.append(drawerHeader, chatFeed, inputRow);

  // Quiet Trust Status Line pinned cleanly at sidebar footer
  const sidebarTrustFooter = el('div', { className: 'sidebar-trust-footer' });
  sidebarTrustFooter.innerHTML = `<span class="workspace-e2e-badge">${iconLock({ size: 11 })} <span>Encrypted Direct P2P</span></span>`;

  leftStudio.append(sidebarSessionHeader, rightDrawer, sidebarTrustFooter);

  const rightStudio = el('main', { className: 'workspace-right-studio studio-col-right' });
  rightStudio.append(mainStage);

  container.append(mobileConnStripWrap, leftStudio, rightStudio, mobileBottomNav);

  let localVfsList: VfsFileEntry[] = [];
  let remoteVfsList: VfsFileEntry[] = [];
  let currentPeerName = initialPeerName;
  let privacyShieldChecked = true;

  function updateLocalView() {
    renderLocalVfsView(localVfsContainer, localVfsList, callbacks.onUnmountDrive);
  }

  function updateRemoteView() {
    renderRemoteVfsView(
      remoteVfsContainer,
      remoteVfsList,
      currentPeerName,
      callbacks.onPreviewRemoteFile,
      callbacks.onPullRemoteFile,
    );
    if (remoteVfsList.length > 0) {
      const countStr = String(remoteVfsList.length);
      driveTabBadge.textContent = countStr;
      driveTabBadge.style.display = 'inline-flex';
      mobDriveBadge.textContent = countStr;
      mobDriveBadge.style.display = 'inline-flex';
    } else {
      driveTabBadge.style.display = 'none';
      mobDriveBadge.style.display = 'none';
    }
  }

  updateLocalView();
  updateRemoteView();

  return {
    element: container,
    setPeerName(name: string, _role: string) {
      currentPeerName = name;
      peerNameSpan.textContent = name;
      mobPeerNameSpan.textContent = name;
      document.querySelectorAll('.peer-name').forEach((n) => {
        n.textContent = name;
      });
      updateRemoteView();
    },
    setWakeLockActive(_active: boolean) {},
    setLocalVfsEntries(entries: VfsFileEntry[]) {
      localVfsList = entries;
      updateLocalView();
    },
    setRemoteVfsEntries(entries: VfsFileEntry[]) {
      remoteVfsList = entries;
      updateRemoteView();
    },
    switchTab(tab: 'activity' | 'drive') {
      switchTab(tab);
    },
    addSystemNotice(text: string) {
      const notice = el('div', { className: 'system-notice text-xs', textContent: text });
      chatFeed.append(notice);
      scrollToChatBottom();
    },
    addChatMessage(msg: { sender: string; text: string; timestamp: number; isMine: boolean }) {
      const row = el('div', { className: `chat-msg ${msg.isMine ? 'mine' : 'peer'}` });

      const bubble = el('div', { className: 'chat-bubble' });
      const body = el('div', { className: 'chat-bubble-body' });
      renderNoteTextWithLinks(body, msg.text);

      // Inside-bubble bottom-right metadata: subtle Copy trigger + timestamp + delivery tick
      const footer = el('div', { className: 'chat-bubble-footer' });

      const copyNoteBtn = el('button', {
        type: 'button',
        className: 'btn-copy-note text-xs',
        title: 'Copy note text',
        'aria-label': 'Copy note text',
      });
      copyNoteBtn.innerHTML = `${iconCopy({ size: 11 })}`;
      copyNoteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const ok = await copyTextToClipboard(msg.text);
        if (ok) {
          copyNoteBtn.innerHTML = `${iconCheck({ size: 11 })}`;
          copyNoteBtn.classList.add('copied');
          showToast('Note copied to clipboard!');
          setTimeout(() => {
            copyNoteBtn.innerHTML = `${iconCopy({ size: 11 })}`;
            copyNoteBtn.classList.remove('copied');
          }, 1500);
        } else {
          showToast('Failed to copy to clipboard.');
        }
      });

      const time = el('span', { className: 'chat-time tabular-nums', textContent: formatTime(msg.timestamp) });
      footer.append(copyNoteBtn, time);

      if (msg.isMine) {
        const ticks = el('span', { className: 'chat-read-ticks', textContent: '✓✓', title: 'Delivered via direct P2P channel' });
        footer.append(ticks);
      }

      bubble.append(body, footer);
      row.append(bubble);

      chatFeed.append(row);
      if (!msg.isMine && container.getAttribute('data-mobile-view') !== 'chat') {
        mobNotesDot.style.display = 'block';
      }
      scrollToChatBottom();
    },
    getPrivacyShieldEnabled() {
      return privacyShieldChecked;
    },
    getZeroTraceEnabled() {
      return zeroTraceCheckbox.checked;
    },
    addClipboardItem(item: ClipboardItemData, isMine: boolean) {
      const row = el('div', { className: `chat-msg ${isMine ? 'mine' : 'peer'}` });

      const card = el('div', { className: 'clipboard-sync-card' });
      const head = el('div', { className: 'clipboard-card-head row-between' });
      const typeBadge = el('span', {
        className: `clipboard-type-badge ${item.type} text-xs`,
      });
      const typeIcon = item.type === 'code' ? iconTerminal({ size: 12 }) : item.type === 'url' ? iconShare({ size: 12 }) : iconFileText({ size: 12 });
      typeBadge.innerHTML = `${typeIcon} <span>${item.type.toUpperCase()}</span>`;
      const time = el('span', { className: 'chat-time tabular-nums', textContent: formatTime(item.timestamp) });
      head.append(typeBadge, time);

      const content = el('div', {
        className: 'clipboard-card-content text-xs',
        textContent: item.content,
      });

      const actions = el('div', { className: 'clipboard-card-actions' });
      const copyBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm btn-copy-clipboard',
      });
      copyBtn.innerHTML = `${iconCopy({ size: 13 })} <span>Copy</span>`;
      copyBtn.addEventListener('click', async () => {
        const ok = await copyTextToClipboard(item.content);
        if (ok) {
          showToast('Copied to clipboard!');
        } else {
          showToast('Failed to copy to clipboard.');
        }
      });

      actions.append(copyBtn);
      card.append(head, content, actions);
      row.append(card);

      chatFeed.append(row);
      if (!isMine && container.getAttribute('data-mobile-view') !== 'chat') {
        mobNotesDot.style.display = 'block';
      }
      scrollToChatBottom();
    },

    addFileTransfer(opts: {
      fileId?: string;
      fileName: string;
      fileSize: number;
      isMine: boolean;
      isMetadataStripped?: boolean;
      isZeroTrace?: boolean;
      onPause?: () => void;
      onResume?: () => void;
      onCancel?: () => void;
    }): FileCardController {
      let isMetadataStripped = !!opts.isMetadataStripped;
      let isZeroTrace = !!opts.isZeroTrace;

      const row = el('div', { className: `chat-msg ${opts.isMine ? 'mine' : 'peer'} feed-file-row` });
      const card = el('div', { className: 'feed-file precision-transfer-card' });

      // Subtle Background Progress Sweep
      const sweep = el('div', { className: 'feed-file-sweep' });
      sweep.style.width = '0%';

      // 4-Column Transfer Queue Table Row: Name | Size | Speed | Status
      const tableRow = el('div', { className: 'feed-file-table-row' });

      // Col 1: Name + Type Icon + Direction & Privacy Badges
      const colName = el('div', { className: 'tq-cell tq-cell-name feed-file-top-left row-start gap-sm' });
      const iconBox = el('div', { className: 'feed-file-type-box feed-file-icon' });
      iconBox.innerHTML = getFileTypeSvg(opts.fileName);

      const titleWrap = el('div', { className: 'feed-file-title-wrap feed-file-info stack stack-xs' });
      const nameLine = el('div', { className: 'feed-file-name-line row-start gap-xs' });
      const nameEl = el('span', { className: 'feed-file-name font-semibold', textContent: opts.fileName });
      nameEl.setAttribute('title', opts.fileName);

      const directionBadge = el('span', {
        className: `feed-file-direction-badge ${opts.isMine ? 'sending' : 'receiving'}`,
        textContent: opts.isMine ? 'Sending' : 'Receiving',
      });
      nameLine.append(nameEl, directionBadge);

      const tagsRow = el('div', { className: 'feed-file-tags-row row-start gap-xs' });
      const privacyBadge = el('span', {
        className: 'safety-badge safe file-badge-privacy-shield text-xs',
        title: 'Location details and camera tags were removed.',
      });
      privacyBadge.innerHTML = `${iconShield({ size: 11 })} <span>Location Hidden</span>`;
      privacyBadge.style.display = isMetadataStripped ? 'inline-flex' : 'none';

      const zeroTraceBadge = el('span', {
        className: 'safety-badge warning file-badge-zero-trace text-xs',
        title: 'Ephemeral view-only mode: preview directly in memory without saving to disk',
      });
      zeroTraceBadge.innerHTML = `${iconEye({ size: 11 })} <span>Zero-Trace</span>`;
      zeroTraceBadge.style.display = isZeroTrace ? 'inline-flex' : 'none';

      const initialSafety = inspectFileSafety(opts.fileName, opts.fileSize);
      if (initialSafety.riskLevel !== 'safe') {
        const badge = el('span', {
          className: `safety-badge ${initialSafety.riskLevel} text-xs`,
          textContent: initialSafety.badgeLabel,
          title: initialSafety.reason,
        });
        tagsRow.append(badge);
      }
      tagsRow.append(privacyBadge, zeroTraceBadge);

      // Mobile-only compact 2nd-line summary: "10.0 MB · 5.7 MB/s · ✓ Verified"
      const mobInlineMeta = el('div', { className: 'mob-inline-meta tabular-nums' });
      const mobSizeSpan = el('span', { className: 'mob-meta-size', textContent: formatBytes(opts.fileSize) });
      const mobSpeedSpan = el('span', { className: 'mob-meta-speed', textContent: '0 B/s' });
      const mobStatusSpan = el('span', { className: 'mob-meta-status' });
      mobStatusSpan.style.display = 'none';
      mobInlineMeta.append(mobSizeSpan, el('span', { className: 'mob-meta-sep', textContent: '·' }), mobSpeedSpan, mobStatusSpan);

      titleWrap.append(nameLine, mobInlineMeta, tagsRow);
      colName.append(iconBox, titleWrap);

      // Col 2: Size
      const colSize = el('div', { className: 'tq-cell tq-cell-size feed-file-top-right' });
      const sizeEl = el('span', { className: 'feed-file-size tabular-nums', textContent: formatBytes(opts.fileSize) });
      colSize.append(sizeEl);

      // Col 3: Speed + ETA
      const colSpeed = el('div', { className: 'tq-cell tq-cell-speed feed-file-stats tabular-nums text-xs' });
      const speedEl = el('span', { className: 'tabular-nums feed-file-speed', textContent: '0 B/s' });
      const etaEl = el('span', { className: 'tabular-nums feed-file-eta muted', textContent: 'Starting...' });
      colSpeed.append(speedEl, etaEl);

      // Col 4: Status (Active % + Pause/Cancel Controls, or Verified + Download Action)
      const colStatus = el('div', { className: 'tq-cell tq-cell-status' });

      const activeStatusGroup = el('div', { className: 'feed-file-active-status' });
      const percentEl = el('span', { className: 'tabular-nums font-semibold feed-file-pct', textContent: '0%' });

      const controls = el('div', { className: 'feed-file-controls row-end gap-xs' });
      const statusBadge = el('span', { className: 'feed-file-status-badge text-xs' });
      statusBadge.style.display = 'none';

      const btnPause = el('button', {
        type: 'button',
        className: 'btn-file-control btn-control-pause text-xs',
        title: 'Pause file transfer',
      });
      btnPause.innerHTML = `${iconPause({ size: 12 })} <span>Pause</span>`;

      const btnResume = el('button', {
        type: 'button',
        className: 'btn-file-control btn-control-resume text-xs',
        title: 'Resume file transfer',
      });
      btnResume.innerHTML = `${iconPlay({ size: 12 })} <span>Resume</span>`;
      btnResume.style.display = 'none';

      const btnCancel = el('button', {
        type: 'button',
        className: 'btn-file-control btn-control-cancel text-xs',
        title: 'Cancel file transfer',
      });
      btnCancel.innerHTML = `${iconX({ size: 12 })} <span>Cancel</span>`;

      btnPause.addEventListener('click', (e) => {
        e.stopPropagation();
        opts.onPause?.();
      });

      btnResume.addEventListener('click', (e) => {
        e.stopPropagation();
        opts.onResume?.();
      });

      btnCancel.addEventListener('click', (e) => {
        e.stopPropagation();
        opts.onCancel?.();
      });

      controls.append(statusBadge, btnPause, btnResume, btnCancel);
      activeStatusGroup.append(percentEl, controls);

      // Completed / Cancelled Status Container (inside Status column)
      const doneRow = el('div', { className: 'feed-file-done' });
      doneRow.style.display = 'none';

      colStatus.append(activeStatusGroup, doneRow);
      tableRow.append(colName, colSize, colSpeed, colStatus);

      // Animated Glowing Progress Bar Strip (active transfer)
      const progWrap = el('div', { className: 'feed-file-progress' });
      const track = el('div', { className: 'feed-file-track' });
      const fill = el('div', { className: 'feed-file-fill' });
      track.append(fill);
      progWrap.append(track);

      // Crisp 2px Bottom Progress Edge Bar
      const bottomBar = el('div', { className: 'feed-file-bottom-bar' });
      bottomBar.style.width = '0%';

      card.append(sweep, tableRow, progWrap, bottomBar);
      row.append(card);

      fileFeed.append(row);
      transferCount += 1;
      activityPanel.setAttribute('data-has-transfers', 'true');
      dropzone.classList.add('is-compact');
      transfersSection.style.display = 'flex';
      transfersCountEl.textContent = transferCount === 1 ? '1 item' : `${transferCount} items`;

      return {
        updateProgress(p: TransferProgress) {
          const pct = p.bytesTotal > 0 ? (p.bytesSent / p.bytesTotal) * 100 : 0;
          const roundedPct = Math.min(100, Math.round(pct));
          fill.style.width = `${pct}%`;
          sweep.style.width = `${pct}%`;
          bottomBar.style.width = `${pct}%`;
          percentEl.textContent = `${roundedPct}%`;
          const speedFormatted = formatSpeed(p.speedBps);
          speedEl.textContent = speedFormatted;
          mobSpeedSpan.textContent = speedFormatted;
          etaEl.textContent = formatETA(p.etaSeconds);
        },
        setMetadataStripped(stripped: boolean) {
          isMetadataStripped = stripped;
          privacyBadge.style.display = stripped ? 'inline-flex' : 'none';
        },
        setZeroTrace(zt: boolean) {
          isZeroTrace = zt;
          zeroTraceBadge.style.display = zt ? 'inline-flex' : 'none';
        },
        setPaused(isPaused: boolean, pausedBy?: 'you' | 'peer' | 'sender' | 'receiver') {
          if (isPaused) {
            btnPause.style.display = 'none';
            btnResume.style.display = 'inline-flex';
            statusBadge.style.display = 'inline-flex';
            statusBadge.className = 'feed-file-status-badge paused text-xs';
            const isYou =
              pausedBy === 'you' ||
              (opts.isMine && pausedBy === 'sender') ||
              (!opts.isMine && pausedBy === 'receiver');
            statusBadge.textContent = isYou ? 'Paused by you' : 'Paused by other device';
            speedEl.textContent = 'Paused';
            etaEl.textContent = 'Paused';
          } else {
            btnPause.style.display = 'inline-flex';
            btnResume.style.display = 'none';
            statusBadge.style.display = 'none';
            statusBadge.className = 'feed-file-status-badge';
          }
        },
        setCancelled(cancelledBy?: 'you' | 'peer') {
          progWrap.style.display = 'none';
          activeStatusGroup.style.display = 'none';
          doneRow.style.display = 'flex';
          speedEl.textContent = '—';
          etaEl.textContent = 'Cancelled';
          const cancelBadge = el('div', {
            className: 'text-xs muted feed-file-cancelled-badge',
            style: 'display: flex; align-items: center; gap: 6px;',
          });
          const who = cancelledBy === 'peer' ? 'other device' : 'you';
          cancelBadge.innerHTML = `${iconX({ size: 12 })} <span>Cancelled by ${who}</span>`;
          doneRow.append(cancelBadge);
          scrollToBottom();
        },
        complete(info: {
          sha256: string;
          onDownload?: () => void;
          isDirectDiskSave?: boolean;
          isMetadataStripped?: boolean;
          isZeroTrace?: boolean;
          onZeroTraceView?: () => void;
        }) {
          progWrap.style.display = 'none';
          activeStatusGroup.style.display = 'none';
          doneRow.style.display = 'flex';
          sweep.style.width = '100%';
          bottomBar.style.width = '100%';
          bottomBar.classList.add('completed');
          directionBadge.textContent = opts.isMine ? 'Sent' : 'Received';
          if (speedEl.textContent === '0 B/s') speedEl.textContent = 'Direct P2P';
          etaEl.textContent = '100%';

          if (info.isMetadataStripped) {
            isMetadataStripped = true;
            privacyBadge.style.display = 'inline-flex';
          }
          if (info.isZeroTrace) {
            isZeroTrace = true;
            zeroTraceBadge.style.display = 'inline-flex';
          }

          const safety = inspectFileSafety(opts.fileName, opts.fileSize, info.sha256);

          if (safety.isBlockedHash) {
            const blocked = el('div', { className: 'feed-file-threat danger text-xs' });
            blocked.innerHTML = `${iconAlertCircle({ size: 13 })} <span>Blocked Threat</span>`;
            doneRow.append(blocked);
          } else if (safety.riskLevel === 'warning') {
            const warningBadge = el('div', { className: 'feed-file-threat warning text-xs' });
            warningBadge.innerHTML = `${iconAlertTriangle({ size: 13 })} <span>Executable — verify first</span>`;
            doneRow.append(warningBadge);

            if (info.onDownload) {
              const actionsWrap = el('div', { className: 'feed-file-done-actions row-end gap-xs' });
              const saveAnywayBtn = el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm text-xs btn-save-anyway',
                textContent: 'Save Anyway',
              });
              saveAnywayBtn.addEventListener('click', info.onDownload);

              const discardBtn = el('button', {
                type: 'button',
                className: 'btn btn-ghost btn-sm text-xs btn-discard-file',
                textContent: 'Discard',
              });
              discardBtn.addEventListener('click', () => {
                row.remove();
              });

              actionsWrap.append(saveAnywayBtn, discardBtn);
              doneRow.append(actionsWrap);
            }
          } else {
            const verified = el('div', {
              className: 'feed-file-verified text-xs',
              title: 'Bit-exact SHA-256 checksum matched',
            });
            verified.innerHTML = `${iconCheck({ size: 12 })} <span>Verified</span>`;
            doneRow.append(verified);

            mobStatusSpan.style.display = 'inline-flex';
            mobStatusSpan.innerHTML = `<span class="mob-meta-sep">·</span> <span class="mob-verified-check" aria-label="Verified" title="Bit-exact SHA-256 checksum matched">✓</span>`;
            if (mobSpeedSpan.textContent === '0 B/s') {
              mobSpeedSpan.textContent = speedEl.textContent || 'Direct P2P';
            }

            const doneActions = el('div', { className: 'feed-file-done-actions row-end gap-xs' });

            if (isZeroTrace || info.isZeroTrace) {
              if (info.onZeroTraceView) {
                const viewBtn = el('button', {
                  type: 'button',
                  className: 'btn btn-primary btn-sm btn-zero-trace-view text-xs',
                  textContent: 'View (Zero-Trace)',
                });
                viewBtn.addEventListener('click', info.onZeroTraceView);
                doneActions.append(viewBtn);
              }
            } else if (info.isDirectDiskSave) {
              const savedBadge = el('div', {
                className: 'feed-file-disk-saved text-xs',
              });
              savedBadge.innerHTML = `${iconCheck({ size: 12 })} <span>Saved to Disk</span>`;
              doneActions.append(savedBadge);
            } else {
              if (info.onDownload) {
                const dlBtn = el('button', {
                  type: 'button',
                  className: 'btn btn-primary btn-sm btn-save-download text-xs',
                  textContent: 'Save',
                });
                dlBtn.addEventListener('click', info.onDownload);
                doneActions.append(dlBtn);
                completedDownloads.push(info.onDownload);
                if (completedDownloads.length >= 2) {
                  saveAllBtn.style.display = 'inline-flex';
                }
              }
            }

            if (doneActions.childNodes.length > 0) {
              doneRow.append(doneActions);
            }
          }

          scrollToBottom();
        },
        fail(err: string) {
          progWrap.remove();
          activeStatusGroup.style.display = 'none';
          doneRow.style.display = 'flex';
          speedEl.textContent = '—';
          etaEl.textContent = 'Failed';
          const errEl = el('div', {
            className: 'text-xs',
            textContent: `Failed: ${err}`,
          });
          errEl.style.color = 'var(--danger)';
          doneRow.append(errEl);
          scrollToBottom();
        },
      };
    },
  };
}

// ─── Aqueous Liquid Glass Radar Connection Visualizer ─

export interface RadarCanvasOptions {
  myDeviceName: string;
  targetName?: string;
  roomCode?: string | null;
  statusPrimary?: string;
  statusSecondary?: string;
  subMessage?: string;
  isError?: boolean;
  onRetryNow?: () => void;
  onReturnHome: () => void;
}

export function createRadarCanvas(opts: RadarCanvasOptions): HTMLElement {
  const stage = el('div', { className: `radar-canvas-stage fade-in ${opts.isError ? 'is-interrupted' : ''}` });

  // Ambient drifting glowing particles layer
  const particles = el('div', { className: 'radar-particles', 'aria-hidden': 'true' });
  particles.innerHTML = `
    <span class="radar-particle p1"></span>
    <span class="radar-particle p2"></span>
    <span class="radar-particle p3"></span>
    <span class="radar-particle p4"></span>
    <span class="radar-particle p5"></span>
    <span class="radar-particle p6"></span>
  `;

  const inner = el('div', { className: 'radar-canvas-inner' });

  // Centered Connection Visualizer: Two Circular Glass Nodes + Concentric Waves + Glowing SVG Beam
  const visualizer = el('div', { className: 'radar-visualizer' });

  const waves = el('div', { className: 'radar-waves', 'aria-hidden': 'true' });
  waves.innerHTML = `
    <span class="radar-wave-ring r1"></span>
    <span class="radar-wave-ring r2"></span>
    <span class="radar-wave-ring r3"></span>
  `;

  // Left Node: Your Device ("This Device")
  const localNode = el('div', { className: 'radar-node radar-node-local' });
  const localOrb = el('div', { className: 'radar-node-orb' });
  localOrb.innerHTML = iconMonitor({ size: 26 });
  const localTitle = el('div', { className: 'radar-node-title', textContent: opts.myDeviceName || 'Your Device' });
  const localSub = el('div', { className: 'radar-node-sub', textContent: 'This Device' });
  localNode.append(localOrb, localTitle, localSub);

  // Center Animated Glowing SVG Beam
  const beamWrap = el('div', { className: 'radar-beam-wrap', 'aria-hidden': 'true' });
  beamWrap.innerHTML = `
    <svg class="radar-beam-svg" viewBox="0 0 180 40" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
      <defs>
        <linearGradient id="radarBeamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.15"/>
          <stop offset="50%" stop-color="#818CF8" stop-opacity="1"/>
          <stop offset="100%" stop-color="#C084FC" stop-opacity="0.25"/>
        </linearGradient>
      </defs>
      <path d="M4 20 H176" stroke="rgba(255,255,255,0.12)" stroke-width="1.5" stroke-dasharray="4 6" stroke-linecap="round"/>
      <path class="radar-beam-pulse" d="M4 20 H176" stroke="url(#radarBeamGrad)" stroke-width="2.5" stroke-linecap="round"/>
    </svg>
  `;

  // Right Node: Target Room / Peer with Rotating Loading Spinner
  const targetTitleText = opts.targetName || (opts.roomCode ? `Room ${opts.roomCode}` : 'Peer Device');
  const targetSubText = opts.roomCode ? `Room ${opts.roomCode}` : 'Peer Node';

  const targetNode = el('div', { className: 'radar-node radar-node-target' });
  const targetOrbWrap = el('div', { className: 'radar-target-orb-wrap' });
  const spinnerRing = el('span', { className: 'radar-target-spinner', 'aria-hidden': 'true' });
  const targetOrb = el('div', { className: 'radar-node-orb radar-node-orb-target' });
  targetOrb.innerHTML = iconSmartphone({ size: 26 });
  targetOrbWrap.append(spinnerRing, targetOrb);

  const targetTitle = el('div', { className: 'radar-node-title', textContent: targetTitleText });
  const targetSub = el('div', { className: 'radar-node-sub mono tabular-nums', textContent: targetSubText });
  targetNode.append(targetOrbWrap, targetTitle, targetSub);

  visualizer.append(waves, localNode, beamWrap, targetNode);

  // Handshake Sequence Status Text
  const statusWrap = el('div', { className: 'radar-status-wrap' });
  const primaryText =
    opts.statusPrimary ||
    (opts.targetName
      ? `Searching for ${opts.targetName}...`
      : opts.roomCode
        ? `Searching for Room ${opts.roomCode}...`
        : 'Searching for peer...');
  const secondaryText = opts.statusSecondary || 'Opening P2P DataChannel...';

  const statusLine = el('div', { className: 'radar-status-text' });
  statusLine.innerHTML = `<span class="status-dot ${opts.isError ? '' : 'connected'}"></span> <span class="radar-status-label">${primaryText}</span>`;

  if (!opts.isError) {
    const labelSpan = statusLine.querySelector('.radar-status-label');
    setTimeout(() => {
      if (labelSpan && document.body.contains(labelSpan)) {
        labelSpan.classList.add('is-swapping');
        setTimeout(() => {
          labelSpan.textContent = secondaryText;
          labelSpan.classList.remove('is-swapping');
        }, 160);
      }
    }, 1350);
  }

  statusWrap.append(statusLine);

  if (opts.subMessage) {
    const subMsg = el('p', { className: 'radar-sub-msg text-xs muted', textContent: opts.subMessage });
    statusWrap.append(subMsg);
  }

  if (opts.roomCode) {
    const codeBadge = el('div', { className: 'room-code-display radar-room-pill mono tabular-nums' });
    codeBadge.innerHTML = `<span class="digit">${opts.roomCode}</span>`;
    statusWrap.append(codeBadge);
  }

  // Pill-Shaped Translucent Reconnect & Return Buttons
  const actions = el('div', { className: 'radar-actions' });

  if (opts.onRetryNow) {
    const retryBtn = el('button', {
      type: 'button',
      className: 'btn radar-btn-retry btn-reconnect',
    });
    retryBtn.innerHTML = `${iconRefresh({ size: 15 })} <span>Retry Now</span>`;
    retryBtn.addEventListener('click', () => opts.onRetryNow?.());
    actions.append(retryBtn);
  }

  const returnBtn = el('button', {
    type: 'button',
    className: 'btn radar-btn-home btn-back-room btn-return-home',
    textContent: 'Return Home',
  });
  returnBtn.addEventListener('click', () => opts.onReturnHome());
  actions.append(returnBtn);

  inner.append(visualizer, statusWrap, actions);
  stage.append(particles, inner);
  return stage;
}

// ─── Session Ended / Disconnection Glass Card ───────

export function createErrorView(
  _message: string,
  onReturnHome: () => void,
  onCreateNewRoom?: () => void
): HTMLElement {
  const layout = el('div', { className: 'connection-lost-layout session-ended-stage fade-in' });

  const card = el('div', { className: 'session-ended-card' });

  // Animated pulsing broken-chain icon inside specular glass ring
  const iconWrap = el('div', { className: 'session-ended-icon-wrap', 'aria-hidden': 'true' });
  iconWrap.innerHTML = `
    <span class="session-ended-pulse-ring"></span>
    <span class="session-ended-icon-orb">${iconLinkBroken({ size: 28 })}</span>
  `;

  const headline = el('h2', {
    className: 'session-ended-title',
    textContent: 'Session Ended',
  });

  const subtext = el('p', {
    className: 'session-ended-subtext',
    textContent: 'Peer closed the connection. Checkpoints saved.',
  });

  const actions = el('div', { className: 'session-ended-actions' });

  const createBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary btn-create-new-room',
    textContent: 'Create New Room',
  });
  createBtn.addEventListener('click', () => {
    if (onCreateNewRoom) {
      onCreateNewRoom();
    } else {
      onReturnHome();
    }
  });

  const returnBtn = el('button', {
    type: 'button',
    className: 'btn btn-ghost btn-return-home btn-back-room',
    textContent: 'Return Home',
  });
  returnBtn.addEventListener('click', () => onReturnHome());

  actions.append(createBtn, returnBtn);
  card.append(iconWrap, headline, subtext, actions);
  layout.append(card);
  return layout;
}