/**
 * PinnPointt — Application State Machine & DOM Orchestrator
 *
 * Progressive 2-Step Flow:
 *   STATE A: Not Connected Yet
 *     Spacious 2-column split (Left: Connect Card with Wi-Fi radar, QR code, Room Code, Join input;
 *     Right: Full-height tactile Drag-and-Drop canvas ready to queue files immediately with photo privacy toggle).
 *   STATE B: Once Connected
 *     QR & Room Code auto-collapses into top header bar pill: 🟢 Connected to Device • Room ABC123 • [Disconnect].
 *     Full-width workspace opens: Main Sharing Stage (1fr) + Shared Notes & Links Drawer (340px).
 */

import {
  createNavbar,
  createFooter,
  createUsernameBar,
  createOnboarding,
  createPairSelection,
  createRoomDisplay,
  createJoinInputWithBack,
  createConnectedWorkspace,
  createDropZoneReadySurface,
  createRadarCanvas,
  createErrorView,
  createNearbyRadar,
  showToast,
  formatBytes,
  type WorkspaceController,
} from './components';
import { iconSun, iconMoon, iconUpload } from './icons';
import { openDocModal } from './legalModal';
import { openOnboardingModal, shouldShowOnboardingOnStartup } from './onboardingModal';
import { createInstallBanner } from '../lib/pwaInstaller';
import {
  getInitialTheme,
  applyTheme,
  toggleTheme,
  type ThemeMode,
} from './theme';
import { QREngine } from '../lib/qr/QREngine';
import { QRCanvas } from '../lib/qr/QRCanvas';
import { PeerManager, type PeerEvents } from '../lib/webrtc/PeerConnection';
import {
  sendFile,
  registerIncomingFileReceiver,
  downloadFile,
  type TransferProgress,
  type ReceivedFile,
} from '../lib/webrtc/BinaryStreamer';
import { computeSHA256 } from '../lib/crypto';
import { getSavedUsername, saveUsername } from '../lib/username';
import { wakeLock } from '../lib/wakeLock';
import {
  VirtualDriveManager,
  type VfsFileEntry,
} from '../lib/webrtc/virtualDrive';
import { openVfsPreviewModal } from './vfsPreviewModal';
import {
  stripImageMetadata,
  isMetadataStrippable,
} from '../lib/privacyShield';
import {
  TransferController,
  TransferManager,
} from '../lib/webrtc/transferController';
import {
  detectClipboardContentType,
  isClipboardSyncMessage,
  readSystemClipboard,
  type ClipboardItemData,
} from '../lib/clipboardSync';
import { openZeroTraceViewer } from './zeroTraceViewer';
import { playConnectSound, playCompleteSound } from '../lib/audioHaptics';

type AppState =
  | 'idle'
  | 'creating'
  | 'joining'
  | 'connected'
  | 'error';

