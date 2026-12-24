import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Check,
  Copy,
  Link2,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { PinnPointtLogo } from '../../components/PinnPointtLogo';
import type { AppConnectionState } from '../types';

interface PairingLobbyProps {
  tier: PerformanceTier;
  state: AppConnectionState;
  roomCode: string;
  myUsername: string;
  joiningStageText: string;
  telemetryText: string;
  errorMessage: string;
  initialTab?: 'host' | 'join';
  onCreateRoom: () => void;
  onJoinRoom: (code: string, secret?: string) => void;
  onRetryConnection: () => void;
  onOpenSettings?: () => void;
  onUpdateUsername: (name: string) => void;
  onRandomizeUsername: () => void;
  onRenderQr: (canvas: HTMLCanvasElement, code: string) => void;
  onCopyCode: () => Promise<boolean>;
  onCopyLink: () => Promise<boolean>;
  onStartScanner: (
    video: HTMLVideoElement,
    onDetected: (code: string, secret?: string) => void,
    onError: (msg: string) => void,
  ) => Promise<void>;
  onStopScanner: () => void;
  extractRoomCode: (input: string) => string | null;
  extractRoomInvite?: (input: string) => { code: string; secret?: string } | null;
  queuedFiles?: File[];
  onRemoveQueuedFile?: (index: number) => void;
}

