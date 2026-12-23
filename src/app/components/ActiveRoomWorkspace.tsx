import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  Check,
  CheckCheck,
  Clipboard,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileArchive,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  Paperclip,
  Pause,
  Play,
  Plus,
  Send,
  ShieldAlert,
  Smile,
  Upload,
  X,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { copyTextToClipboard } from '../../lib/clipboardSync';
import { extractFilesFromDataTransfer } from '../../lib/dropFiles';
import type { ActiveConnectionType } from '../../lib/webrtc/PeerConnection';
import type { ChatFeedEntry, TransferItemState } from '../types';

interface ActiveRoomWorkspaceProps {
  tier: PerformanceTier;
  peerUsername: string;
  connectionType: ActiveConnectionType;
  usingCustomRelay: boolean;
  relayLimitNotice: string | null;
  onDismissRelayLimitNotice: () => void;
  onOpenSettings: () => void;
  transfers: TransferItemState[];
  chatEntries: ChatFeedEntry[];
  unreadChatCount: number;
  onClearUnreadChat: () => void;
  onSendMessage: (text: string) => void;
  onFilesSelected: (files: FileList | File[]) => void;
  onSendClipboard: () => Promise<boolean>;
  onPauseTransfer: (id: string) => void;
  onResumeTransfer: (id: string) => void;
  onCancelTransfer: (id: string) => void;
  onDownloadTransfer: (id: string) => void;
  onDownloadAllReady: () => void;
  onDismissTransfer: (id: string) => void;
  onShowToast: (msg: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '0 B/s';
  return `${formatBytes(bps)}/s`;
}

function formatEta(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return 'Finishing';
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  const m = Math.floor(seconds / 60);
  const s = Math.ceil(seconds % 60);
  return s === 0 ? `${m}m left` : `${m}m ${s}s left`;
}

function formatClock(timestamp: number): string {
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function extractUrls(text: string): string[] {
  const urlRegex = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;
  return text.match(urlRegex) || [];
}

function renderInlineLinks(text: string, isMine = false): React.ReactNode {
  const urlRegex = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = urlRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const url = match[0];
    parts.push(
      <a
        key={`url-${idx++}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`chat-link underline underline-offset-2 font-semibold hover:opacity-85 ${
          isMine ? 'text-white decoration-white/80' : 'text-[#2563EB] dark:text-[#60A5FA]'
        }`}
      >
        {url}
      </a>
    );
    lastIndex = match.index + url.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function getShortTypeBadge(name: string): string {
  const parts = name.split('.');
  const ext = parts.length > 1 ? parts.pop()?.toUpperCase() || '' : '';
  return ext.slice(0, 5) || 'FILE';
}

function FileTypeIcon({ name }: { name: string }) {
  const ext = name.toLowerCase().split('.').pop() || '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic'].includes(ext)) {
    return <ImageIcon size={18} strokeWidth={2} aria-hidden="true" />;
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return <FileArchive size={18} strokeWidth={2} aria-hidden="true" />;
  }
  if (['mp4', 'mov', 'mkv', 'webm', 'avi', 'mp3', 'wav'].includes(ext)) {
    return <Film size={18} strokeWidth={2} aria-hidden="true" />;
  }
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'json', 'csv', 'ts', 'js'].includes(ext)) {
    return <FileText size={18} strokeWidth={2} aria-hidden="true" />;
  }
  return <FileIcon size={18} strokeWidth={2} aria-hidden="true" />;
}

export const ActiveRoomWorkspace: React.FC<ActiveRoomWorkspaceProps> = ({
  tier,
  peerUsername,
  connectionType,
  usingCustomRelay,
  relayLimitNotice,
  onDismissRelayLimitNotice,
  onOpenSettings,
  transfers,
  chatEntries,
  unreadChatCount,
  onClearUnreadChat,
  onSendMessage,
  onFilesSelected,
  onSendClipboard,
  onPauseTransfer,
  onResumeTransfer,
  onCancelTransfer,
  onDownloadTransfer,
  onDownloadAllReady,
  onDismissTransfer,
  onShowToast,
}) => {
  const reduceMotion = useReducedMotion();
  const [mobileTab, setMobileTab] = useState<'transfers' | 'chat'>('transfers');
  const [paneDragOver, setPaneDragOver] = useState(false);
  const [composerValue, setComposerValue] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [syncedClipboard, setSyncedClipboard] = useState(false);
  const [showJumpLatest, setShowJumpLatest] = useState(false);
  const [relayTipOpen, setRelayTipOpen] = useState(false);
  const [dangerConfirmId, setDangerConfirmId] = useState<string | null>(null);

  const iconHidden = reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.82 };
  const iconShown = reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 };
  const iconTransition = { type: 'spring' as const, duration: 0.18, bounce: 0 };

  const handleClipboardSyncClick = async () => {
    const ok = await onSendClipboard();
    if (ok) {
      setSyncedClipboard(true);
      setTimeout(() => setSyncedClipboard(false), 1500);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const chatFeedRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const paneDragCounterRef = useRef(0);

  // Global keyboard shortcut: press "/" or Cmd/Ctrl+K outside inputs to focus chat composer
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (inEditable) return;
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        if (window.innerWidth < 1024) {
          setMobileTab('chat');
        }
        textareaRef.current?.focus();
        requestAnimationFrame(() => {
          textareaRef.current?.focus();
        });
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const visibleTransfers = useMemo(
    () => transfers.filter((t) => !t.dismissed),
    [transfers],
  );
  const downloadableCount = useMemo(
    () => visibleTransfers.filter((t) => t.status === 'completed' && t.hasDownload && !t.isBlockedHash && t.riskLevel === 'safe').length,
    [visibleTransfers],
  );
  const hasConversationalEntries = useMemo(
    () => chatEntries.some((entry) => entry.kind !== 'system'),
    [chatEntries],
  );
  const peerInitial = (peerUsername || 'P').trim().charAt(0).toUpperCase();

  const isRelayed = connectionType === 'relayed';
  const relayTooltipText = usingCustomRelay
    ? 'Encrypted · Relayed using your custom relay. Unlimited file transfers, live chat, and clipboard sync are enabled.'
    : 'Chat, clipboard, and files up to 3 MB work across any network. Unlimited large files transfer directly when both devices share Wi-Fi or a hotspot.';

  const renderStatusBadge = (placement: 'left' | 'right') => (
    <div
      className="relative inline-flex items-center"
      onMouseEnter={() => {
        if (isRelayed) setRelayTipOpen(true);
      }}
      onMouseLeave={() => {
        if (isRelayed) setRelayTipOpen(false);
      }}
    >
      <button
        type="button"
        onClick={() => {
          if (isRelayed) setRelayTipOpen((v) => !v);
        }}
        title={isRelayed ? relayTooltipText : 'Direct encrypted browser-to-browser connection'}
        aria-label={isRelayed ? 'Encrypted relayed connection details' : 'Encrypted direct connection'}
        aria-expanded={isRelayed ? relayTipOpen : undefined}
        style={{
          backgroundColor: isRelayed ? 'var(--ds-warning-soft)' : 'var(--ds-success-soft)',
          borderColor: 'var(--ds-border)',
          color: isRelayed ? 'var(--ds-warning)' : 'var(--ds-success)',
        }}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-data text-[11px] font-semibold leading-tight ${
          isRelayed ? 'cursor-pointer' : 'cursor-default'
        } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]`}
      >
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: isRelayed ? 'var(--ds-warning)' : 'var(--ds-success)' }}
          aria-hidden="true"
        />
        <span>{isRelayed ? 'Encrypted · Relayed' : 'Encrypted · Direct'}</span>
      </button>

      {isRelayed && relayTipOpen && (
        <div
          role="tooltip"
          style={{
            backgroundColor: 'var(--ds-bg)',
            borderColor: 'var(--ds-border)',
            color: 'var(--ds-ink)',
            borderRadius: 'var(--radius-md)',
          }}
          className={`absolute top-full mt-2 z-30 w-64 border p-3 text-left text-[12px] leading-relaxed shadow-lg ${
            placement === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <p className="m-0 font-medium" style={{ color: 'var(--ds-ink)' }}>
            {relayTooltipText}
          </p>
          {!usingCustomRelay && (
            <button
              type="button"
              onClick={() => {
                setRelayTipOpen(false);
                onOpenSettings();
              }}
              className="mt-2 inline-flex items-center text-[11.5px] font-semibold text-[#2546FF] dark:text-[#6B8AFF] bg-transparent border-0 p-0 cursor-pointer hover:underline"
            >
              Add free 20 GB relay in Settings
            </button>
          )}
        </div>
      )}
    </div>
  );

  // Auto-scroll chat feed when near bottom or new entry arrives
  useEffect(() => {
    const feed = chatFeedRef.current;
    if (!feed) return;
    const distanceFromBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
    if (distanceFromBottom < 140) {
      requestAnimationFrame(() => {
        if (chatFeedRef.current) {
          chatFeedRef.current.scrollTop = chatFeedRef.current.scrollHeight;
        }
      });
    }
  }, [chatEntries]);

  useEffect(() => {
    if (unreadChatCount === 0) return;
    if (mobileTab === 'chat' || window.innerWidth >= 1024) {
      onClearUnreadChat();
    }
  }, [mobileTab, onClearUnreadChat, unreadChatCount]);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024 && unreadChatCount > 0) {
        onClearUnreadChat();
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [onClearUnreadChat, unreadChatCount]);

  const handleChatScroll = () => {
    const feed = chatFeedRef.current;
    if (!feed) return;
    const dist = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
    setShowJumpLatest(dist > 90);
  };

  const scrollToLatest = () => {
    if (chatFeedRef.current) {
      chatFeedRef.current.scrollTo({ top: chatFeedRef.current.scrollHeight, behavior: 'smooth' });
    }
  };

  const handleSend = () => {
    const raw = textareaRef.current ? textareaRef.current.value : composerValue;
    const clean = raw.trim();
    if (!clean) return;
    onSendMessage(clean);
    setComposerValue('');
    if (textareaRef.current) {
      textareaRef.current.value = '';
      textareaRef.current.style.height = 'auto';
      textareaRef.current.focus();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setComposerValue(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Strictly IME-safe Enter shortcut; Shift+Enter creates newline
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleCopyText = async (id: string, text: string, toastMsg = 'Copied to clipboard') => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      onShowToast(toastMsg);
      setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 1400);
    } else {
      onShowToast('Failed to copy to clipboard.');
    }
  };

  return (
    <motion.div
      data-mobile-view={mobileTab}
      initial={tier === 'full' && !reduceMotion ? { opacity: 0, scale: 0.99 } : false}
      animate={{ opacity: 1, scale: 1 }}
      exit={tier === 'full' && !reduceMotion ? { opacity: 0, scale: 0.99 } : undefined}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      className="w-full flex-1 min-h-0 h-full flex flex-col lg:grid lg:grid-cols-12 lg:gap-4 lg:p-4 overflow-hidden bg-[#F1F2F4] dark:bg-[#0B0C10]"
    >
      {/* Hidden File & Folder Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="file-hidden-input sr-only"
        onChange={(e) => {
          if (e.target.files?.length) onFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={(node) => {
          folderInputRef.current = node;
          if (node) {
            node.setAttribute('webkitdirectory', '');
            node.setAttribute('directory', '');
          }
        }}
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) onFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Mobile & Tablet (< 1024px) Sleek Segmented Switcher */}
      <div className="lg:hidden px-4 py-2.5 bg-white dark:bg-[#15171C] border-b border-[#E8E6DF] dark:border-white/10 shrink-0">
        <div
          role="tablist"
          aria-label="Room view switcher"
          className="grid grid-cols-2 bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 rounded-full p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'transfers'}
            data-mobile-tab="transfers"
            onClick={() => setMobileTab('transfers')}
            className={`mobile-tab-btn relative min-h-[44px] rounded-full text-[13.5px] font-semibold border-0 cursor-pointer transition-colors flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
              mobileTab === 'transfers'
                ? 'active text-white dark:text-[#0E0F12]'
                : 'text-[#52555C] dark:text-[#A1A3AA] bg-transparent'
            }`}
          >
            {mobileTab === 'transfers' && (
              <motion.span
                layoutId={tier === 'full' ? 'mobile-tab-pill' : undefined}
                transition={{ type: 'spring', duration: 0.35, bounce: 0 }}
                className="absolute inset-0 rounded-full bg-[#111214] dark:bg-[#F5F4F0]"
                aria-hidden="true"
              />
            )}
            <span className="mobile-tab-label relative z-10 inline-flex items-center gap-1.5">
              <span>Files</span>
              {visibleTransfers.length > 0 && (
                <span className="font-mono-data text-[11.5px] opacity-80">({visibleTransfers.length})</span>
              )}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'chat'}
            data-mobile-tab="chat"
            onClick={() => setMobileTab('chat')}
            className={`mobile-tab-btn relative min-h-[44px] rounded-full text-[13.5px] font-semibold border-0 cursor-pointer transition-[color] duration-150 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
              mobileTab === 'chat'
                ? 'active text-white dark:text-[#0E0F12]'
                : 'text-[#52555C] dark:text-[#A1A3AA] bg-transparent'
            }`}
          >
            {mobileTab === 'chat' && (
              <motion.span
                layoutId={tier === 'full' ? 'mobile-tab-pill' : undefined}
                transition={{ type: 'spring', duration: 0.35, bounce: 0 }}
                className="absolute inset-0 rounded-full bg-[#111214] dark:bg-[#F5F4F0]"
                aria-hidden="true"
              />
            )}
            <span className="mobile-tab-label relative z-10 inline-flex items-center gap-2">
              <span>Chat</span>
              {unreadChatCount > 0 && mobileTab !== 'chat' && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF4F00]" aria-label="Unread messages" />
              )}
            </span>
          </button>
        </div>
      </div>

      {/* LEFT PRIMARY PANE (lg:col-span-7): Framed Twin Card */}
      <section
        aria-label="Files and transfers"
        onDragEnter={(e) => {
          e.preventDefault();
          paneDragCounterRef.current++;
          setPaneDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setPaneDragOver(true);
        }}
        onDragLeave={() => {
          paneDragCounterRef.current = Math.max(0, paneDragCounterRef.current - 1);
          if (paneDragCounterRef.current === 0) setPaneDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          paneDragCounterRef.current = 0;
          setPaneDragOver(false);
          void extractFilesFromDataTransfer(e.dataTransfer).then((dropped) => {
            if (dropped.length > 0) onFilesSelected(dropped);
          });
        }}
        className={`lg:col-span-7 flex-1 min-h-0 flex-col overflow-hidden bg-[#F8F9FA] dark:bg-[#12141A] border-0 lg:border border-neutral-200 dark:border-white/[0.07] rounded-none lg:rounded-2xl shadow-xs dark:shadow-none ${
          mobileTab === 'transfers' ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {/* Unified Fixed-Height Header (h-14, px-5) */}
        <div className="h-14 px-5 border-b border-neutral-200 dark:border-white/[0.07] bg-white/70 dark:bg-[#161922]/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-[14.5px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em]">
              Transfers
            </h2>
            {visibleTransfers.length > 0 && (
              <span className="font-mono-data text-[11px] font-semibold px-2 py-0.5 rounded-full bg-neutral-200/70 dark:bg-white/[0.07] text-neutral-600 dark:text-neutral-300">
                {visibleTransfers.length}
              </span>
            )}
          </div>
          {renderStatusBadge('right')}
        </div>

        <div className={visibleTransfers.length === 0 ? 'empty-transfer-stage flex-1 min-h-0 flex flex-col' : 'flex-1 min-h-0 flex flex-col'}>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 flex flex-col gap-4">
            {/* 1. Compact, Minimal Drop & Action Bar */}
            <div
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              aria-label="Drop files or click to select files"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`group stage-dropzone rounded-xl border border-dashed p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 cursor-pointer transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                paneDragOver
                  ? 'border-[#2563EB] bg-[#2563EB]/[0.05] dark:bg-[#3B82F6]/[0.08] shadow-[0_0_0_3px_rgba(37,99,235,0.12)]'
                  : 'border-neutral-300 dark:border-white/[0.12] bg-white dark:bg-[#181B23] shadow-2xs dark:shadow-none hover:border-[#2563EB]/60 dark:hover:border-[#60A5FA]/60'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {visibleTransfers.length === 0 ? (
                  <Upload
                    size={18}
                    strokeWidth={1.8}
                    className="text-[#52555C] dark:text-[#9CA3AF] group-hover:text-[#2563EB] dark:group-hover:text-[#60A5FA] shrink-0 transition-colors"
                    aria-hidden="true"
                  />
                ) : (
                  <Plus
                    size={18}
                    strokeWidth={1.8}
                    className="text-[#52555C] dark:text-[#9CA3AF] group-hover:text-[#2563EB] dark:group-hover:text-[#60A5FA] shrink-0 transition-colors"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate">
                    {visibleTransfers.length === 0
                      ? 'Drop files or folders here, or click to browse'
                      : 'Drop more files or click to add'}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#52555C] dark:text-[#A1A3AA] mt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Clipboard size={11} aria-hidden="true" />
                      <span>Paste files or links directly</span>
                    </span>
                    {visibleTransfers.length > 0 && (
                      <>
                        <span className="hidden sm:inline" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono-data">
                          {visibleTransfers.length} {visibleTransfers.length === 1 ? 'item' : 'items'} in session
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {downloadableCount >= 2 && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDownloadAllReady();
                  }}
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2546FF] text-white ps-3.5 pe-4 py-2 min-h-[38px] text-[12.5px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  <Download size={13} aria-hidden="true" />
                  <span>Save all</span>
                </motion.button>
              )}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                style={{ WebkitTapHighlightColor: 'transparent' }}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] ps-3.5 pe-4 py-2 min-h-[38px] text-[12.5px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
              >
                <FileIcon size={13} aria-hidden="true" />
                <span>{visibleTransfers.length === 0 ? 'Select files' : 'Add files'}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={(e) => {
                  e.stopPropagation();
                  folderInputRef.current?.click();
                }}
                style={{ WebkitTapHighlightColor: 'transparent' }}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] text-[#111214] dark:text-[#F5F4F0] border border-[#E8E6DF] dark:border-white/15 ps-3.5 pe-4 py-2 min-h-[38px] text-[12.5px] font-semibold cursor-pointer hover:border-[#2546FF]/50 dark:hover:border-[#4B6BFF]/60 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
              >
                <Folder size={13} className="text-[#2546FF] dark:text-[#6B8AFF]" aria-hidden="true" />
                <span>Select folder</span>
              </motion.button>
            </div>
          </div>

          {/* Friendly Relay File Size Limit Notice (FILE_SIZE_LIMIT_RELAY) */}
          <AnimatePresence>
            {relayLimitNotice && (
              <motion.div
                role="status"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                style={{
                  backgroundColor: 'var(--ds-surface)',
                  borderColor: 'var(--ds-border)',
                  borderRadius: 'var(--radius-lg)',
                }}
                className="border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-left min-w-0">
                  <span
                    className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                    style={{ backgroundColor: 'var(--ds-warning)' }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#111214] dark:text-[#F5F4F0]">
                      Relayed connection cap (3 MB)
                    </div>
                    <p className="text-[12.5px] m-0 mt-0.5 leading-relaxed" style={{ color: 'var(--ds-ink-muted)' }}>
                      {relayLimitNotice}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    style={{ borderRadius: 'var(--radius-md)' }}
                    className="bg-[#111111] dark:bg-[#F5F5F5] text-white dark:text-[#0F1115] px-3 py-1.5 text-[12px] font-semibold border-0 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                  >
                    Open Settings
                  </button>
                  <button
                    type="button"
                    onClick={onDismissRelayLimitNotice}
                    aria-label="Dismiss relay limit notice"
                    style={{ color: 'var(--ds-ink-muted)', borderRadius: 'var(--radius-md)' }}
                    className="p-1.5 bg-transparent border-0 cursor-pointer hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 2. Structured Transfer Stage */}
          {visibleTransfers.length === 0 ? (
            <div className="flex-1 min-h-[180px] rounded-xl bg-white/85 dark:bg-[#181B23]/80 border border-neutral-200 dark:border-white/[0.07] p-6 sm:p-8 flex flex-col justify-center items-center text-center">
              <div className="flex flex-col items-center max-w-sm">
                <Upload
                  size={20}
                  strokeWidth={1.7}
                  className="text-neutral-500 dark:text-neutral-400 mb-3"
                  aria-hidden="true"
                />
                <h3 className="text-[15px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 mb-1.5 tracking-[-0.015em]">
                  No files shared yet
                </h3>
                <p className="text-[13px] text-neutral-500 dark:text-neutral-400 m-0 leading-relaxed">
                  Drop anything above to send at original quality.
                </p>
              </div>
            </div>
          ) : (
            /* Animated Transfer List */
            <div className="flex flex-col gap-2.5">
              <AnimatePresence initial={false}>
                {visibleTransfers.map((item) => {
                  const pct =
                    item.bytesTotal > 0 ? Math.min(100, Math.round((item.bytesSent / item.bytesTotal) * 100)) : 0;
                  const showWarning = !item.isMine && item.status === 'completed' && (item.riskLevel === 'warning' || item.riskLevel === 'danger' || item.isBlockedHash);

                  return (
                    <motion.div
                      key={item.id}
                      layout={tier === 'full' && !reduceMotion}
                      initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 8 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      exit={tier === 'full' && !reduceMotion ? { opacity: 0, scale: 0.99 } : { opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
                      style={showWarning ? { borderInlineStartColor: 'var(--ds-danger)' } : undefined}
                      className={`feed-file-row rounded-xl border bg-white dark:bg-[#181B23] p-3.5 sm:p-4 shadow-2xs dark:shadow-none ${
                        showWarning
                          ? 'border-neutral-200 dark:border-white/[0.08] border-s-4'
                          : 'border-neutral-200 dark:border-white/[0.08]'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="text-[#52555C] dark:text-[#A1A3AA] shrink-0">
                            <FileTypeIcon name={item.fileName} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                title={item.fileName}
                                className="text-[14px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate"
                              >
                                {item.fileName}
                              </span>
                              <span className="file-type-badge font-mono-data text-[10px] font-bold tracking-wider uppercase text-[#52555C] dark:text-[#A1A3AA] bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 px-1.5 py-0.5 rounded shrink-0 select-none">
                                {getShortTypeBadge(item.fileName)}
                              </span>
                              <span className="text-[11.5px] font-medium text-[#52555C] dark:text-[#A1A3AA] shrink-0">
                                {item.status === 'completed'
                                  ? item.isMine
                                    ? 'Sent'
                                    : 'Received'
                                  : item.status === 'paused'
                                    ? 'Paused'
                                    : item.status === 'cancelled'
                                      ? 'Cancelled'
                                      : item.status === 'error'
                                        ? 'Failed'
                                        : item.isMine
                                          ? 'Sending'
                                          : 'Receiving'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-data text-[12px] text-[#52555C] dark:text-[#A1A3AA] mt-0.5">
                              <span>{formatBytes(item.fileSize)}</span>
                              {item.status === 'transferring' && (
                                <>
                                  <span aria-hidden="true">/</span>
                                  <span className="text-[#2563EB] dark:text-[#60A5FA] font-semibold tabular-nums">
                                    {formatSpeed(item.speedBps)}
                                  </span>
                                  <span aria-hidden="true">/</span>
                                  <span className="tabular-nums">{pct}%</span>
                                  <span aria-hidden="true">/</span>
                                  <span className="tabular-nums">{formatEta(item.etaSeconds)}</span>
                                </>
                              )}
                              {item.status === 'paused' && (
                                <>
                                  <span aria-hidden="true">/</span>
                                  <span>Paused by {item.pausedBy || 'you'}</span>
                                </>
                              )}
                              {item.status === 'cancelled' && (
                                <>
                                  <span aria-hidden="true">/</span>
                                  <span>Cancelled</span>
                                </>
                              )}
                              {item.status === 'error' && (
                                <>
                                  <span aria-hidden="true">/</span>
                                  <span style={{ color: 'var(--ds-danger)' }}>{item.error || 'Transfer failed'}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Action Controls */}
                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          {(item.status === 'transferring' || item.status === 'paused') && (
                            <>
                              {item.status === 'paused' ? (
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.97 }}
                                  onClick={() => onResumeTransfer(item.id)}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/15 ps-2.5 pe-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer hover:border-[#2546FF]/50 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                                >
                                  <Play size={12} className="translate-x-px" aria-hidden="true" />
                                  <span>Resume</span>
                                </motion.button>
                              ) : (
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.97 }}
                                  onClick={() => onPauseTransfer(item.id)}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/15 ps-2.5 pe-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer hover:border-[#FF4F00]/40 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                                >
                                  <Pause size={12} aria-hidden="true" />
                                  <span>Pause</span>
                                </motion.button>
                              )}
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.97 }}
                                onClick={() => onCancelTransfer(item.id)}
                                aria-label={`Cancel ${item.fileName}`}
                                className="inline-flex items-center gap-1 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/15 ps-2.5 pe-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] cursor-pointer transition-[color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                              >
                                <X size={12} aria-hidden="true" />
                                <span>Cancel</span>
                              </motion.button>
                            </>
                          )}

                          {(item.status === 'cancelled' || item.status === 'error') && (
                            <button
                              type="button"
                              onClick={() => onDismissTransfer(item.id)}
                              aria-label={`Dismiss ${item.fileName}`}
                              className="inline-flex items-center gap-1 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/15 px-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                            >
                              <X size={12} aria-hidden="true" />
                              <span>Dismiss</span>
                            </button>
                          )}

                          {item.status === 'completed' && !showWarning && (() => {
                            const isSizeOnly =
                              item.integrityMode === 'size-only' ||
                              (item.integrityMode === undefined && item.badgeLabel === 'Size Verified');
                            const integrityTitle =
                              item.integrityMode === 'sha256-tree-1m'
                                ? 'Block-tree SHA-256 (1 MB) verified identical'
                                : item.integrityMode === 'sha256'
                                  ? 'SHA-256 verified identical'
                                  : isSizeOnly
                                    ? 'Byte size integrity verified'
                                    : item.riskReason || 'Integrity verified';
                            const integrityLabel = item.isMine
                              ? 'Delivered'
                              : isSizeOnly
                                ? 'Size verified'
                                : 'Integrity verified';
                            return (
                            <div className="feed-file-done flex items-center gap-2.5">
                              <span
                                className="feed-file-verified inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA]"
                                title={integrityTitle}
                              >
                                <span
                                  style={{ backgroundColor: 'var(--ds-success)' }}
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{integrityLabel}</span>
                              </span>

                              {item.isDirectDiskSave ? (
                                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0]">
                                  <Check size={13} style={{ color: 'var(--ds-success)' }} aria-hidden="true" />
                                  <span>Saved to disk</span>
                                </span>
                              ) : item.hasDownload ? (
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.97 }}
                                  style={{ WebkitTapHighlightColor: 'transparent' }}
                                  onClick={() => onDownloadTransfer(item.id)}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] ps-3.5 pe-4 py-1.5 min-h-[38px] text-[12.5px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                                >
                                  {item.isZeroTrace ? (
                                    <>
                                      <Eye size={13} aria-hidden="true" />
                                      <span>View</span>
                                    </>
                                  ) : (
                                    <>
                                      <Download size={13} aria-hidden="true" />
                                      <span>Save</span>
                                    </>
                                  )}
                                </motion.button>
                              ) : null}
                            </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Clean Cobalt Progress Bar */}
                      {(item.status === 'transferring' || item.status === 'paused') && (
                        <div className="mt-3 h-1.5 w-full rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] overflow-hidden">
                          <div
                            className="feed-file-fill h-full rounded-full bg-[#2563EB] dark:bg-[#3B82F6] transition-[width] duration-150 ease-out"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}

                      {/* Calm Editorial Safety Warning Inside Row */}
                      {showWarning && (
                        <div className="mt-3 pt-3 border-t border-[#E8E6DF] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5 text-left">
                            {item.isBlockedHash ? (
                              <ShieldAlert size={16} style={{ color: 'var(--ds-danger)' }} className="mt-0.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <AlertTriangle size={16} style={{ color: 'var(--ds-danger)' }} className="mt-0.5 shrink-0" aria-hidden="true" />
                            )}
                            <div>
                              <div className="text-[13px] font-bold text-[#111214] dark:text-[#F5F4F0]">
                                {item.isBlockedHash ? 'Known unsafe signature blocked' : 'Caution before opening'}
                              </div>
                              <div className="text-[12.5px] text-[#52555C] dark:text-[#A1A3AA]">
                                {item.riskReason || 'This file is an executable or disguised script. Only save it if you trust the sender.'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {!item.isBlockedHash && item.hasDownload && (
                              item.riskLevel === 'danger' && dangerConfirmId !== item.id ? (
                                <button
                                  type="button"
                                  onClick={() => setDangerConfirmId(item.id)}
                                  className="rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#EF4444]/60 px-3.5 py-1.5 min-h-[36px] text-[12px] font-semibold text-[#B91C1C] dark:text-[#FCA5A5] cursor-pointer hover:bg-[#FEE2E2]/40 dark:hover:bg-[#EF4444]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                                >
                                  Save anyway…
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDangerConfirmId(null);
                                    onDownloadTransfer(item.id);
                                  }}
                                  className={`rounded-full border px-3.5 py-1.5 min-h-[36px] text-[12px] font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                                    item.riskLevel === 'danger'
                                      ? 'bg-[#DC2626] border-[#DC2626] text-white hover:bg-[#B91C1C]'
                                      : 'bg-[#FAF9F5] dark:bg-[#0E0F12] border-[#E8E6DF] dark:border-white/15 text-[#111214] dark:text-[#F5F4F0] hover:border-[#EF4444]/50'
                                  }`}
                                >
                                  {item.riskLevel === 'danger' ? 'Confirm unsafe save' : 'Save anyway'}
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (dangerConfirmId === item.id) setDangerConfirmId(null);
                                onDismissTransfer(item.id);
                              }}
                              className="rounded-full bg-transparent border border-transparent hover:bg-[#FAF9F5] dark:hover:bg-white/5 px-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
          </div>

          {/* Harmonized Bottom Footer Matching Right Composer Height */}
          <div className="min-h-[82px] px-5 py-3 border-t border-neutral-200 dark:border-white/[0.07] bg-white/70 dark:bg-[#161922]/70 flex items-center justify-center shrink-0 font-mono-data text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400">
            {isRelayed
              ? 'End-to-end encrypted · 0 bytes stored on server'
              : 'Direct browser to browser · 0 bytes stored on server'}
          </div>
        </div>
      </section>

      {/* RIGHT SECONDARY PANE (lg:col-span-5): Identical Twin Card */}
      <aside
        aria-label="Live chat"
        className={`lg:col-span-5 flex-1 min-h-0 flex-col overflow-hidden bg-[#F8F9FA] dark:bg-[#12141A] border-0 lg:border border-neutral-200 dark:border-white/[0.07] rounded-none lg:rounded-2xl shadow-xs dark:shadow-none relative ${
          mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {/* Unified Fixed-Height Chat Header (h-14, px-5) */}
        <div className="h-14 px-5 border-b border-neutral-200 dark:border-white/[0.07] bg-white/70 dark:bg-[#161922]/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-[14.5px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em] shrink-0">
              Live chat
            </h2>
            {peerUsername && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-200/65 dark:bg-white/[0.06] border border-neutral-200 dark:border-white/[0.07] px-2.5 py-0.5 text-[11.5px] font-semibold text-neutral-700 dark:text-neutral-200 max-w-[140px]">
                <span
                  style={{ backgroundColor: 'var(--ds-success)' }}
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">{peerUsername}</span>
              </span>
            )}
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={handleClipboardSyncClick}
            style={{ WebkitTapHighlightColor: 'transparent' }}
            className="btn-clipboard-sync inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#1B1E26] border border-neutral-200 dark:border-white/[0.09] ps-2.5 pe-3 py-1 min-h-[32px] text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer hover:border-[#2563EB]/45 dark:hover:border-[#60A5FA]/55 transition-[border-color] duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
          >
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={syncedClipboard ? 'clip-btn-synced' : 'clip-btn-idle'}
                initial={iconHidden}
                animate={iconShown}
                exit={iconHidden}
                transition={iconTransition}
                className="inline-flex items-center"
              >
                {syncedClipboard ? (
                  <Check size={12} style={{ color: 'var(--ds-success)' }} aria-hidden="true" />
                ) : (
                  <Clipboard size={12} aria-hidden="true" />
                )}
              </motion.span>
            </AnimatePresence>
            <span>{syncedClipboard ? 'Synced' : 'Sync clipboard'}</span>
          </motion.button>
        </div>

        {/* Message Feed */}
        <div
          ref={chatFeedRef}
          onScroll={handleChatScroll}
          className="chat-feed flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 flex flex-col"
        >
          <AnimatePresence initial={false}>
            {chatEntries.map((entry, idx) => {
              const prev = idx > 0 ? chatEntries[idx - 1] : null;
              const isConsecutiveSameSender =
                prev &&
                prev.kind !== 'system' &&
                entry.kind !== 'system' &&
                prev.isMine === entry.isMine;
              const topSpacingClass = idx === 0 ? '' : isConsecutiveSameSender ? 'mt-1.5' : 'mt-3.5';

              if (entry.kind === 'system') {
                const isDisconnect =
                  entry.text.toLowerCase().includes('disconnect') ||
                  entry.text.toLowerCase().includes('left');
                return (
                  <div
                    key={entry.id}
                    className={`system-notice w-full flex items-center gap-3 my-2 ${topSpacingClass}`}
                  >
                    <span className="flex-1 h-px bg-neutral-200 dark:bg-white/[0.06]" aria-hidden="true" />
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#161820] border border-neutral-200 dark:border-white/[0.06] px-3 py-1 text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: isDisconnect ? 'var(--ds-danger)' : 'var(--ds-success)',
                        }}
                        aria-hidden="true"
                      />
                      <span>{entry.text}</span>
                      <span className="opacity-45" aria-hidden="true">·</span>
                      <span className="font-mono-data text-[10.5px] opacity-80">{formatClock(entry.timestamp)}</span>
                    </span>
                    <span className="flex-1 h-px bg-neutral-200 dark:bg-white/[0.06]" aria-hidden="true" />
                  </div>
                );
              }

              if (entry.kind === 'clipboard') {
                const { item, isMine } = entry;
                return (
                  <motion.div
                    key={entry.id}
                    initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 8 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.19, ease: [0.2, 0, 0, 1] }}
                    className={`chat-msg flex flex-col ${isMine ? 'mine items-end' : 'peer items-start'} ${topSpacingClass}`}
                  >
                    <div className="clipboard-sync-card w-[92%] max-w-[380px] rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#1B1E26] p-3.5 shadow-2xs dark:shadow-none">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="clipboard-type-badge inline-flex items-center gap-1 font-mono-data text-[10.5px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                          <Clipboard size={11} aria-hidden="true" />
                          <span>Clipboard · {(item.type || 'text').toUpperCase()}</span>
                        </span>
                        <span className="font-mono-data text-[10.5px] text-neutral-500 dark:text-neutral-400">
                          {formatClock(item.timestamp)}
                        </span>
                      </div>
                      <pre className="m-0 mb-2.5 text-[12px] font-mono-data text-neutral-900 dark:text-neutral-100 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                        {item.content}
                      </pre>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => void handleCopyText(entry.id, item.content, 'Copied to clipboard!')}
                        className="btn-copy-clipboard inline-flex items-center gap-1.5 rounded-full bg-neutral-50 dark:bg-[#12141A] border border-neutral-200 dark:border-white/[0.1] ps-2.5 pe-3 py-1 min-h-[32px] text-[12px] font-semibold text-neutral-900 dark:text-neutral-100 cursor-pointer hover:border-[#2563EB]/45 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                      >
                        <AnimatePresence initial={false} mode="popLayout">
                          <motion.span
                            key={copiedId === entry.id ? 'clip-copied' : 'clip-copy'}
                            initial={iconHidden}
                            animate={iconShown}
                            exit={iconHidden}
                            transition={iconTransition}
                            className="inline-flex items-center"
                          >
                            {copiedId === entry.id ? (
                              <Check size={12} style={{ color: 'var(--ds-success)' }} aria-hidden="true" />
                            ) : (
                              <Copy size={12} aria-hidden="true" />
                            )}
                          </motion.span>
                        </AnimatePresence>
                        <span>{copiedId === entry.id ? 'Copied' : 'Copy'}</span>
                      </motion.button>
                    </div>
                  </motion.div>
                );
              }

              const urls = extractUrls(entry.text);
              const isMine = entry.isMine;
              const isActionRevealed = activeNoteId === entry.id || copiedId === entry.id;

              return (
                <motion.div
                  key={entry.id}
                  initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 8 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.19, ease: [0.2, 0, 0, 1] }}
                  className={`chat-msg flex flex-col w-full ${isMine ? 'mine items-end' : 'peer items-start'} ${topSpacingClass}`}
                >
                  {!isMine && !isConsecutiveSameSender && (
                    <div className="flex items-center gap-1.5 ms-1 mb-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-[#2563EB] dark:bg-[#60A5FA]"
                        aria-hidden="true"
                      />
                      <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                        {peerUsername || 'Peer'}
                      </span>
                    </div>
                  )}

                  <div
                    onClick={() => setActiveNoteId((curr) => (curr === entry.id ? null : entry.id))}
                    className={`group/bubble chat-bubble max-w-[80%] rounded-2xl px-4 py-2.5 ${
                      isMine
                        ? 'bg-[#2563EB] text-white rounded-br-sm border border-[#1D4ED8]/80 shadow-2xs'
                        : 'bg-white dark:bg-[#1B1E26] text-neutral-900 dark:text-neutral-100 rounded-bl-sm border border-neutral-200 dark:border-white/[0.08] shadow-2xs dark:shadow-none'
                    }`}
                  >
                    <div
                      style={{ wordBreak: 'normal', overflowWrap: 'break-word' }}
                      className="chat-bubble-body text-[14px] leading-[1.45] whitespace-pre-wrap"
                    >
                      {renderInlineLinks(entry.text, isMine)}
                    </div>

                    {/* Smart High-Contrast Link Snippet Cards */}
                    {urls.length > 0 && (
                      <div className="mt-2 flex flex-col gap-1.5">
                        {urls.map((url, uIdx) => {
                          const chipId = `${entry.id}-u-${uIdx}`;
                          return (
                            <div
                              key={chipId}
                              onClick={(e) => e.stopPropagation()}
                              className={`flex items-center justify-between gap-2 rounded-xl p-1.5 ps-2 border text-[12px] ${
                                isMine
                                  ? 'bg-[#FFFFFF] border-[#1E40AF]/25 text-[#111214] shadow-2xs'
                                  : 'bg-neutral-50 dark:bg-[#12141A] border-neutral-200 dark:border-white/[0.1] text-neutral-900 dark:text-neutral-100'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span
                                  className={`font-mono-data text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded shrink-0 ${
                                    isMine
                                      ? 'bg-neutral-100 text-neutral-600'
                                      : 'bg-white dark:bg-[#1B1E26] border border-neutral-200 dark:border-white/[0.08] text-neutral-500 dark:text-neutral-400'
                                  }`}
                                >
                                  Link
                                </span>
                                <span className="font-mono-data truncate text-[11.5px] font-semibold min-w-0 flex-1">
                                  {url.replace(/^https?:\/\//, '')}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.97 }}
                                  onClick={() => void handleCopyText(chipId, url, 'Link copied')}
                                  aria-label="Copy link"
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border cursor-pointer transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                                    isMine
                                      ? 'bg-neutral-50 hover:bg-neutral-100 border-neutral-200 text-[#111214]'
                                      : 'bg-white dark:bg-[#1B1E26] hover:bg-neutral-100 dark:hover:bg-white/10 border-neutral-200 dark:border-white/12 text-neutral-900 dark:text-neutral-100'
                                  }`}
                                >
                                  {copiedId === chipId ? (
                                    <Check size={11} style={{ color: 'var(--ds-success)' }} aria-hidden="true" />
                                  ) : (
                                    <Copy size={11} aria-hidden="true" />
                                  )}
                                  <span>{copiedId === chipId ? 'Copied' : 'Copy link'}</span>
                                </motion.button>
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label="Open link in new tab"
                                  className="inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                                >
                                  <span>Open</span>
                                  <ExternalLink size={10} aria-hidden="true" />
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Crisp Timestamp + Hover/Tap/Focus Revealed Copy Action + Read Indicator */}
                    <div className="mt-1.5 flex items-center justify-end gap-1.5 leading-none">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCopyText(entry.id, entry.text, 'Note copied to clipboard!');
                        }}
                        title="Copy note"
                        aria-label="Copy note text"
                        className={`btn-copy-note p-0.5 rounded bg-transparent border-0 cursor-pointer transition-opacity duration-150 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                          isActionRevealed
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/bubble:opacity-100 group-focus-within/bubble:opacity-100'
                        } ${
                          isMine
                            ? 'text-white/75 hover:text-white'
                            : 'text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                        }`}
                      >
                        {copiedId === entry.id ? <Check size={11} /> : <Copy size={11} />}
                      </button>

                      <span
                        className={`font-mono-data text-[10px] ${
                          isMine ? 'text-white/70' : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {formatClock(entry.timestamp)}
                      </span>

                      {isMine && (
                        <CheckCheck
                          size={12}
                          className="text-white/75"
                          aria-label="Delivered"
                        />
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {/* Centered Welcoming Scratchpad Empty State (shown until first real message/clipboard) */}
          {!hasConversationalEntries && (
            <div className="my-auto flex flex-col items-center text-center px-4 py-6">
              <div className="w-full max-w-[340px] rounded-2xl border border-neutral-200 dark:border-white/[0.07] bg-white/90 dark:bg-[#161922]/90 p-5 shadow-2xs dark:shadow-none">
                <div className="relative w-11 h-11 rounded-full bg-neutral-100 dark:bg-[#1B1E26] border border-neutral-200 dark:border-white/[0.08] flex items-center justify-center text-[15px] font-bold text-neutral-800 dark:text-neutral-100 mx-auto mb-3">
                  <span>{peerInitial}</span>
                  <span
                    style={{ backgroundColor: 'var(--ds-success)' }}
                    className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-white dark:ring-[#161922]"
                    aria-hidden="true"
                  />
                </div>

                <h3 className="text-[14.5px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 mb-1.5 tracking-[-0.01em]">
                  Connected with {peerUsername || 'peer'}
                </h3>
                <p className="text-[12.5px] text-neutral-500 dark:text-neutral-400 m-0 leading-relaxed">
                  Messages, links, and clipboard items stay strictly in browser memory and clear when you close this tab.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Interactive Quick Action Chips above Composer when chat is fresh */}
        {!hasConversationalEntries && (
          <div className="px-4 pb-2.5 flex flex-wrap items-center justify-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClipboardSyncClick}
              className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#1B1E26] border border-neutral-200 dark:border-white/[0.08] hover:border-[#2563EB]/45 dark:hover:border-[#60A5FA]/45 px-3 py-1.5 text-[12px] font-medium text-neutral-700 dark:text-neutral-200 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <Clipboard size={12} aria-hidden="true" />
              <span>Paste clipboard</span>
            </button>
            <button
              type="button"
              onClick={() => onSendMessage(`Hi ${peerUsername || 'there'}, ready to share.`)}
              className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#1B1E26] border border-neutral-200 dark:border-white/[0.08] hover:border-[#2563EB]/45 dark:hover:border-[#60A5FA]/45 px-3 py-1.5 text-[12px] font-medium text-neutral-700 dark:text-neutral-200 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <Smile size={12} aria-hidden="true" />
              <span>Say hi</span>
            </button>
          </div>
        )}

        {/* Floating Jump to Latest Pill */}
        <AnimatePresence>
          {showJumpLatest && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              onClick={scrollToLatest}
              className="absolute bottom-24 right-5 inline-flex items-center gap-1.5 rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] px-3.5 py-1.5 text-[12px] font-semibold shadow-lg border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <ArrowDown size={13} aria-hidden="true" />
              <span>Jump to latest</span>
            </motion.button>
          )}
        </AnimatePresence>

        {/* Integrated Docked Composer matching Left Footer Baseline */}
        <div className="min-h-[82px] px-4 py-2.5 border-t border-neutral-200 dark:border-white/[0.07] bg-white/70 dark:bg-[#161922]/70 shrink-0 flex flex-col justify-center">
          <div className="w-full flex items-end gap-2 rounded-xl bg-white dark:bg-[#161922] border border-neutral-200 dark:border-white/[0.08] p-1.5 shadow-2xs focus-within:border-[#2563EB] dark:focus-within:border-[#3B82F6] focus-within:ring-2 focus-within:ring-[#2563EB]/15 transition-[border-color,box-shadow] duration-150">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => fileInputRef.current?.click()}
              title="Attach files"
              aria-label="Attach files"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="w-9 h-9 rounded-lg bg-transparent hover:bg-neutral-100 dark:hover:bg-white/[0.06] text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 border-0 inline-flex items-center justify-center cursor-pointer shrink-0 transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <Paperclip size={16} aria-hidden="true" />
            </motion.button>

            <textarea
              ref={textareaRef}
              rows={1}
              maxLength={50000}
              value={composerValue}
              onChange={handleTextareaChange}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Type a message, drop links, or paste text..."
              aria-label="Message input"
              className="chat-input flex-1 min-w-0 max-h-32 resize-none bg-transparent border-0 py-1.5 text-[14px] leading-snug text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none"
            />

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={handleSend}
              title="Send message"
              aria-label="Send message"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="chat-send-btn inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white px-3.5 h-9 text-[13px] font-semibold border-0 cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <Send size={13.5} className="translate-x-px" aria-hidden="true" />
              <span>Send</span>
            </motion.button>
          </div>
          <div className="hidden sm:flex items-center justify-end mt-1 px-0.5 text-[10.5px] text-neutral-400 dark:text-neutral-500 select-none">
            <span>Enter to send · Shift+Enter for new line</span>
          </div>
        </div>
      </aside>
    </motion.div>
  );
};
