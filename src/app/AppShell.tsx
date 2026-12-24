import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  Copy,
  HelpCircle,
  LogOut,
  Moon,
  Settings,
  Sun,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ThemeProvider, useTheme } from '../context/ThemeProvider';
import { usePerformanceTier } from '../hooks/usePerformanceTier';
import { PinnPointtLogo } from '../components/PinnPointtLogo';
import type { DocTab } from '../ui/legalModal';
import { usePinnPointtEngine } from './usePinnPointtEngine';

const PairingLobby = lazy(() =>
  import('./components/PairingLobby').then((m) => ({ default: m.PairingLobby })),
);
const ActiveRoomWorkspace = lazy(() =>
  import('./components/ActiveRoomWorkspace').then((m) => ({ default: m.ActiveRoomWorkspace })),
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);

interface AppShellProps {
  initialRoomFromUrl: string | null;
  initialSecretFromUrl?: string | null;
}

const AppContent: React.FC<AppShellProps> = ({ initialRoomFromUrl, initialSecretFromUrl = null }) => {
  const tier = usePerformanceTier();
  const reduceMotion = useReducedMotion();
  const { theme, toggleTheme } = useTheme();
  const engine = usePinnPointtEngine(initialRoomFromUrl, initialSecretFromUrl);

  const [logoHovered, setLogoHovered] = useState(false);
  const [copiedHeaderCode, setCopiedHeaderCode] = useState(false);
  const [confirmLeaveTarget, setConfirmLeaveTarget] = useState<'home' | 'leave' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const stayInRoomBtnRef = useRef<HTMLButtonElement>(null);
  const leaveDialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const handleOpenSettings = () => {
    setSettingsMounted(true);
    setSettingsOpen(true);
  };

  useEffect(() => {
    if (engine.state === 'creating' || engine.state === 'joining') {
      void import('./components/ActiveRoomWorkspace');
    }
  }, [engine.state]);

  useEffect(() => {
    if (!confirmLeaveTarget) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stayInRoomBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmLeaveTarget(null);
        return;
      }
      if (e.key === 'Tab' && leaveDialogRef.current) {
        const focusables = Array.from(
          leaveDialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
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
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [confirmLeaveTarget]);

  const iconHidden = reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.82 };
  const iconShown = reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 };
  const iconTransition = { type: 'spring' as const, duration: 0.24, bounce: 0 };

  const hasActiveTransfer = useMemo(
    () => engine.transfers.some((t) => t.status === 'transferring'),
    [engine.transfers],
  );

  const formattedCode = engine.roomCode
    ? `${engine.roomCode.slice(0, 3)}-${engine.roomCode.slice(3)}`
    : 'DIRECT';

  const handleHeaderCodeCopy = async () => {
    const ok = await engine.copyRoomCode();
    if (ok) {
      setCopiedHeaderCode(true);
      setTimeout(() => setCopiedHeaderCode(false), 1400);
    }
  };

  const handleBrandClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (hasActiveTransfer) {
      e.preventDefault();
      setConfirmLeaveTarget('home');
    }
  };

  const handleLeaveRoomClick = () => {
    if (hasActiveTransfer) {
      setConfirmLeaveTarget('leave');
      return;
    }
    engine.leaveRoom();
  };

  return (
    <div
      data-performance-tier={tier}
      className={`${
        engine.state === 'connected' ? 'h-dvh overflow-hidden' : 'min-h-screen'
      } flex flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]`}
    >
      {/* Full-Width Top Workspace Bar (h-14, mathematically centered 3-column grid when connected) */}
      <header className="sticky top-0 z-50 h-14 w-full backdrop-blur-md bg-[var(--ds-bg)]/90 border-b border-[var(--ds-border)]">
        <div
          className={
            engine.state === 'connected'
              ? 'h-full w-full px-4 sm:px-6 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4'
              : 'h-full max-w-[1520px] w-[94vw] mx-auto grid grid-cols-[1fr_auto] items-center gap-2 sm:gap-4'
          }
        >
          {/* Left column: Brand Logo + Wordmark */}
          <a
            href="/"
            onClick={handleBrandClick}
            onMouseEnter={() => setLogoHovered(true)}
            onMouseLeave={() => setLogoHovered(false)}
            className="justify-self-start inline-flex items-center gap-2 text-[var(--ds-ink)] no-underline shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
          >
            <PinnPointtLogo
              size={26}
              isConnecting={engine.state === 'creating' || engine.state === 'joining'}
              hovered={logoHovered}
            />
            <span className="nav-title text-[16px] sm:text-[17px] font-extrabold tracking-tight">
              PinnPointt
            </span>
          </a>

          {/* Center column: Live connection pill locked to mathematical viewport center */}
          {engine.state === 'connected' && (
            <div className="justify-self-center hidden sm:flex items-center justify-center min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] px-3.5 h-9 min-w-0">
                <span
                  style={{ backgroundColor: 'var(--ds-success)' }}
                  className={`status-dot connected w-1.5 h-1.5 rounded-full shrink-0 ${
                    tier === 'full' ? 'animate-pulse' : ''
                  }`}
                  aria-hidden="true"
                />
                <span className="peer-name text-[13px] font-semibold text-[var(--ds-ink)] truncate max-w-[180px]">
                  {engine.peerUsername}
                </span>
                <span className="text-[var(--ds-ink-muted)]/50" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={handleHeaderCodeCopy}
                  title="Copy room code"
                  aria-label={`Copy room code ${formattedCode}`}
                  className="room-code-chip inline-flex items-center gap-1.5 font-mono-data text-[12px] font-bold text-[var(--ds-ink)] bg-transparent border-0 p-0 cursor-pointer hover:text-[var(--ds-accent-text)] transition-[color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] rounded"
                >
                  <span>{formattedCode}</span>
                  <AnimatePresence initial={false} mode="popLayout">
                    <motion.span
                      key={copiedHeaderCode ? 'hdr-copied' : 'hdr-copy'}
                      initial={iconHidden}
                      animate={iconShown}
                      exit={iconHidden}
                      transition={iconTransition}
                      className="inline-flex items-center"
                    >
                      {copiedHeaderCode ? (
                        <Check size={12} style={{ color: 'var(--ds-success)' }} aria-hidden="true" />
                      ) : (
                        <Copy size={12} className="opacity-70" aria-hidden="true" />
                      )}
                    </motion.span>
                  </AnimatePresence>
                </button>
              </div>
            </div>
          )}

          {/* Right column: Sound, Help, Settings, Theme toggle & Leave room */}
          <div className="justify-self-end flex items-center gap-2 shrink-0">
            <motion.button
              type="button"
              onClick={engine.toggleSound}
              whileTap={{ scale: 0.97 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              data-testid="app-sound-toggle"
              title="Sound effects"
              aria-label={engine.soundMuted ? 'Sound effects (muted)' : 'Sound effects (on)'}
              aria-pressed={!engine.soundMuted}
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="w-9 h-9 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] text-[var(--ds-ink-muted)] hover:text-[var(--ds-ink)] hover:bg-[var(--ds-surface-hover)] inline-flex items-center justify-center cursor-pointer transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
            >
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                  key={engine.soundMuted ? 'sound-off' : 'sound-on'}
                  initial={iconHidden}
                  animate={iconShown}
                  exit={iconHidden}
                  transition={iconTransition}
                  className="inline-flex"
                >
                  {engine.soundMuted ? (
                    <VolumeX size={15} strokeWidth={1.9} aria-hidden="true" />
                  ) : (
                    <Volume2 size={15} strokeWidth={1.9} aria-hidden="true" />
                  )}
                </motion.span>
              </AnimatePresence>
            </motion.button>

            <motion.button
              type="button"
              onClick={() => {
                void import('../ui/onboardingModal').then((m) => m.openOnboardingModal());
              }}
              whileTap={{ scale: 0.97 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              data-testid="app-help-trigger"
              title="Room help"
              aria-label="Room help"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="w-9 h-9 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] text-[var(--ds-ink-muted)] hover:text-[var(--ds-ink)] hover:bg-[var(--ds-surface-hover)] inline-flex items-center justify-center cursor-pointer transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
            >
              <HelpCircle size={15} strokeWidth={1.9} aria-hidden="true" />
            </motion.button>

            <motion.button
              type="button"
              onClick={handleOpenSettings}
              whileTap={{ scale: 0.97 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              data-testid="app-settings-trigger"
              title="Relay & network settings"
              aria-label="Settings"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="w-9 h-9 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] text-[var(--ds-ink-muted)] hover:text-[var(--ds-ink)] hover:bg-[var(--ds-surface-hover)] inline-flex items-center justify-center cursor-pointer transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] relative"
            >
              <Settings size={15} strokeWidth={1.9} aria-hidden="true" />
              {engine.usingCustomRelay && (
                <span
                  style={{ backgroundColor: 'var(--ds-success)' }}
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  aria-hidden="true"
                />
              )}
            </motion.button>

            {/* Shared Circular View Transition Theme Toggle */}
            <motion.button
              type="button"
              onClick={(e) => toggleTheme(e)}
              whileTap={{ scale: 0.97 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              data-testid="app-theme-toggle"
              aria-label={theme === 'dark' ? 'Toggle theme (currently dark)' : 'Toggle theme (currently light)'}
              title="Toggle theme"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="btn-theme-toggle w-9 h-9 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] text-[var(--ds-ink)] hover:bg-[var(--ds-surface-hover)] inline-flex items-center justify-center cursor-pointer transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
            >
              <AnimatePresence mode="wait" initial={false}>
                {theme === 'dark' ? (
                  <motion.span
                    key="app-sun"
                    initial={reduceMotion ? { opacity: 0 } : { rotate: -60, scale: 0.7, opacity: 0 }}
                    animate={reduceMotion ? { opacity: 1 } : { rotate: 0, scale: 1, opacity: 1 }}
                    exit={reduceMotion ? { opacity: 0 } : { rotate: 60, scale: 0.7, opacity: 0 }}
                    transition={iconTransition}
                    className="inline-flex"
                  >
                    <Sun size={15} strokeWidth={2.1} aria-hidden="true" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="app-moon"
                    initial={reduceMotion ? { opacity: 0 } : { rotate: 60, scale: 0.7, opacity: 0 }}
                    animate={reduceMotion ? { opacity: 1 } : { rotate: 0, scale: 1, opacity: 1 }}
                    exit={reduceMotion ? { opacity: 0 } : { rotate: -60, scale: 0.7, opacity: 0 }}
                    transition={iconTransition}
                    className="inline-flex"
                  >
                    <Moon size={15} strokeWidth={2.1} aria-hidden="true" />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>

            {engine.state === 'connected' && (
              <motion.button
                type="button"
                onClick={handleLeaveRoomClick}
                whileTap={{ scale: 0.97 }}
                transition={{ duration: 0.15, ease: 'easeOut' }}
                title="Leave room"
                aria-label="Leave room"
                style={{ WebkitTapHighlightColor: 'transparent' }}
                className="btn-leave-room inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] hover:border-[var(--ds-focus)]/60 hover:text-[var(--ds-focus)] text-[var(--ds-ink)] w-9 sm:w-auto px-0 sm:ps-3 sm:pe-3.5 h-9 text-[12.5px] font-semibold cursor-pointer transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
              >
                <LogOut size={14} strokeWidth={2} aria-hidden="true" />
                <span className="hidden sm:inline">Leave room</span>
              </motion.button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile-Only (< 640px) Full-Width Connected Peer Bar: zero truncation on 375px */}
      {engine.state === 'connected' && (
        <div
          data-testid="mobile-peer-bar"
          className="sm:hidden bg-[var(--ds-bg)] border-b border-[var(--ds-border)] px-4 py-2 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              style={{ backgroundColor: 'var(--ds-success)' }}
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${tier === 'full' ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            <span className="text-[12.5px] font-medium text-[var(--ds-ink-muted)] shrink-0">
              Connected to
            </span>
            <span className="mobile-peer-name text-[12.5px] font-bold text-[var(--ds-ink)] break-words">
              {engine.peerUsername}
            </span>
          </div>
          <button
            type="button"
            onClick={handleHeaderCodeCopy}
            title="Copy room code"
            aria-label={`Copy room code ${formattedCode}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] px-2.5 py-1 font-mono-data text-[11.5px] font-bold text-[var(--ds-ink)] shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
          >
            <span>{formattedCode}</span>
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={copiedHeaderCode ? 'mob-copied' : 'mob-copy'}
                initial={iconHidden}
                animate={iconShown}
                exit={iconHidden}
                transition={iconTransition}
                className="inline-flex items-center"
              >
                {copiedHeaderCode ? (
                  <Check size={11} style={{ color: 'var(--ds-success)' }} aria-hidden="true" />
                ) : (
                  <Copy size={11} className="opacity-70" aria-hidden="true" />
                )}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>
      )}

      {/* Main Content: Pairing Lobby <-> Connected Workspace */}
      <main className="flex-1 min-h-0 flex flex-col">
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center p-8" aria-busy="true">
              <span
                className="w-5 h-5 rounded-full border-2 border-[#E8E6DF] dark:border-white/15 border-t-[#111214] dark:border-t-white animate-spin"
                aria-label="Loading workspace"
              />
            </div>
          }
        >
          <AnimatePresence mode="wait">
            {engine.state === 'connected' ? (
              <ActiveRoomWorkspace
                key="view-workspace"
                tier={tier}
                peerUsername={engine.peerUsername}
                connectionType={engine.connectionType}
                usingCustomRelay={engine.usingCustomRelay}
                safetyCode={engine.safetyCode}
                linkSecretBound={engine.linkSecretBound}
                isReconnecting={engine.isReconnecting}
                reconnectingMessage={engine.reconnectingMessage}
                relayLimitNotice={engine.relayLimitNotice}
                onDismissRelayLimitNotice={engine.dismissRelayLimitNotice}
                onOpenSettings={handleOpenSettings}
                transfers={engine.transfers}
                chatEntries={engine.chatEntries}
                unreadChatCount={engine.unreadChatCount}
                onClearUnreadChat={engine.clearUnreadChat}
                onSendMessage={engine.sendMessage}
                onFilesSelected={engine.handleQueueOrSendFiles}
                onSendClipboard={engine.sendClipboard}
                onPauseTransfer={engine.pauseTransfer}
                onResumeTransfer={engine.resumeTransfer}
                onCancelTransfer={engine.cancelTransfer}
                onDownloadTransfer={engine.downloadTransfer}
                onDownloadAllReady={engine.downloadAllReady}
                onDismissTransfer={engine.dismissTransfer}
                onShowToast={engine.showToast}
              />
            ) : (
              <div key="view-lobby" className="flex-1 flex flex-col justify-between">
                <PairingLobby
                  tier={tier}
                  state={engine.state}
                  roomCode={engine.roomCode}
                  myUsername={engine.myUsername}
                  joiningStageText={engine.joiningStageText}
                  telemetryText={engine.telemetryText}
                  errorMessage={engine.errorMessage}
                  onCreateRoom={engine.createRoom}
                  onJoinRoom={engine.joinRoom}
                  onRetryConnection={engine.retryConnection}
                  onOpenSettings={handleOpenSettings}
                  onUpdateUsername={engine.updateUsername}
                  onRandomizeUsername={engine.randomizeUsername}
                  onRenderQr={engine.renderQrIntoCanvas}
                  onCopyCode={engine.copyRoomCode}
                  onCopyLink={engine.copyRoomLink}
                  onStartScanner={engine.startScanner}
                  onStopScanner={engine.stopScanner}
                  extractRoomCode={engine.extractRoomCode}
                  extractRoomInvite={engine.extractRoomInvite}
                  queuedFiles={engine.queuedFiles}
                  onRemoveQueuedFile={engine.removeQueuedFile}
                />

              {/* Compact Editorial App Footer */}
              <footer className="border-t border-[#E8E6DF] dark:border-white/10 bg-white dark:bg-[#0E0F12] py-5 px-4">
                <div className="max-w-[1520px] w-[94vw] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[#52555C] dark:text-[#A1A3AA]">
                    <span className="footer-credit">Developed by Ankit Patra for the community</span>
                    <span aria-hidden="true">·</span>
                    <span className="footer-version font-mono-data">v1.2.5</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <a
                      href="/"
                      className="footer-link text-[12.5px] font-medium text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] no-underline transition-colors"
                    >
                      Home
                    </a>
                    {(
                      [
                        ['privacy', 'Privacy Policy'],
                        ['fair-usage', 'Fair Usage'],
                        ['disclaimer', 'Disclaimer'],
                        ['changelog', 'Changelog'],
                        ['contact', 'Contact'],
                      ] as [DocTab, string][]
                    ).map(([tab, label]) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          void import('../ui/legalModal').then((m) => m.openDocModal(tab));
                        }}
                        className="footer-link bg-transparent border-0 p-0 text-[12.5px] font-medium text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] rounded"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </footer>
            </div>
          )}
          </AnimatePresence>
        </Suspense>
      </main>

      {/* Full-Window Magnetic Drag Overlay */}
      <AnimatePresence>
        {engine.isDraggingGlobal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            className="fixed inset-0 z-[9990] bg-white/80 dark:bg-[#0E0F12]/80 backdrop-blur-md flex items-center justify-center p-6 pointer-events-none"
          >
            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.99, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              className="w-full max-w-lg rounded-3xl border-2 border-dashed border-[#2563EB] bg-white/95 dark:bg-[#15171C]/95 p-8 text-center flex flex-col items-center gap-3 shadow-2xl"
            >
              <div className="text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center">
                <Upload size={26} strokeWidth={1.8} aria-hidden="true" />
              </div>
              <div className="text-[1.25rem] font-extrabold text-[#111214] dark:text-[#F5F4F0]">
                {engine.state === 'connected' ? 'Drop to send straight across' : 'Drop to queue files for pairing'}
              </div>
              <div className="text-[13.5px] text-[#52555C] dark:text-[#A1A3AA]">
                {engine.state === 'connected'
                  ? `Streaming directly to ${engine.peerUsername}.`
                  : 'Queued files start streaming automatically once paired.'}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Transfer Leave Confirmation Dialog */}
      <AnimatePresence>
        {confirmLeaveTarget && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-confirm-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
            onClick={() => setConfirmLeaveTarget(null)}
            className="fixed inset-0 z-[9995] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
          >
            <motion.div
              ref={leaveDialogRef}
              initial={{ opacity: 0, scale: 0.98, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.99, y: 4 }}
              transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#15171C] border border-[#E8E6DF] dark:border-white/10 p-6 shadow-2xl"
            >
              <h2 id="leave-confirm-title" className="text-[1.15rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 mb-2">
                Leave during active transfer?
              </h2>
              <p className="text-[14px] text-[#52555C] dark:text-[#A1A3AA] m-0 mb-5 leading-relaxed">
                A file is still streaming to {engine.peerUsername}. Leaving this room stops the direct browser transfer immediately.
              </p>
              <div className="flex items-center justify-end gap-3">
                <motion.button
                  ref={stayInRoomBtnRef}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => setConfirmLeaveTarget(null)}
                  className="rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/15 px-4 py-2 text-[13px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  Stay in room
                </motion.button>
                {confirmLeaveTarget === 'home' ? (
                  <a
                    href="/"
                    className="rounded-full bg-[#FF4F00] hover:bg-[#FF5E1A] text-[#111214] px-4 py-2 text-[13px] font-bold no-underline transition-[background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] focus-visible:ring-offset-2"
                  >
                    Leave anyway
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmLeaveTarget(null);
                      engine.leaveRoom();
                    }}
                    className="rounded-full bg-[#FF4F00] hover:bg-[#FF5E1A] text-[#111214] px-4 py-2 text-[13px] font-bold border-0 cursor-pointer transition-[background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] focus-visible:ring-offset-2"
                  >
                    Leave anyway
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Settings & BYO-Relay Modal (Lazy Loaded) */}
      {settingsMounted && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            isConnected={engine.state === 'connected'}
            onSaved={() => {
              engine.refreshCustomRelayStatus();
            }}
          />
        </Suspense>
      )}

      {/* Quiet Toast Feedback */}
      <AnimatePresence>
        {engine.toastMessage && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="pinnpointt-toast visible fixed bottom-5 left-1/2 -translate-x-1/2 z-[9997] inline-flex items-center gap-2 rounded-full bg-[var(--ds-ink)] text-[var(--ds-bg)] px-4 py-2 text-[12.5px] font-semibold shadow-xl pointer-events-none"
          >
            <span
              style={{ backgroundColor: 'var(--ds-success)' }}
              className="w-1.5 h-1.5 rounded-full shrink-0"
              aria-hidden="true"
            />
            <span>{engine.toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const AppShell: React.FC<AppShellProps> = ({ initialRoomFromUrl, initialSecretFromUrl = null }) => {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <AppContent initialRoomFromUrl={initialRoomFromUrl} initialSecretFromUrl={initialSecretFromUrl} />
      </MotionConfig>
    </ThemeProvider>
  );
};