export const PairingLobby: React.FC<PairingLobbyProps> = ({
  tier,
  state,
  roomCode,
  myUsername,
  joiningStageText,
  telemetryText,
  errorMessage,
  initialTab = 'host',
  onCreateRoom,
  onJoinRoom,
  onRetryConnection,
  onOpenSettings,
  onUpdateUsername,
  onRandomizeUsername,
  onRenderQr,
  onCopyCode,
  onCopyLink,
  onStartScanner,
  onStopScanner,
  extractRoomCode,
  extractRoomInvite,
  queuedFiles = [],
  onRemoveQueuedFile,
}) => {
  const reduceMotion = useReducedMotion();
  const [lobbyMode, setLobbyMode] = useState<'host' | 'join'>(initialTab);
  const [joinAttempted, setJoinAttempted] = useState(false);
  const [nameDraft, setNameDraft] = useState(myUsername);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // 6-slot segmented room code input state
  const [slots, setSlots] = useState<string[]>(['', '', '', '', '', '']);
  const [pastedSecret, setPastedSecret] = useState<string | undefined>(undefined);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerHint, setScannerHint] = useState('Aim camera at the QR code on the other screen.');

  const iconHidden = reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.82 };
  const iconShown = reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 };
  const iconTransition = { type: 'spring' as const, duration: 0.18, bounce: 0 };

  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const slotRefs = useRef<Array<HTMLInputElement | null>>([]);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const scannerVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    setNameDraft(myUsername);
  }, [myUsername]);

  useEffect(() => {
    if (state === 'creating' && roomCode && qrCanvasRef.current) {
      onRenderQr(qrCanvasRef.current, roomCode);
    }
  }, [onRenderQr, roomCode, state, lobbyMode]);

  useEffect(() => {
    if (state === 'joining') {
      setLobbyMode('join');
    }
  }, [state]);

  useEffect(() => {
    return () => {
      onStopScanner();
    };
  }, [onStopScanner]);

  const commitName = () => {
    const raw = nameInputRef.current ? nameInputRef.current.value : nameDraft;
    const clean = raw.trim();
    if (clean) {
      setNameDraft(clean);
      onUpdateUsername(clean);
    } else {
      setNameDraft(myUsername);
    }
  };

  const handleCopyCodeClick = async () => {
    const ok = await onCopyCode();
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1500);
    }
  };

  const handleCopyLinkClick = async () => {
    const ok = await onCopyLink();
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1500);
    }
  };

  const joinedCodeValue = slots.join('').replace(/\s+/g, '').toUpperCase();

  const closeScanner = useCallback(() => {
    onStopScanner();
    setScannerOpen(false);
  }, [onStopScanner]);

  useEffect(() => {
    if (!scannerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeScanner();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeScanner, scannerOpen]);

  const handleConnectSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (joinedCodeValue.length < 6) {
      setJoinError('Enter all 6 characters of the room code before connecting.');
      const firstEmpty = slots.findIndex((s) => !s);
      slotRefs.current[firstEmpty === -1 ? 5 : firstEmpty]?.focus();
      return;
    }
    setJoinError(null);
    setJoinAttempted(true);
    onStopScanner();
    setScannerOpen(false);
    onJoinRoom(joinedCodeValue, pastedSecret);
  };

  const handleSlotChange = (index: number, raw: string) => {
    setJoinError(null);
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleaned) {
      const next = [...slots];
      next[index] = '';
      setSlots(next);
      return;
    }

    // Handle multi-character typing or paste directly inside a single slot
    if (cleaned.length > 1) {
      const invite = extractRoomInvite?.(raw);
      const extracted = invite?.code || extractRoomCode(raw) || cleaned.slice(0, 6);
      setPastedSecret(invite?.secret);
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < Math.min(6, extracted.length); i++) {
        next[i] = extracted[i];
      }
      setSlots(next);
      const targetIdx = Math.min(5, Math.max(0, extracted.length - 1));
      slotRefs.current[targetIdx]?.focus();
      return;
    }

    setPastedSecret(undefined);
    const next = [...slots];
    next[index] = cleaned;
    setSlots(next);
    if (index < 5) {
      slotRefs.current[index + 1]?.focus();
    }
  };

  const handleSlotKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Backspace') {
      if (!slots[index] && index > 0) {
        e.preventDefault();
        const next = [...slots];
        next[index - 1] = '';
        setSlots(next);
        slotRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      slotRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      slotRefs.current[index + 1]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleConnectSubmit();
    }
  };

  const handleSlotPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const raw = e.clipboardData?.getData('text') || '';
    const invite = extractRoomInvite?.(raw);
    const extracted = invite?.code || extractRoomCode(raw) || raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
    if (!extracted) {
      setJoinError('Clipboard does not contain a valid 6-character room code or link.');
      return;
    }
    setPastedSecret(invite?.secret);
    setJoinError(null);
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < Math.min(6, extracted.length); i++) {
      next[i] = extracted[i];
    }
    setSlots(next);
    slotRefs.current[Math.min(5, Math.max(0, extracted.length - 1))]?.focus();
  };

  const openScanner = async () => {
    setJoinError(null);
    setScannerOpen(true);
    setScannerHint('Requesting camera access...');
    let attempts = 0;
    const attachWhenMounted = () => {
      if (scannerVideoRef.current) {
        void onStartScanner(
          scannerVideoRef.current,
          (code, secret) => {
            setScannerOpen(false);
            onJoinRoom(code, secret);
          },
          (msg) => {
            setScannerOpen(false);
            setJoinError(msg);
          },
        );
        setScannerHint('Point camera at the QR code on the other device.');
        return;
      }
      if (attempts < 15) {
        attempts += 1;
        requestAnimationFrame(attachWhenMounted);
      }
    };
    requestAnimationFrame(attachWhenMounted);
  };

  // Removed duplicate closeScanner helper (now memoized above for Escape handler)

  const displayChars = (roomCode || '······').split('');

  const showInlineJoinError = state === 'error' && lobbyMode === 'join' && joinAttempted;
  const activeJoinError = joinError || (showInlineJoinError ? errorMessage : null);

  return (
    <div className="min-h-[calc(100dvh-8.5rem)] w-full flex flex-col items-center justify-center px-4 py-8 sm:py-12">
      <motion.div
        initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 8, scale: 0.99 } : false}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
        className="w-full max-w-[540px] bg-white dark:bg-[#15171C] border border-transparent rounded-3xl p-5 sm:p-7 shadow-[0_0_0_1px_rgba(17,18,20,0.06),0_2px_4px_-1px_rgba(17,18,20,0.06),0_24px_56px_-20px_rgba(17,18,20,0.12)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.09),0_24px_60px_-20px_rgba(0,0,0,0.65)]"
      >
        {/* Top Controls: Segmented Host/Join Switch + Compact Editable Device Name */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E8E6DF] dark:border-white/10">
          {state !== 'joining' && !(state === 'error' && !showInlineJoinError) ? (
            <div
              role="tablist"
              aria-label="Pairing mode"
              className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 rounded-full p-1"
            >
              {(['host', 'join'] as const).map((mode) => {
                const active = lobbyMode === mode;
                const label = mode === 'host' ? 'Host a room' : 'Join a room';
                return (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`lobby-tab-${mode}`}
                    onClick={() => {
                      setLobbyMode(mode);
                      setJoinError(null);
                      setJoinAttempted(false);
                      if (state === 'error' && mode === 'host') {
                        onCreateRoom();
                      }
                      if (mode === 'host' && scannerOpen) {
                        closeScanner();
                      }
                    }}
                    className={`relative px-4 py-2 min-h-[38px] rounded-full text-[13px] font-semibold border-0 cursor-pointer transition-[color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                      active
                        ? 'text-white dark:text-[#0E0F12]'
                        : 'text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] bg-transparent'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={tier === 'full' ? 'lobby-mode-pill' : undefined}
                        transition={{ type: 'spring', duration: 0.35, bounce: 0 }}
                        className="absolute inset-0 rounded-full bg-[#111214] dark:bg-[#F5F4F0]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 whitespace-nowrap">{label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                closeScanner();
                setJoinAttempted(false);
                onCreateRoom();
                setLobbyMode('host');
              }}
              className="btn-back-room inline-flex items-center gap-1.5 rounded-full ps-3 pe-3.5 py-2 min-h-[40px] text-[13px] font-semibold text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 cursor-pointer self-start transition-[color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to lobby</span>
            </motion.button>
          )}

          {/* Tactile Editable Device Nickname Pill */}
          <div className="group flex items-center gap-1.5 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/12 hover:bg-[#F3EFE6]/75 dark:hover:bg-[#1B1D24] hover:border-[#D5D0C5] dark:hover:border-white/20 focus-within:bg-white dark:focus-within:bg-[#15171C] focus-within:border-[#FF4F00] focus-within:ring-2 focus-within:ring-[#FF4F00]/20 px-3 py-1.5 max-w-full sm:max-w-[245px] transition-[background-color,border-color,box-shadow] duration-150">
            <button
              type="button"
              onClick={() => {
                nameInputRef.current?.focus();
                nameInputRef.current?.select();
              }}
              title="Rename this device"
              aria-label="Rename this device"
              className="p-1 text-[#FF4F00] dark:text-[#FF5E1A] opacity-80 group-hover:opacity-100 bg-transparent border-0 cursor-pointer shrink-0 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] rounded"
            >
              <Pencil size={12} aria-hidden="true" />
            </button>
            <input
              ref={nameInputRef}
              type="text"
              value={nameDraft}
              maxLength={24}
              placeholder="Your device name"
              title="Click to customize how your device appears to your peer"
              aria-label="Your device name"
              onChange={(e) => {
                const v = e.target.value;
                setNameDraft(v);
                if (v.trim().length >= 2) {
                  onUpdateUsername(v.trim());
                }
              }}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  nameInputRef.current?.blur();
                }
              }}
              className="username-input w-full min-w-0 bg-transparent border-0 py-0.5 text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] focus:outline-none truncate"
            />
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
              onClick={onRandomizeUsername}
              title="Generate a random name"
              aria-label="Generate a random device name"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="p-1 text-[#52555C] dark:text-[#A1A3AA] hover:text-[#FF4F00] dark:hover:text-[#FF5E1A] bg-transparent border-0 cursor-pointer shrink-0 transition-[color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] rounded"
            >
              <RefreshCw size={12} aria-hidden="true" />
            </motion.button>
          </div>
        </div>

        {/* Main Body */}
        <AnimatePresence mode="wait" initial={false}>
          {state === 'error' && !showInlineJoinError ? (
            <motion.div
              key="lobby-error"
              role="alert"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
              className="pt-8 pb-4 text-center flex flex-col items-center gap-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/25 flex items-center justify-center text-[#B91C1C] dark:text-[#FCA5A5]">
                <AlertCircle size={22} aria-hidden="true" />
              </div>
              <div className="space-y-1.5 max-w-sm">
                <h1 className="text-[1.25rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em]">
                  Connection interrupted
                </h1>
                <p className="text-[14px] text-[#52555C] dark:text-[#A1A3AA] m-0 leading-relaxed">
                  {errorMessage}
                </p>
                {telemetryText && telemetryText.includes('ICE:') && (
                  <p className="font-mono-data text-[11.5px] text-[#52555C] dark:text-[#A1A3AA] m-0 pt-1">
                    {telemetryText}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={onRetryConnection}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] px-4 py-2.5 min-h-[44px] text-[13.5px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] focus-visible:ring-offset-2"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Retry connection</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => {
                    setJoinAttempted(false);
                    setLobbyMode('host');
                    onCreateRoom();
                  }}
                  className="inline-flex items-center justify-center rounded-full bg-[#FAF9F5] dark:bg-[#1D2028] text-[#111214] dark:text-[#F5F4F0] border border-[#E8E6DF] dark:border-white/10 px-4 py-2.5 min-h-[44px] text-[13.5px] font-semibold cursor-pointer hover:bg-[#F3EFE6] dark:hover:bg-white/10 transition-[background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  Host a new room
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => {
                    setJoinAttempted(false);
                    setLobbyMode('join');
                    onCreateRoom();
                  }}
                  className="inline-flex items-center justify-center rounded-full bg-[#FAF9F5] dark:bg-[#1D2028] text-[#111214] dark:text-[#F5F4F0] border border-[#E8E6DF] dark:border-white/10 px-4 py-2.5 min-h-[44px] text-[13.5px] font-semibold cursor-pointer hover:bg-[#F3EFE6] dark:hover:bg-white/10 transition-[background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  Enter another code
                </motion.button>
                {onOpenSettings && errorMessage.toLowerCase().includes('turn') && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="w-full text-[12.5px] font-semibold text-[#2546FF] dark:text-[#6B8AFF] bg-transparent border-0 pt-1 cursor-pointer hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] rounded"
                  >
                    Add free 20 GB relay in Settings
                  </button>
                )}
              </div>
            </motion.div>
          ) : state === 'joining' ? (
            <motion.div
              key="lobby-connecting"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.99 }}
              transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              className="py-10 flex flex-col items-center text-center gap-5"
            >
              <div className="w-16 h-16 rounded-2xl bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 flex items-center justify-center">
                <PinnPointtLogo size={38} isConnecting />
              </div>
              <div className="space-y-1.5">
                <div className="font-mono-data text-[13px] font-bold tracking-wider uppercase text-[#2546FF] dark:text-[#6B8AFF]">
                  Room {roomCode ? `${roomCode.slice(0, 3)}-${roomCode.slice(3)}` : 'Link'}
                </div>
                <h1 className="radar-status-label text-[1.25rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em]">
                  {joiningStageText}
                </h1>
                <p className="radar-telemetry font-mono-data text-[12px] text-[#52555C] dark:text-[#A1A3AA] m-0">
                  {telemetryText}
                </p>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={onRetryConnection}
                  className="inline-flex items-center gap-2 rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] ps-4 pe-5 py-2.5 min-h-[44px] text-[13.5px] font-semibold border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Retry</span>
                </motion.button>
              </div>
            </motion.div>
          ) : lobbyMode === 'host' ? (
            <motion.div
              key="lobby-host"
              initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={tier === 'full' && !reduceMotion ? { opacity: 0, y: -6 } : undefined}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
              className="pt-7 flex flex-col items-center text-center"
            >
              <span className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.06em] text-[#52555C] dark:text-[#A1A3AA] mb-1.5">
                Zero-Login Encrypted Device Bridge
              </span>
              <h1 className="text-[1.4rem] sm:text-[1.6rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 mb-1.5 tracking-[-0.02em]">
                Connect another device
              </h1>
              <p className="text-[14px] text-[#52555C] dark:text-[#A1A3AA] m-0 mb-6 max-w-sm">
                Instant clipboard sync, encrypted chat, zero-trace previews, and direct file transfers with zero accounts or cloud storage.
              </p>

              {/* Electric Cobalt Framed QR Card with Concentric Hardware Brackets (24px outer = 12px inner + 12px padding) */}
              <div className="relative p-3 rounded-3xl border-2 border-[#2546FF]/45 dark:border-[#4B6BFF]/60 bg-[#2546FF]/[0.04] dark:bg-[#4B6BFF]/[0.08] mb-6">
                <span className="pointer-events-none absolute -top-0.5 -left-0.5 w-3.5 h-3.5 border-t-[3px] border-l-[3px] border-[#2546FF] dark:border-[#4B6BFF] rounded-tl-3xl" aria-hidden="true" />
                <span className="pointer-events-none absolute -top-0.5 -right-0.5 w-3.5 h-3.5 border-t-[3px] border-r-[3px] border-[#2546FF] dark:border-[#4B6BFF] rounded-tr-3xl" aria-hidden="true" />
                <span className="pointer-events-none absolute -bottom-0.5 -left-0.5 w-3.5 h-3.5 border-b-[3px] border-l-[3px] border-[#2546FF] dark:border-[#4B6BFF] rounded-bl-3xl" aria-hidden="true" />
                <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 border-b-[3px] border-r-[3px] border-[#2546FF] dark:border-[#4B6BFF] rounded-br-3xl" aria-hidden="true" />

                <div className="qr-canvas-wrap bg-white rounded-xl p-3 flex items-center justify-center shadow-xs min-w-[196px] min-h-[196px]">
                  {roomCode ? (
                    <canvas
                      ref={qrCanvasRef}
                      width={180}
                      height={180}
                      aria-label="Room QR code"
                      className="block w-[176px] h-[176px]"
                    />
                  ) : (
                    <div className="font-mono-data text-[12px] text-[#52555C] px-3 text-center">
                      {joiningStageText && joiningStageText.toLowerCase().includes('waking')
                        ? joiningStageText
                        : 'Generating room...'}
                    </div>
                  )}
                </div>
              </div>

              {/* Large Tappable Room Code + Secondary Actions */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 mb-6">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handleCopyCodeClick}
                  title="Copy room code"
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                  className="room-code-display inline-flex items-center gap-2.5 rounded-2xl bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/12 hover:border-[#2546FF]/50 dark:hover:border-[#4B6BFF]/60 px-4 py-2.5 min-h-[48px] cursor-pointer transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  <span className="font-mono-data text-[1.45rem] font-extrabold tracking-[0.06em] text-[#111214] dark:text-[#F5F4F0] inline-flex items-center">
                    {displayChars.slice(0, 3).map((ch, i) => (
                      <span key={`a-${i}`} className="digit tabular-nums">
                        {ch}
                      </span>
                    ))}
                    <span className="text-[#52555C] dark:text-[#A1A3AA] px-1" aria-hidden="true">
                      -
                    </span>
                    {displayChars.slice(3, 6).map((ch, i) => (
                      <span key={`b-${i}`} className="digit tabular-nums">
                        {ch}
                      </span>
                    ))}
                  </span>
                  <span className="text-[#52555C] dark:text-[#A1A3AA] inline-flex items-center">
                    <AnimatePresence initial={false} mode="popLayout">
                      <motion.span
                        key={copiedCode ? 'code-copied' : 'code-copy'}
                        initial={iconHidden}
                        animate={iconShown}
                        exit={iconHidden}
                        transition={iconTransition}
                        className="inline-flex items-center"
                      >
                        {copiedCode ? (
                          <Check size={16} className="text-[#10B981]" aria-hidden="true" />
                        ) : (
                          <Copy size={16} aria-hidden="true" />
                        )}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handleCopyLinkClick}
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/12 hover:border-[#2546FF]/50 dark:hover:border-[#4B6BFF]/60 ps-3.5 pe-4 py-2.5 min-h-[48px] text-[13px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  <AnimatePresence initial={false} mode="popLayout">
                    <motion.span
                      key={copiedLink ? 'link-copied' : 'link-copy'}
                      initial={iconHidden}
                      animate={iconShown}
                      exit={iconHidden}
                      transition={iconTransition}
                      className="inline-flex items-center"
                    >
                      {copiedLink ? (
                        <Check size={14} className="text-[#10B981]" aria-hidden="true" />
                      ) : (
                        <Link2 size={14} className="text-[#2546FF] dark:text-[#6B8AFF]" aria-hidden="true" />
                      )}
                    </motion.span>
                  </AnimatePresence>
                  <span>{copiedLink ? 'Copied!' : 'Copy room link'}</span>
                </motion.button>
              </div>

              {/* Clean Waiting Footer */}
              <div className="w-full pt-5 mt-1 border-t border-[#E8E6DF] dark:border-white/10 flex items-center justify-center gap-2.5 text-[13px] font-medium text-[#52555C] dark:text-[#A1A3AA]">
                <PinnPointtLogo size={20} isConnecting />
                <span>Waiting for your other device to scan or enter the code.</span>
              </div>

              {queuedFiles.length > 0 && (
                <div className="w-full mt-4 pt-3 border-t border-[#E8E6DF] dark:border-white/10 text-left">
                  <div className="font-mono-data text-[11px] font-semibold uppercase tracking-wider text-[#52555C] dark:text-[#A1A3AA] mb-2">
                    Ready to send on connect ({queuedFiles.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {queuedFiles.map((file, idx) => (
                      <span
                        key={`${file.name}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/12 px-2.5 py-1 text-[12px] font-medium text-[#111214] dark:text-[#F5F4F0] max-w-full"
                      >
                        <span className="truncate max-w-[180px]">{file.name}</span>
                        {onRemoveQueuedFile && (
                          <button
                            type="button"
                            onClick={() => onRemoveQueuedFile(idx)}
                            aria-label={`Remove ${file.name}`}
                            className="text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-white bg-transparent border-0 p-0 cursor-pointer text-[12px] leading-none"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <motion.form
              key="lobby-join"
              onSubmit={handleConnectSubmit}
              initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={tier === 'full' && !reduceMotion ? { opacity: 0, y: -6 } : undefined}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
              className="pt-7 flex flex-col items-center text-center"
            >
              <span className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.06em] text-[#52555C] dark:text-[#A1A3AA] mb-1.5">
                Zero-Login Encrypted Device Bridge
              </span>
              <h1 className="text-[1.4rem] sm:text-[1.6rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 mb-1.5 tracking-[-0.02em]">
                Join an open room
              </h1>
              <p className="text-[14px] text-[#52555C] dark:text-[#A1A3AA] m-0 mb-6 max-w-sm">
                Enter the 6-character code, paste an invite link, or scan the QR code to bridge both screens directly.
              </p>

              {/* 6-Slot Segmented Room Code Input */}
              <div className="flex items-center justify-center gap-1.5 sm:gap-2.5 mb-4" role="group" aria-label="6-character room code">
                {slots.map((char, idx) => (
                  <React.Fragment key={idx}>
                    {idx === 3 && (
                      <span className="font-mono-data text-[18px] font-bold text-[#52555C] dark:text-[#A1A3AA] px-1 select-none" aria-hidden="true">
                        -
                      </span>
                    )}
                    <input
                      ref={(node) => {
                        slotRefs.current[idx] = node;
                      }}
                      type="text"
                      inputMode="text"
                      autoComplete="off"
                      autoCapitalize="characters"
                      value={char}
                      data-testid={`join-code-slot-${idx}`}
                      aria-label={`Room code character ${idx + 1} of 6`}
                      aria-invalid={Boolean(activeJoinError)}
                      aria-describedby={activeJoinError ? 'join-code-error' : undefined}
                      onChange={(e) => handleSlotChange(idx, e.target.value)}
                      onKeyDown={(e) => handleSlotKeyDown(idx, e)}
                      onPaste={handleSlotPaste}
                      className={`code-char font-mono-data w-10 h-12 sm:w-12 sm:h-14 text-center text-[1.25rem] sm:text-[1.45rem] font-extrabold uppercase rounded-xl bg-[#FAF9F5] dark:bg-[#0E0F12] text-[#111214] dark:text-[#F5F4F0] border transition-[border-color,box-shadow] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                        activeJoinError
                          ? 'border-[#EF4444]'
                          : char
                            ? 'border-[#2546FF]/60 dark:border-[#4B6BFF]/70'
                            : 'border-[#E8E6DF] dark:border-white/15 focus:border-[#2546FF]'
                      }`}
                    />
                  </React.Fragment>
                ))}
              </div>

              {/* Accessible Inline Form Error Feedback (never clears typed slots) */}
              <AnimatePresence>
                {activeJoinError && (
                  <motion.div
                    id="join-code-error"
                    role="alert"
                    aria-live="assertive"
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                    className="mb-4 inline-flex items-center gap-2 rounded-xl border-s-4 border-s-[#EF4444] border border-[#EF4444]/25 bg-[#EF4444]/[0.06] dark:bg-[#EF4444]/[0.12] px-3.5 py-2 text-[13px] font-medium text-[#B91C1C] dark:text-[#FCA5A5] text-start"
                  >
                    <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
                    <span>{activeJoinError}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Inline Camera QR Scanner Preview */}
              {scannerOpen && (
                <div className="w-full mb-5 rounded-2xl border border-[#2546FF]/35 bg-[#0E0F12] overflow-hidden p-3 flex flex-col items-center gap-2.5">
                  <video
                    ref={scannerVideoRef}
                    autoPlay
                    muted
                    playsInline
                    aria-label="QR code camera preview"
                    className="w-full max-h-[220px] rounded-xl object-cover bg-black"
                  />
                  <div className="w-full flex items-center justify-between gap-2 text-[12px] text-[#A1A3AA]">
                    <span>{scannerHint}</span>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      onClick={closeScanner}
                      className="rounded-full bg-white/10 hover:bg-white/20 text-white px-3 py-1 text-[12px] font-semibold border-0 cursor-pointer shrink-0 transition-[background-color] duration-150"
                    >
                      Stop camera
                    </motion.button>
                  </div>
                </div>
              )}

              <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 mt-1">
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.97 }}
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                  className="btn-connect-room flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] px-6 py-3 min-h-[46px] text-[14px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] focus-visible:ring-offset-2"
                >
                  <span>Connect</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                  aria-pressed={scannerOpen}
                  onClick={scannerOpen ? closeScanner : openScanner}
                  className="btn-scan-qr-inline inline-flex items-center justify-center gap-2 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] text-[#111214] dark:text-[#F5F4F0] border border-[#E8E6DF] dark:border-white/15 ps-4 pe-5 py-3 min-h-[46px] text-[13.5px] font-semibold cursor-pointer hover:border-[#2546FF]/50 dark:hover:border-[#4B6BFF]/60 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  <Camera size={15} className="text-[#2546FF] dark:text-[#6B8AFF]" aria-hidden="true" />
                  <span>{scannerOpen ? 'Cancel scan' : 'Scan QR'}</span>
                </motion.button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
};