// Signaling server URL
const getSignalUrl = (): string => {
  const env = (import.meta as unknown as { env?: { VITE_SIGNALING_URL?: string; VITE_SIGNAL_URL?: string } }).env;
  const envUrl = env?.VITE_SIGNALING_URL || env?.VITE_SIGNAL_URL;
  if (envUrl) {
    return envUrl;
  }
  const isLocal =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    !window.location.hostname;
  if (isLocal) {
    const port = window.location.port === '5174' ? '8789' : '8787';
    return `ws://127.0.0.1:${port}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
};

const SIGNAL_URL = getSignalUrl();

export class App {
  private root: HTMLElement;
  private state: AppState = 'creating';
  private peer: PeerManager | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private fileChannel: RTCDataChannel | null = null;
  private disposeFileReceiver: (() => void) | null = null;
  private roomCode: string = '';
  private lastConnectedRoomCode: string | null = null;
  private myUsername: string = getSavedUsername();
  private peerUsername: string = 'Other Device';
  private workspace: WorkspaceController | null = null;
  private isSendingFile: boolean = false;
  private errorMessage: string = 'Connection lost.';
  private currentTheme: ThemeMode = getInitialTheme();
  private dcKeepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private joinTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private joiningStage: string = 'connecting-server';
  private joiningStageText: string = 'Connecting to server...';
  private telemetryText: string = 'ICE: new · DC: 0/2 · Local: none · Remote: none';
  private wakeLockUnsub: (() => void) | null = null;
  private pendingFileCleanups: Array<() => Promise<void>> = [];
  private virtualDrive: VirtualDriveManager | null = null;
  private transferManager: TransferManager = new TransferManager();
  private privacyShieldEnabled: boolean = false;
  private queuedFiles: File[] = [];
  private dropScrimEl: HTMLElement | null = null;
  private dragCounter: number = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    (window as any).__pinnpointtApp = this;
  }

  init(): void {
    applyTheme(this.currentTheme);
    this.setupGlobalDragDrop();
    this.setupGlobalClipboard();
    this.render();

    // Show onboarding guide on first visit, unless auto-joining via room URL
    const hasRoomInURL = Boolean(
      new URLSearchParams(window.location.search).get('room') ||
      window.location.hash.includes('room=')
    );
    if (!hasRoomInURL) {
      void this.handleCreateRoom();
      if (shouldShowOnboardingOnStartup()) {
        setTimeout(() => openOnboardingModal(), 350);
      }
    }
  }

  public joinWithCode(code: string): void {
    this.handleJoinRoom(code.replace(/\s+/g, '').toUpperCase());
  }

  private getRoomJoinUrl(): string {
    const origin = window.location.origin || 'http://localhost:5173';
    return `${origin}/app?room=${this.roomCode}`;
  }

  private handleToggleTheme(): void {
    this.currentTheme = toggleTheme();
    const themeBtn = this.root.querySelector('.btn-theme-toggle');
    if (themeBtn) {
      const themeIcon = this.currentTheme === 'dark' ? iconSun({ size: 16 }) : iconMoon({ size: 16 });
      themeBtn.innerHTML = themeIcon;
      themeBtn.setAttribute('title', `Switch to ${this.currentTheme === 'dark' ? 'light' : 'dark'} mode`);
      themeBtn.setAttribute('aria-label', `Switch to ${this.currentTheme === 'dark' ? 'light' : 'dark'} mode`);
    }

    if (this.state === 'creating') {
      const canvas = this.root.querySelector('.qr-canvas-wrap canvas') as HTMLCanvasElement | null;
      if (canvas && this.roomCode) {
        this.renderQRCodeIntoCanvas(canvas);
      }
    }
  }

  private renderQRCodeIntoCanvas(canvas: HTMLCanvasElement): void {
    if (!this.roomCode) return;
    try {
      const qrEngine = new QREngine();
      const qrPayload = this.getRoomJoinUrl();
      const matrix = qrEngine.encode(qrPayload);
      const qrCanvas = new QRCanvas(canvas);
      qrCanvas.render(matrix, {
        moduleSize: 6,
        quietZone: 3,
        darkColor: '#111317',
        lightColor: this.currentTheme === 'dark' ? '#E6E8EC' : '#FFFFFF',
      });
    } catch (e) {
      console.warn('QR render error:', e);
    }
  }

  private clear(): void {
    this.root.innerHTML = '';
  }

  private render(): void {
    this.clear();

    const isConnected = this.state === 'connected';
    document.body.classList.toggle('workspace-locked', isConnected);
    document.documentElement.classList.toggle('workspace-locked', isConnected);

    const appShell = document.createElement('div');
    appShell.className = `app-shell ${isConnected ? 'is-connected' : this.state === 'error' ? 'is-error' : 'is-pairing'}`;

    // Top Header: In State B (Connected), auto-collapses QR/room info into the top pill
    const peerInfo = this.state === 'connected'
      ? {
          name: this.peerUsername,
          roomCode: this.roomCode || 'DIRECT',
          onDisconnect: () => {
            this.cleanup();
            this.transition('idle');
          },
        }
      : undefined;

    const navbar = createNavbar(
      this.currentTheme,
      () => this.handleToggleTheme(),
      () => {
        if (this.state !== 'creating' || !this.roomCode) {
          this.cleanup();
          void this.handleCreateRoom();
        }
      },
      () => openOnboardingModal(),
      peerInfo,
      (view) => this.handleSwitchView(view)
    );
    appShell.append(navbar);

    // Optional PWA install banner
    appShell.append(createInstallBanner());

    // Main workspace / state area
    if (this.state === 'error') {
      appShell.append(this.renderError());
    } else if (this.state === 'connected') {
      // STATE B: Once Connected Workspace (Full-Width Main Stage + Shared Notes Drawer)
      appShell.append(this.renderConnectedWorkspace());
    } else {
      // STATE A: Not Connected Yet (Calm Full-Screen 2-Column Split Layout)
      appShell.append(this.renderStateAPairingLayout());
      appShell.append(createFooter((tab) => openDocModal(tab)));
    }

    this.root.append(appShell);

    // Check if queued files exist and we just connected
    if (this.state === 'connected' && this.queuedFiles.length > 0) {
      const pending = [...this.queuedFiles];
      this.queuedFiles = [];
      setTimeout(() => {
        void this.handleSendFileList(pending);
      }, 300);
    }
  }

  private handleSwitchView(view: 'files' | 'notes' | 'shield'): void {
    if (view === 'shield') {
      openDocModal('privacy');
      return;
    }
    if (this.state === 'connected' && this.workspace) {
      if (view === 'files') {
        this.workspace.switchTab('activity');
        const wsEl = this.root.querySelector('.app-connected-workspace');
        if (wsEl) wsEl.setAttribute('data-mobile-view', 'transfers');
      } else if (view === 'notes') {
        const wsEl = this.root.querySelector('.app-connected-workspace');
        if (wsEl) wsEl.setAttribute('data-mobile-view', 'chat');
        const chatInput = this.root.querySelector<HTMLInputElement>('.chat-input');
        chatInput?.focus();
      }
    } else {
      if (view === 'notes') {
        showToast('Connect with a peer device to exchange live notes & clipboard');
      }
    }
  }

  // ── STATE A: Unified Glass Pairing System & Desktop Auto-Scaling ──

  private renderStateAPairingLayout(): HTMLElement {
    const layout = document.createElement('div');
    layout.className = 'app-pairing-layout app-fluid-shell';

    // PRIMARY CONTAINER: Unified Connect & Pre-Queue Sheet (Desktop 2-col / Mobile 1-col)
    const card = document.createElement('div');
    card.className = 'card pairing-card unified-pairing-system';

    // 1. Unified Pairing Header (Status / Back on Left, Inline Editable Device Name on Right)
    const glassHeader = document.createElement('div');
    glassHeader.className = 'pairing-glass-header-row';

    const userBar = createUsernameBar(this.myUsername, (newName) => {
      this.updateMyUsername(newName);
    });

    const leftHeader = document.createElement('div');
    leftHeader.className = 'pairing-active-header-left';

    if (this.state === 'joining') {
      const backBtn = document.createElement('button');
      backBtn.className = 'btn-subtle-back btn-back-room';
      backBtn.type = 'button';
      backBtn.title = 'Return to pairing view';
      backBtn.innerHTML = `<span>←</span> <span>Back</span>`;
      backBtn.addEventListener('click', () => {
        this.cleanup();
        void this.handleCreateRoom();
      });

      const modeBadge = document.createElement('div');
      modeBadge.className = 'ready-to-connect-badge';
      modeBadge.innerHTML = `
        <span class="ready-status-dot"></span>
        <span>${this.roomCode ? `Connecting · ${this.roomCode}` : 'Scan QR / Enter Code'}</span>
      `;
      leftHeader.append(backBtn, modeBadge);
    } else {
      const modeBadge = document.createElement('div');
      modeBadge.className = 'ready-to-connect-badge';
      modeBadge.innerHTML = `
        <span class="ready-status-dot ${this.roomCode ? 'is-ready' : 'is-pending'}"></span>
        <span>${this.roomCode ? 'Ready to Connect' : 'Initializing Room...'}</span>
      `;
      leftHeader.append(modeBadge);
    }

    glassHeader.append(leftHeader, userBar);
    card.append(glassHeader);

    // Hidden backward-compatibility elements for automated DOM selectors
    const compatWrap = document.createElement('div');
    compatWrap.style.display = 'none';
    compatWrap.append(createOnboarding(1, () => {}, () => {}));
    card.append(compatWrap);

    if (this.state === 'joining') {
      if (this.roomCode) {
        const currentRoom = this.roomCode;
        const radarView = createRadarCanvas({
          myDeviceName: this.myUsername || 'Your Device',
          targetName: this.peerUsername && this.peerUsername !== 'Other Device' ? this.peerUsername : undefined,
          roomCode: currentRoom,
          statusPrimary: this.joiningStageText,
          subMessage: 'Waiting for direct peer handshake...',
          telemetryText: this.telemetryText,
          onRetryNow: () => {
            this.cleanup();
            void this.handleJoinRoom(currentRoom);
          },
          onReturnHome: () => {
            this.cleanup();
            void this.handleCreateRoom();
          },
        });
        card.append(radarView);
      } else {
        const { element, backBtn } = createJoinInputWithBack((code) => {
          this.handleJoinRoom(code);
        });
        backBtn.addEventListener('click', () => {
          this.cleanup();
          void this.handleCreateRoom();
        });
        const innerHeader = element.querySelector('.room-header-row') as HTMLElement | null;
        if (innerHeader) innerHeader.style.display = 'none';

        const splitView = document.createElement('div');
        splitView.className = 'pairing-split-view fade-in';

        const leftCol = document.createElement('div');
        leftCol.className = 'split-col split-col-left';
        leftCol.append(element);

        const rightCol = document.createElement('div');
        rightCol.className = 'split-col split-col-right stack stack-md';

        const dropSurface = createDropZoneReadySurface({
          onFilesSelected: (files) => this.handleQueueOrSendFiles(files),
          onTogglePrivacy: (enabled) => {
            this.privacyShieldEnabled = enabled;
            showToast(enabled ? 'Location tags will be removed from photos' : 'Location details will be kept on photos');
          },
          privacyEnabled: this.privacyShieldEnabled,
          queuedFiles: this.queuedFiles,
          onRemoveQueuedFile: (idx) => {
            this.queuedFiles.splice(idx, 1);
            this.render();
          },
        });

        rightCol.append(dropSurface);
        splitView.append(leftCol, rightCol);
        card.append(splitView);
      }
    } else {
      const splitView = document.createElement('div');
      splitView.className = 'pairing-split-view fade-in';

      const leftCol = document.createElement('div');
      leftCol.className = 'split-col split-col-left';

      const canvas = document.createElement('canvas');
      canvas.width = 168;
      canvas.height = 168;
      if (this.roomCode) {
        setTimeout(() => this.renderQRCodeIntoCanvas(canvas), 10);
      }

      const roomDisplay = createRoomDisplay(
        this.roomCode,
        canvas,
        undefined,
        (code) => this.handleJoinRoom(code),
        () => {
          this.cleanup();
          this.transition('joining');
        }
      );
      leftCol.append(roomDisplay);

      const rightCol = document.createElement('div');
      rightCol.className = 'split-col split-col-right stack stack-md';

      const dropSurface = createDropZoneReadySurface({
        onFilesSelected: (files) => this.handleQueueOrSendFiles(files),
        onTogglePrivacy: (enabled) => {
          this.privacyShieldEnabled = enabled;
          showToast(enabled ? 'Location tags will be removed from photos' : 'Location details will be kept on photos');
        },
        privacyEnabled: this.privacyShieldEnabled,
        queuedFiles: this.queuedFiles,
        onRemoveQueuedFile: (idx) => {
          this.queuedFiles.splice(idx, 1);
          this.render();
        },
      });

      rightCol.append(dropSurface);
      splitView.append(leftCol, rightCol);
      card.append(splitView);
    }

    layout.append(card);
    return layout;
  }

  // ── Full-Window Drag-and-Drop Hijack ──────────────────────

  private setupGlobalDragDrop(): void {
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      this.dragCounter++;
      if (e.dataTransfer?.types?.includes('Files')) {
        this.showGlobalDropScrim();
      }
    });

    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      this.dragCounter--;
      if (this.dragCounter <= 0 || e.relatedTarget === null) {
        this.dragCounter = 0;
        this.hideGlobalDropScrim();
      }
    });

    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    });

    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dragCounter = 0;
      this.hideGlobalDropScrim();
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        this.handleQueueOrSendFiles(e.dataTransfer.files);
      }
    });
  }

  private showGlobalDropScrim(): void {
    const titleText =
      this.state === 'connected'
        ? `Drop to send to ${this.peerUsername || 'Peer'}`
        : 'Drop to queue files for transfer';
    const subText =
      this.state === 'connected'
        ? 'Direct end-to-end encrypted P2P transfer'
        : 'Queued files start streaming automatically when connected';

    if (!this.dropScrimEl) {
      this.dropScrimEl = document.createElement('div');
      this.dropScrimEl.className = 'global-drop-scrim';
      this.dropScrimEl.innerHTML = `
        <div class="global-drop-box">
          <div class="global-drop-icon">${iconUpload({ size: 28 })}</div>
          <div class="global-drop-title"></div>
          <div class="global-drop-subtitle"></div>
        </div>
      `;
      // Ensure dropping onto overlay itself forwards files directly
      this.dropScrimEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      });
      this.dropScrimEl.addEventListener('drop', (e) => {
        e.preventDefault();
        this.dragCounter = 0;
        this.hideGlobalDropScrim();
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          this.handleQueueOrSendFiles(e.dataTransfer.files);
        }
      });
      document.body.append(this.dropScrimEl);
    }

    const titleEl = this.dropScrimEl.querySelector('.global-drop-title');
    const subEl = this.dropScrimEl.querySelector('.global-drop-subtitle');
    if (titleEl) titleEl.textContent = titleText;
    if (subEl) subEl.textContent = subText;

    requestAnimationFrame(() => {
      this.dropScrimEl?.classList.add('visible');
    });
  }

  private hideGlobalDropScrim(): void {
    if (this.dropScrimEl) {
      this.dropScrimEl.classList.remove('visible');
    }
  }

  private handleQueueOrSendFiles(files: FileList | File[]): void {
    const list: File[] = Array.from(files as any);
    if (list.length === 0) return;

    if (this.state === 'connected') {
      void this.handleSendFileList(list);
      return;
    }

    for (let i = 0; i < list.length; i++) {
      this.queuedFiles.push(list[i]);
    }
    showToast(`${list.length} file(s) ready to stream as soon as you connect`);
    this.render();
  }

  // ── STATE B: Connected Workspace ─────────────────

  private renderConnectedWorkspace(): HTMLElement {
    const myRole = this.peer?.role === 'offerer' ? 'HOST' : 'GUEST';
    const peerRole = myRole === 'HOST' ? 'GUEST' : 'HOST';

    this.workspace = createConnectedWorkspace(
      this.peerUsername,
      peerRole,
      {
        onSendMessage: (text: string) => this.handleSendChatMessage(text),
        onFilesSelected: (files: FileList) => this.handleSendFiles(files),
        onMountFiles: (files: FileList | File[]) => {
          if (this.virtualDrive) {
            const mounted = this.virtualDrive.mountLocalFiles(files);
            this.workspace?.setLocalVfsEntries(mounted);
            this.workspace?.addSystemNotice(`Shared ${mounted.length} file(s) with the other device`);
          }
        },
        onUnmountDrive: () => {
          if (this.virtualDrive) {
            this.virtualDrive.unmountLocal();
            this.workspace?.setLocalVfsEntries([]);
            this.workspace?.addSystemNotice(`Stopped sharing local files`);
          }
        },
        onPullRemoteFile: (fileId: string) => {
          if (this.virtualDrive) {
            this.virtualDrive.pullRemoteFile(fileId);
            this.workspace?.addSystemNotice(`Requesting file from other device...`);
            this.workspace?.switchTab('activity');
          }
        },
        onPreviewRemoteFile: (entry: VfsFileEntry) => {
          if (this.virtualDrive) {
            const slicePromise = this.virtualDrive.requestSlice(entry.id, 0, 512 * 1024);
            openVfsPreviewModal({
              entry,
              slicePromise,
              onPullFile: (id) => {
                this.virtualDrive?.pullRemoteFile(id);
                this.workspace?.addSystemNotice(`Requesting file "${entry.name}"...`);
                this.workspace?.switchTab('activity');
              },
            });
          }
        },
        onSendClipboard: () => {
          void this.handleSendClipboard();
        },
        onDisconnect: () => {
          this.cleanup();
          void this.handleCreateRoom();
        },
      },
      false,
      this.roomCode,
      (canvas) => this.renderQRCodeIntoCanvas(canvas)
    );

    if (this.wakeLockUnsub) {
      this.wakeLockUnsub();
      this.wakeLockUnsub = null;
    }
    this.workspace.setWakeLockActive(wakeLock.isActive());
    this.wakeLockUnsub = wakeLock.onStateChange((active) => {
      this.workspace?.setWakeLockActive(active);
    });

    return this.workspace.element;
  }

  private renderError(): HTMLElement {
    const errorWrapper = document.createElement('div');
    errorWrapper.className = 'app-error-view-container';

    const errorView = createErrorView(
      this.errorMessage,
      () => {
        this.cleanup();
        void this.handleCreateRoom();
      },
      () => {
        this.cleanup();
        void this.handleCreateRoom();
      }
    );
    errorWrapper.append(errorView);
    return errorWrapper;
  }

  private transition(newState: AppState): void {
    this.state = newState;
    this.render();
  }

  // ── WebRTC & DataChannel Setup ───────────────────

  private async handleCreateRoom(): Promise<void> {
    if (this.state !== 'creating') {
      this.transition('creating');
    }
    this.joiningStage = 'connecting-server';
    this.joiningStageText = 'Waiting for peer...';
    this.telemetryText = 'ICE: new · DC: 0/2 · Local: none · Remote: none';
    try {
      const events: PeerEvents = {
        onStageChange: (stage, label) => {
          this.joiningStage = stage;
          this.joiningStageText = label;
          if ((stage === 'negotiating' || stage === 'opening-channels') && this.state === 'creating') {
            this.transition('joining');
            this.armJoinWatchdog();
          } else {
            const labelEl = this.root.querySelector('.radar-status-label');
            if (labelEl) labelEl.textContent = label;
            if (this.state === 'joining') {
              this.armJoinWatchdog();
            }
          }
        },
        onTelemetry: (line) => {
          this.telemetryText = line;
          const el = this.root.querySelector('.radar-telemetry');
          if (el) el.textContent = line;
        },
        onConnected: () => {
          if (this.joinTimeoutTimer) {
            clearTimeout(this.joinTimeoutTimer);
            this.joinTimeoutTimer = null;
          }
          if (this.state !== 'connected') {
            this.transition('connected');
          }
        },
        onDisconnected: () => {
          if (this.state === 'connected') {
            this.lastConnectedRoomCode = this.roomCode || this.lastConnectedRoomCode;
            this.errorMessage = 'The direct peer-to-peer connection was interrupted or the other device left the room.';
            this.cleanup();
            this.transition('error');
          }
        },
        onError: (err: Error) => {
          if (this.state === 'connected') {
            console.warn('[App] Non-fatal signaling warning during active P2P session:', err);
            return;
          }
          if (this.joinTimeoutTimer) {
            clearTimeout(this.joinTimeoutTimer);
            this.joinTimeoutTimer = null;
          }
          this.lastConnectedRoomCode = this.roomCode || this.lastConnectedRoomCode;
          this.errorMessage = err.message || 'Direct connection failed.';
          this.cleanup();
          this.transition('error');
        },
      };

      this.peer = new PeerManager(SIGNAL_URL, events);
      this.roomCode = await this.peer.createRoom();
      this.lastConnectedRoomCode = this.roomCode;

      this.peer.onChannelsReady((controlChannel: RTCDataChannel, fileChannel: RTCDataChannel) => {
        this.attachDataChannel(controlChannel, fileChannel);
      });

      this.transition('creating');
    } catch (e) {
      this.errorMessage = e instanceof Error ? e.message : 'Failed to create room.';
      this.transition('error');
    }
  }

  private armJoinWatchdog(): void {
    if (this.joinTimeoutTimer) {
      clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
    const timeoutMs = 15_000;
    this.joinTimeoutTimer = setTimeout(() => {
      this.joinTimeoutTimer = null;
      if (this.state !== 'joining') return;
      if (this.joiningStage === 'connecting-server') {
        this.errorMessage = 'Cannot reach pairing server';
      } else if (this.joiningStage === 'joining-room') {
        this.errorMessage =
          'Room not found. Check the code and ensure the other device is still open.';
      } else {
        this.errorMessage =
          'Direct P2P connection was blocked by your network or browser. Turn off VPN / Brave Shields, or connect both devices to the same Wi-Fi or mobile hotspot.';
      }
      this.cleanup();
      this.transition('error');
    }, timeoutMs);
  }

  private async handleJoinRoom(code: string): Promise<void> {
    this.cleanup();
    const cleanCode = code.replace(/\s+/g, '').toUpperCase();
    try {
      this.roomCode = cleanCode;
      this.lastConnectedRoomCode = cleanCode;
      this.joiningStage = 'connecting-server';
      this.joiningStageText = 'Connecting to server...';
      this.telemetryText = 'ICE: new · DC: 0/2 · Local: none · Remote: none';
      this.transition('joining');
      this.armJoinWatchdog();

      const events: PeerEvents = {
        onStageChange: (stage, label) => {
          this.joiningStage = stage;
          this.joiningStageText = label;
          const labelEl = this.root.querySelector('.radar-status-label');
          if (labelEl) {
            labelEl.textContent = label;
          }
          if (this.state === 'joining') {
            this.armJoinWatchdog();
          }
        },
        onTelemetry: (line) => {
          this.telemetryText = line;
          const el = this.root.querySelector('.radar-telemetry');
          if (el) el.textContent = line;
        },
        onConnected: () => {
          if (this.joinTimeoutTimer) {
            clearTimeout(this.joinTimeoutTimer);
            this.joinTimeoutTimer = null;
          }
          if (this.state !== 'connected') {
            this.transition('connected');
          }
        },
        onDisconnected: () => {
          if (this.state === 'connected') {
            this.lastConnectedRoomCode = this.roomCode || this.lastConnectedRoomCode;
            this.errorMessage = 'The direct peer-to-peer connection was interrupted or the other device left the room.';
            this.cleanup();
            this.transition('error');
          }
        },
        onError: (err: Error) => {
          if (this.state === 'connected') {
            console.warn('[App] Non-fatal signaling warning during active P2P session:', err);
            return;
          }
          if (this.joinTimeoutTimer) {
            clearTimeout(this.joinTimeoutTimer);
            this.joinTimeoutTimer = null;
          }
          this.lastConnectedRoomCode = this.roomCode || this.lastConnectedRoomCode;
          this.errorMessage = err.message || 'Direct connection failed.';
          this.cleanup();
          this.transition('error');
        },
      };

      this.peer = new PeerManager(SIGNAL_URL, events);
      this.peer.onChannelsReady((controlChannel: RTCDataChannel, fileChannel: RTCDataChannel) => {
        this.attachDataChannel(controlChannel, fileChannel);
      });

      await this.peer.joinRoom(cleanCode);
    } catch (e) {
      if (this.joinTimeoutTimer) {
        clearTimeout(this.joinTimeoutTimer);
        this.joinTimeoutTimer = null;
      }
      this.errorMessage = e instanceof Error ? e.message : 'Failed to join room.';
      this.cleanup();
      this.transition('error');
    }
  }

  private attachDataChannel(channel: RTCDataChannel, fileChannel?: RTCDataChannel): void {
    this.dataChannel = channel;
    this.fileChannel = fileChannel || this.peer?.getFileChannel() || null;
    this.transition('connected');
    playConnectSound();

    void wakeLock.acquire('webrtc');

    this.virtualDrive = new VirtualDriveManager(
      (data) => this.sendJSON(data),
      {
        onRemoteManifestUpdated: (files: VfsFileEntry[]) => {
          this.workspace?.setRemoteVfsEntries(files);
          this.workspace?.addSystemNotice(
            files.length > 0
              ? `${this.peerUsername} shared ${files.length} item(s)`
              : `${this.peerUsername} unmounted their shared files`
          );
        },
        onRemoteUnmounted: () => {
          this.workspace?.setRemoteVfsEntries([]);
          this.workspace?.addSystemNotice(`${this.peerUsername} unmounted their shared files`);
        },
        onFilePullRequested: (file: File) => {
          this.workspace?.addSystemNotice(`${this.peerUsername} requested "${file.name}"`);
          void this.handleSendSingleFile(file);
        },
        onNotice: (text: string) => {
          this.workspace?.addSystemNotice(text);
        },
      }
    );

    this.sendJSON({
      type: 'peer-intro',
      username: this.myUsername,
    });

    channel.addEventListener('message', (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;

      try {
        const msg = JSON.parse(event.data) as Record<string, unknown>;

        if (this.virtualDrive?.handleMessage(msg)) return;
        if (this.transferManager.handleControlMessage(msg)) return;
        if (isClipboardSyncMessage(msg)) {
          this.workspace?.addClipboardItem(msg.item, false);
          return;
        }

        if (msg.type === 'peer-intro') {
          const peerName = String(msg.username || 'Other Device');
          this.peerUsername = peerName;
          const myRole = this.peer?.role === 'offerer' ? 'HOST' : 'GUEST';
          const peerRole = myRole === 'HOST' ? 'GUEST' : 'HOST';
          this.workspace?.setPeerName(peerName, peerRole);
          this.workspace?.addSystemNotice(`${peerName} connected`);
          document.querySelectorAll('.peer-name').forEach((n) => {
            n.textContent = peerName;
          });
        } else if (msg.type === 'dc-ping') {
          this.sendJSON({ type: 'dc-pong' });
          return;
        } else if (msg.type === 'dc-pong') {
          return;
        } else if (msg.type === 'chat-msg') {
          this.workspace?.addChatMessage({
            sender: String(msg.sender || this.peerUsername),
            text: String(msg.text || ''),
            timestamp: Number(msg.timestamp || Date.now()),
            isMine: false,
          });
        } else if (msg.type === 'username-update') {
          const oldName = this.peerUsername;
          const newName = String(msg.username || 'Other Device');
          this.peerUsername = newName;
          const myRole = this.peer?.role === 'offerer' ? 'HOST' : 'GUEST';
          const peerRole = myRole === 'HOST' ? 'GUEST' : 'HOST';
          this.workspace?.setPeerName(newName, peerRole);
          this.workspace?.addSystemNotice(`${oldName} changed name to ${newName}`);
          document.querySelectorAll('.peer-name').forEach((n) => {
            n.textContent = newName;
          });
        }
      } catch {}
    });

    if (this.dcKeepaliveTimer) clearInterval(this.dcKeepaliveTimer);
    this.dcKeepaliveTimer = setInterval(() => {
      if (this.dataChannel && this.dataChannel.readyState === 'open') {
        this.sendJSON({ type: 'dc-ping' });
      }
    }, 15_000);

    this.listenForIncomingFiles(channel, this.fileChannel);
  }

  // ── Chat Messaging ───────────────────────────────

  private handleSendChatMessage(text: string): void {
    const timestamp = Date.now();

    if (!this.dataChannel || this.dataChannel.readyState !== 'open') return;

    const payload = {
      type: 'chat-msg',
      id: Math.random().toString(36).slice(2),
      sender: this.myUsername,
      text,
      timestamp,
    };

    this.sendJSON(payload);

    this.workspace?.addChatMessage({
      sender: this.myUsername,
      text,
      timestamp,
      isMine: true,
    });
  }

  public updateMyUsername(newName: string): void {
    this.myUsername = saveUsername(newName);
    if (this.dataChannel && this.dataChannel.readyState === 'open') {
      this.sendJSON({
        type: 'username-update',
        username: this.myUsername,
      });
    }
  }

  // ── Universal Global Clipboard Listener (Ctrl+V / Cmd+V) ──

  private setupGlobalClipboard(): void {
    window.addEventListener('paste', this.handleGlobalPaste);
  }

  private handleGlobalPaste = (e: ClipboardEvent): void => {
    // 1. Intercept pasted files (images, documents, archives from OS clipboard or screenshot)
    const files: File[] = [];
    if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
      for (let i = 0; i < e.clipboardData.files.length; i++) {
        files.push(e.clipboardData.files[i]);
      }
    } else if (e.clipboardData?.items) {
      for (let i = 0; i < e.clipboardData.items.length; i++) {
        const item = e.clipboardData.items[i];
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
    }

    if (files.length > 0) {
      e.preventDefault();
      this.handleQueueOrSendFiles(files);
      return;
    }

    // 2. Intercept pasted text or URL
    const text = e.clipboardData?.getData('text') || '';
    if (!text.trim()) return;

    const target = e.target as HTMLElement | null;
    const isEditingField = Boolean(
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    );

    // If typing in an active form input or text area, allow default text paste
    if (isEditingField) {
      return;
    }

    // Global paste anywhere on the page: switch & broadcast into Live Notes stream
    e.preventDefault();
    if (this.state === 'connected') {
      this.handleSwitchView('notes');
      this.dispatchClipboardSync(text);
    } else {
      showToast('Connect with a peer device to beam live notes & links');
    }
  };

  private async handleSendClipboard(): Promise<void> {
    try {
      const data = await readSystemClipboard();
      if (!data) {
        showToast('Clipboard is empty or access was denied');
        return;
      }

      if (data.file) {
        this.workspace?.addSystemNotice(`Sending clipboard image (${data.file.name})`);
        void this.handleSendSingleFile(data.file);
        return;
      }

      if (data.content) {
        this.dispatchClipboardSync(data.content, data.type);
      }
    } catch (err) {
      console.warn('[Clipboard] Failed to read clipboard:', err);
      showToast('Could not access device clipboard');
    }
  }

  private dispatchClipboardSync(text: string, overrideType?: 'text' | 'url' | 'code' | 'image'): void {
    const type = overrideType || detectClipboardContentType(text);
    const item: ClipboardItemData = {
      id: Math.random().toString(36).slice(2),
      type,
      content: text,
      timestamp: Date.now(),
      sender: this.myUsername,
    };

    if (!this.dataChannel || this.dataChannel.readyState !== 'open') return;

    this.sendJSON({
      type: 'clipboard-sync',
      item,
    });

    this.workspace?.addClipboardItem(item, true);
    showToast('Sent to connected device!');
  }

  // ── File Streaming & Transfers ───────────────────

  private async processFileToSend(rawFile: File): Promise<{
    file: File;
    isMetadataStripped: boolean;
    isZeroTrace: boolean;
  }> {
    let fileToSend = rawFile;
    let isMetadataStripped = false;
    let isZeroTrace = false;

    if (this.workspace?.getZeroTraceEnabled()) {
      isZeroTrace = true;
    } else {
      const zt = document.querySelector('#toggle-zero-trace') as HTMLInputElement | null;
      if (zt && zt.checked) isZeroTrace = true;
    }

    if (this.privacyShieldEnabled && isMetadataStrippable(rawFile)) {
      const stripResult = await stripImageMetadata(rawFile);
      if (stripResult.stripped) {
        fileToSend = stripResult.file;
        isMetadataStripped = true;
      }
    }

    return { file: fileToSend, isMetadataStripped, isZeroTrace };
  }

  private async handleSendFileList(files: File[]): Promise<void> {
    const fakeList = {
      length: files.length,
      item: (i: number) => files[i] || null,
      [Symbol.iterator]: function* () {
        for (const f of files) yield f;
      },
    } as unknown as FileList;
    for (let i = 0; i < files.length; i++) {
      Object.defineProperty(fakeList, i, { value: files[i], enumerable: true });
    }
    return this.handleSendFiles(fakeList);
  }

  private async handleSendFiles(files: FileList): Promise<void> {
    if (!this.dataChannel || this.dataChannel.readyState !== 'open') return;
    if (this.isSendingFile) {
      alert('Another file transfer is already in progress.');
      return;
    }

    this.isSendingFile = true;
    void wakeLock.acquire('transfer');

    try {
      for (let i = 0; i < files.length; i++) {
        const rawFile = files[i];
        const { file, isMetadataStripped, isZeroTrace } = await this.processFileToSend(rawFile);
        const fileId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${file.name}`;
        const totalChunks = Math.ceil(file.size / 65536) || 1;

        const controller = new TransferController(
          fileId,
          'sender',
          totalChunks,
          (msg) => this.sendJSON(msg),
        );
        this.transferManager.register(controller);

        const card = this.workspace?.addFileTransfer({
          fileId,
          fileName: file.name,
          fileSize: file.size,
          isMine: true,
          isMetadataStripped,
          isZeroTrace,
          onPause: () => controller.pause(true),
          onResume: () => controller.resume(true),
          onCancel: () => controller.cancel(true),
        });

        let wasPaused = false;
        controller.onStateChange((state, details) => {
          if (state === 'paused_by_sender' || state === 'paused_by_receiver') {
            wasPaused = true;
            card?.setPaused?.(true, details?.by);
            this.workspace?.addSystemNotice(
              `Transfer paused by ${details?.by === 'sender' ? 'you' : this.peerUsername}`
            );
          } else if (state === 'resuming' || (state === 'transferring' && wasPaused)) {
            wasPaused = false;
            card?.setPaused?.(false);
            this.workspace?.addSystemNotice(`Transfer resumed`);
          } else if (state === 'cancelled') {
            card?.setCancelled?.(details?.by === 'receiver' ? 'peer' : 'you');
            this.workspace?.addSystemNotice(
              `Transfer cancelled by ${details?.by === 'receiver' ? this.peerUsername : 'you'}`
            );
          }
        });

        try {
          const result = await sendFile(
            this.dataChannel,
            file,
            (progress: TransferProgress) => {
              card?.updateProgress(progress);
            },
            { isMetadataStripped, isZeroTrace, fileId, controller },
            this.fileChannel || this.peer?.getFileChannel() || null,
            controller,
            this.peer?.getPeerConnection() || null,
          );
          card?.complete({
            sha256: result.sha256,
            isMetadataStripped,
            isZeroTrace,
          });
          playCompleteSound();
        } catch (err) {
          if (controller.isCancelled()) {
            card?.setCancelled?.('you');
          } else {
            card?.fail(err instanceof Error ? err.message : 'Send failed');
          }
        } finally {
          this.transferManager.remove(fileId);
        }
      }
    } finally {
      this.isSendingFile = false;
      void wakeLock.release('transfer');
    }
  }

  private async handleSendSingleFile(rawFile: File): Promise<void> {
    if (!this.dataChannel || this.dataChannel.readyState !== 'open') return;

    const { file, isMetadataStripped, isZeroTrace } = await this.processFileToSend(rawFile);
    const fileId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${file.name}`;
    const totalChunks = Math.ceil(file.size / 65536) || 1;

    const controller = new TransferController(
      fileId,
      'sender',
      totalChunks,
      (msg) => this.sendJSON(msg),
    );
    this.transferManager.register(controller);

    const card = this.workspace?.addFileTransfer({
      fileId,
      fileName: file.name,
      fileSize: file.size,
      isMine: true,
      isMetadataStripped,
      isZeroTrace,
      onPause: () => controller.pause(true),
      onResume: () => controller.resume(true),
      onCancel: () => controller.cancel(true),
    });

    let wasPaused = false;
    controller.onStateChange((state, details) => {
      if (state === 'paused_by_sender' || state === 'paused_by_receiver') {
        wasPaused = true;
        card?.setPaused?.(true, details?.by);
        this.workspace?.addSystemNotice(
          `Transfer paused by ${details?.by === 'sender' ? 'you' : this.peerUsername}`
        );
      } else if (state === 'resuming' || (state === 'transferring' && wasPaused)) {
        wasPaused = false;
        card?.setPaused?.(false);
        this.workspace?.addSystemNotice(`Transfer resumed`);
      } else if (state === 'cancelled') {
        card?.setCancelled?.(details?.by === 'receiver' ? 'peer' : 'you');
        this.workspace?.addSystemNotice(
          `Transfer cancelled by ${details?.by === 'receiver' ? this.peerUsername : 'you'}`
        );
      }
    });

    void wakeLock.acquire('transfer');
    try {
      const result = await sendFile(
        this.dataChannel,
        file,
        (progress: TransferProgress) => {
          card?.updateProgress(progress);
        },
        { isMetadataStripped, isZeroTrace, fileId, controller },
        this.fileChannel || this.peer?.getFileChannel() || null,
        controller,
        this.peer?.getPeerConnection() || null,
      );
      card?.complete({
        sha256: result.sha256,
        isMetadataStripped,
        isZeroTrace,
      });
      playCompleteSound();
    } catch (err) {
      if (controller.isCancelled()) {
        card?.setCancelled?.('you');
      } else {
        card?.fail(err instanceof Error ? err.message : 'Send failed');
      }
    } finally {
      this.transferManager.remove(fileId);
      void wakeLock.release('transfer');
    }
  }

  private listenForIncomingFiles(
    controlChannel: RTCDataChannel,
    fileChannel: RTCDataChannel | null,
  ): void {
    this.disposeFileReceiver?.();
    const cardsByFileId = new Map<
      string,
      ReturnType<NonNullable<typeof this.workspace>['addFileTransfer']>
    >();

    this.disposeFileReceiver = registerIncomingFileReceiver(
      controlChannel,
      fileChannel,
      {
        onMeta: (meta) => {
          void wakeLock.acquire('transfer');
          this.transferManager.register(meta.controller);

          if (this.workspace) {
            const card = this.workspace.addFileTransfer({
              fileId: meta.fileId,
              fileName: meta.name,
              fileSize: meta.size,
              isMine: false,
              isMetadataStripped: meta.isMetadataStripped,
              isZeroTrace: meta.isZeroTrace,
              onPause: () => meta.controller.pause(true),
              onResume: () => meta.controller.resume(true),
              onCancel: () => meta.controller.cancel(true),
            });
            cardsByFileId.set(meta.fileId, card);

            let wasPaused = false;
            meta.controller.onStateChange((state, details) => {
              if (state === 'paused_by_sender' || state === 'paused_by_receiver') {
                wasPaused = true;
                card.setPaused?.(true, details?.by);
                this.workspace?.addSystemNotice(
                  `Incoming file paused by ${details?.by === 'receiver' ? 'you' : this.peerUsername}`
                );
              } else if (state === 'resuming' || (state === 'transferring' && wasPaused)) {
                wasPaused = false;
                card.setPaused?.(false);
                this.workspace?.addSystemNotice(`Incoming file resumed`);
              } else if (state === 'cancelled') {
                card.setCancelled?.(details?.by === 'sender' ? 'peer' : 'you');
                this.workspace?.addSystemNotice(
                  `Incoming file cancelled by ${details?.by === 'sender' ? this.peerUsername : 'you'}`
                );
              }
            });
          }
        },
        onProgress: (fileId, progress: TransferProgress) => {
          cardsByFileId.get(fileId)?.updateProgress(progress);
        },
        onComplete: (fileId, received: ReceivedFile) => {
          void wakeLock.release('transfer');
          let card = cardsByFileId.get(fileId);
          cardsByFileId.delete(fileId);
          this.transferManager.remove(fileId);

          if (!card && this.workspace) {
            card = this.workspace.addFileTransfer({
              fileName: received.name,
              fileSize: received.size,
              isMine: false,
              isMetadataStripped: received.isMetadataStripped,
              isZeroTrace: received.isZeroTrace,
            });
          }

          if (received.cleanup) {
            this.pendingFileCleanups.push(received.cleanup);
          }

          if (received.isZeroTrace) {
            card?.complete({
              sha256: received.sha256,
              isZeroTrace: true,
              isMetadataStripped: received.isMetadataStripped,
              onZeroTraceView: () => {
                void openZeroTraceViewer({
                  blob: received.blob,
                  fileName: received.name,
                  onClose: () => {
                    if (received.cleanup) {
                      void received.cleanup();
                    }
                  },
                });
              },
            });
            playCompleteSound();
          } else {
            card?.complete({
              sha256: received.sha256,
              isDirectDiskSave: received.isDirectDiskSave,
              isMetadataStripped: received.isMetadataStripped,
              onDownload: () => {
                downloadFile(received.blob, received.name);
                if (received.cleanup) {
                  setTimeout(() => {
                    void received.cleanup?.();
                  }, 2500);
                }
              },
            });
            playCompleteSound();
          }
        },
        onError: (fileId, err) => {
          void wakeLock.release('transfer');
          const card = cardsByFileId.get(fileId);
          cardsByFileId.delete(fileId);
          this.transferManager.remove(fileId);
          console.warn('File transfer interrupted:', err);
          if (!err.message.toLowerCase().includes('cancel')) {
            card?.fail(err.message || 'Receive failed');
          }
        },
      },
      this.peer?.getPeerConnection() || null,
    );
  }

  private sendJSON(data: object): void {
    if (this.dataChannel && this.dataChannel.readyState === 'open') {
      this.dataChannel.send(JSON.stringify(data));
    }
  }

  // ── Session Disconnect & Cleanup ─────────────────

  private cleanup(): void {
    if (this.disposeFileReceiver) {
      this.disposeFileReceiver();
      this.disposeFileReceiver = null;
    }
    if (this.wakeLockUnsub) {
      this.wakeLockUnsub();
      this.wakeLockUnsub = null;
    }
    void wakeLock.releaseAll();

    while (this.pendingFileCleanups.length > 0) {
      const fn = this.pendingFileCleanups.pop();
      if (fn) void fn().catch(() => {});
    }

    if (this.joinTimeoutTimer) {
      clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
    if (this.dcKeepaliveTimer) {
      clearInterval(this.dcKeepaliveTimer);
      this.dcKeepaliveTimer = null;
    }
    if (this.peer) {
      this.peer.close();
      this.peer = null;
    }
    this.dataChannel = null;
    this.fileChannel = null;
    this.workspace = null;
    this.roomCode = '';
    this.isSendingFile = false;
    if (this.virtualDrive) {
      this.virtualDrive.cleanup();
      this.virtualDrive = null;
    }
    this.transferManager.clear();
  }
}