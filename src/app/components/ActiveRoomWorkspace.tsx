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
  Upload,
  X,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { copyTextToClipboard } from '../../lib/clipboardSync';
import type { ActiveConnectionType } from '../../lib/webrtc/PeerConnection';
import type { ChatFeedEntry, TransferItemState } from '../types';

interface ActiveRoomWorkspaceProps {
  tier: PerformanceTier;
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
  onSendClipboard: () => void;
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
        className={`chat-link underline underline-offset-2 font-semibold hover:opacity-80 ${
          isMine ? 'text-[#1D37CC]' : 'text-[#2546FF] dark:text-[#6B8AFF]'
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

  const iconHidden = reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: 'blur(4px)' };
  const iconShown = reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, filter: 'blur(0px)' };
  const iconTransition = { type: 'spring' as const, duration: 0.18, bounce: 0 };

  const handleClipboardSyncClick = () => {
    onSendClipboard();
    setSyncedClipboard(true);
    setTimeout(() => setSyncedClipboard(false), 1500);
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
    () => visibleTransfers.filter((t) => t.status === 'completed' && t.hasDownload && !t.isBlockedHash && t.riskLevel !== 'warning').length,
    [visibleTransfers],
  );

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
    if (mobileTab === 'chat' && unreadChatCount > 0) {
      onClearUnreadChat();
    }
  }, [mobileTab, onClearUnreadChat, unreadChatCount]);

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
      className="w-full h-[calc(100dvh-3.5rem)] flex flex-col lg:grid lg:grid-cols-12 overflow-hidden bg-[#FAF9F5] dark:bg-[#0E0F12]"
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

      {/* LEFT PRIMARY PANE (lg:col-span-7): File Drop & Animated Transfer Queue */}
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
          paneDragCounterRef.current = 0;
          setPaneDragOver(false);
          if (e.dataTransfer?.files?.length) onFilesSelected(e.dataTransfer.files);
        }}
        className={`lg:col-span-7 flex-1 min-h-0 flex-col overflow-y-auto overscroll-contain p-4 sm:p-6 lg:p-8 ${
          mobileTab === 'transfers' ? 'flex' : 'hidden lg:flex'
        }`}
      >
        <div className="flex-1 flex flex-col gap-5 min-h-0">
          {/* Calm Route Header inside Files Pane */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14.5px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em]">
              Direct transfers
            </h2>
            {renderStatusBadge('right')}
          </div>

          {/* 1. Compact, Tactile Drop & Action Bar */}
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
            className={`group stage-dropzone rounded-[20px] border border-dashed p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 cursor-pointer transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
              paneDragOver
                ? 'border-[#FF3B6B] bg-[#FF3B6B]/[0.06] dark:bg-[#FF4F7B]/[0.09] shadow-[0_0_0_4px_rgba(255,59,107,0.14)]'
                : 'border-[#D8D3C8] dark:border-white/15 bg-white dark:bg-[#15171C] shadow-[0_0_0_1px_rgba(17,18,20,0.04),0_2px_6px_-2px_rgba(17,18,20,0.05)] dark:shadow-none hover:border-[#FF3B6B]/60 dark:hover:border-[#FF4F7B]/60'
            }`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 group-hover:border-[#FF3B6B]/40 group-hover:bg-[#FF3B6B]/[0.08] flex items-center justify-center text-[#FF3B6B] dark:text-[#FF4F7B] shrink-0 transition-[border-color,background-color] duration-150">
                {visibleTransfers.length === 0 ? (
                  <Upload size={18} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Plus size={18} strokeWidth={2} aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate">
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
            <div className="empty-transfer-stage flex-1 min-h-[220px] rounded-[24px] bg-white/75 dark:bg-[#15171C]/75 border border-transparent shadow-[0_0_0_1px_rgba(17,18,20,0.05),0_2px_6px_-2px_rgba(17,18,20,0.04)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.07)] p-6 sm:p-8 flex flex-col justify-between items-center text-center">
              <div className="my-auto flex flex-col items-center max-w-sm">
                <div className="flex items-center gap-2 mb-4" aria-hidden="true">
                  <span className="w-10 h-10 rounded-xl bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 flex items-center justify-center text-[#52555C] dark:text-[#A1A3AA]">
                    <ImageIcon size={17} strokeWidth={1.8} />
                  </span>
                  <span className="w-11 h-11 rounded-xl bg-white dark:bg-[#1C1F26] border border-[#E8E6DF] dark:border-white/15 flex items-center justify-center text-[#2546FF] dark:text-[#6B8AFF] shadow-xs -translate-y-1">
                    <FileArchive size={19} strokeWidth={1.9} />
                  </span>
                  <span className="w-10 h-10 rounded-xl bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 flex items-center justify-center text-[#52555C] dark:text-[#A1A3AA]">
                    <Film size={17} strokeWidth={1.8} />
                  </span>
                </div>
                <h3 className="text-[15.5px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 mb-1.5 tracking-[-0.015em]">
                  No files shared yet
                </h3>
                <p className="text-[13.5px] text-[#52555C] dark:text-[#A1A3AA] m-0 leading-relaxed">
                  Drop anything above to send at original quality.
                </p>
              </div>

              <div className="pt-4 mt-4 w-full border-t border-[#E8E6DF]/80 dark:border-white/10 flex items-center justify-center font-mono-data text-[11.5px] font-medium text-[#52555C] dark:text-[#A1A3AA]">
                Direct browser to browser · 0 bytes stored on cloud
              </div>
            </div>
          ) : (
            /* Animated Transfer List (Concentric 20px row + 8px icon) */
            <div className="flex flex-col gap-3">
              <AnimatePresence initial={false}>
                {visibleTransfers.map((item) => {
                  const pct =
                    item.bytesTotal > 0 ? Math.min(100, Math.round((item.bytesSent / item.bytesTotal) * 100)) : 0;
                  const showWarning = !item.isMine && item.status === 'completed' && (item.riskLevel === 'warning' || item.isBlockedHash);

                  return (
                    <motion.div
                      key={item.id}
                      layout={tier === 'full' && !reduceMotion}
                      initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 8 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      exit={tier === 'full' && !reduceMotion ? { opacity: 0, scale: 0.99 } : { opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
                      className={`feed-file-row rounded-[20px] border bg-white dark:bg-[#15171C] p-3.5 sm:p-4 shadow-[0_0_0_1px_rgba(17,18,20,0.04),0_6px_20px_-14px_rgba(17,18,20,0.1)] dark:shadow-none ${
                        showWarning
                          ? 'border-[#E8E6DF] dark:border-white/10 border-s-4 border-s-[#EF4444]'
                          : 'border-[#E8E6DF] dark:border-white/10'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/10 flex items-center justify-center text-[#111214] dark:text-[#F5F4F0] shrink-0">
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
                                  <span className="text-[#C81E4C] dark:text-[#FF5C8A] font-semibold tabular-nums">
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
                                  <span className="text-[#B91C1C] dark:text-[#FCA5A5]">{item.error || 'Transfer failed'}</span>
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

                          {item.status === 'completed' && !showWarning && (
                            <div className="feed-file-done flex items-center gap-2.5">
                              <span
                                className="feed-file-verified inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA]"
                                title="SHA-256 verified identical"
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" aria-hidden="true" />
                                <span>Verified safe</span>
                              </span>

                              {item.isDirectDiskSave ? (
                                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0]">
                                  <Check size={13} className="text-[#10B981]" aria-hidden="true" />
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
                          )}
                        </div>
                      </div>

                      {/* Pop Pink Smooth Progress Bar */}
                      {(item.status === 'transferring' || item.status === 'paused') && (
                        <div className="mt-3 h-1.5 w-full rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] overflow-hidden">
                          <div
                            className="feed-file-fill h-full rounded-full bg-[#FF3B6B] dark:bg-[#FF4F7B] transition-[width] duration-150 ease-out"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}

                      {/* Calm Editorial Safety Warning Inside Row */}
                      {showWarning && (
                        <div className="mt-3 pt-3 border-t border-[#E8E6DF] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5 text-left">
                            {item.isBlockedHash ? (
                              <ShieldAlert size={16} className="text-[#EF4444] mt-0.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <AlertTriangle size={16} className="text-[#EF4444] mt-0.5 shrink-0" aria-hidden="true" />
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
                              <button
                                type="button"
                                onClick={() => onDownloadTransfer(item.id)}
                                className="rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/15 px-3.5 py-1.5 min-h-[36px] text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer hover:border-[#EF4444]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                              >
                                Save anyway
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDismissTransfer(item.id)}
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
      </section>

      {/* RIGHT SECONDARY PANE (lg:col-span-5): Live Browser Chat */}
      <aside
        aria-label="Live chat"
        className={`lg:col-span-5 flex-1 min-h-0 flex-col bg-white dark:bg-[#15171C] lg:border-l border-[#E8E6DF] dark:border-white/10 relative ${
          mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {/* Chat Header */}
        <div className="px-5 py-3.5 border-b border-[#E8E6DF] dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-[14.5px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em]">
              Live chat
            </h2>
            {renderStatusBadge('left')}
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={handleClipboardSyncClick}
            style={{ WebkitTapHighlightColor: 'transparent' }}
            className="btn-clipboard-sync inline-flex items-center gap-1.5 rounded-full bg-[#FAF9F5] dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/12 ps-2.5 pe-3 py-1.5 min-h-[34px] text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer hover:border-[#2546FF]/45 dark:hover:border-[#4B6BFF]/55 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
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
                  <Check size={12} className="text-[#10B981]" aria-hidden="true" />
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
          className="chat-feed flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-5 flex flex-col"
        >
          {chatEntries.length === 0 && (
            <div className="my-auto text-center px-6 py-8">
              <p className="text-[13.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] m-0 mb-1">
                Ready for quick notes and links
              </p>
              <p className="text-[12.5px] text-[#52555C] dark:text-[#A1A3AA] m-0">
                Everything sent here streams straight between browsers and disappears when you close the tab.
              </p>
            </div>
          )}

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
                return (
                  <div
                    key={entry.id}
                    className={`system-notice self-center text-[11.5px] font-medium text-[#52555C] dark:text-[#A1A3AA] py-1 ${topSpacingClass}`}
                  >
                    {entry.text}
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
                    <div className="clipboard-sync-card w-[92%] max-w-[380px] rounded-2xl border border-[#E8E6DF] dark:border-white/12 bg-[#FAF9F5] dark:bg-[#1C1F26] p-3.5">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="clipboard-type-badge font-mono-data text-[10.5px] font-bold uppercase tracking-wider text-[#2546FF] dark:text-[#6B8AFF]">
                          {item.type.toUpperCase()}
                        </span>
                        <span className="font-mono-data text-[10.5px] text-[#52555C] dark:text-[#A1A3AA]">
                          {formatClock(item.timestamp)}
                        </span>
                      </div>
                      <pre className="m-0 mb-2.5 text-[12px] font-mono-data text-[#111214] dark:text-[#F5F4F0] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                        {item.content}
                      </pre>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => void handleCopyText(entry.id, item.content, 'Copied to clipboard!')}
                        className="btn-copy-clipboard inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#0E0F12] border border-[#E8E6DF] dark:border-white/15 ps-2.5 pe-3 py-1 min-h-[32px] text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer hover:border-[#2546FF]/45 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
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
                              <Check size={12} className="text-[#10B981]" aria-hidden="true" />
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
                  <div
                    onClick={() => setActiveNoteId((curr) => (curr === entry.id ? null : entry.id))}
                    className={`group/bubble chat-bubble max-w-[86%] rounded-2xl px-3.5 py-2.5 ${
                      isMine
                        ? 'bg-[#FFE66D] text-[#111214] rounded-br-sm border border-[#F0D54A]/70'
                        : 'bg-white dark:bg-[#1C1F26] text-[#111214] dark:text-[#F5F4F0] rounded-bl-sm border border-[#E8E6DF] dark:border-white/10 shadow-[0_2px_10px_-6px_rgba(17,18,20,0.08)] dark:shadow-none'
                    }`}
                  >
                    <div
                      style={{ wordBreak: 'normal', overflowWrap: 'break-word' }}
                      className="chat-bubble-body text-[14px] leading-[1.45] whitespace-pre-wrap"
                    >
                      {renderInlineLinks(entry.text, isMine)}
                    </div>

                    {/* Smart High-Contrast Electric Cobalt Link Chips */}
                    {urls.length > 0 && (
                      <div className="mt-2 flex flex-col gap-1.5">
                        {urls.map((url, uIdx) => {
                          const chipId = `${entry.id}-u-${uIdx}`;
                          return (
                            <div
                              key={chipId}
                              onClick={(e) => e.stopPropagation()}
                              className={`flex items-center justify-between gap-2 rounded-xl p-1.5 ps-2.5 border text-[12px] ${
                                isMine
                                  ? 'bg-[#FFFFFF] border-[#111214]/15 text-[#111214] shadow-2xs'
                                  : 'bg-[#FAF9F5] dark:bg-[#12141A] border-[#E8E6DF] dark:border-white/15 text-[#111214] dark:text-[#F5F4F0]'
                              }`}
                            >
                              <span className="font-mono-data truncate text-[11.5px] font-semibold max-w-[170px]">
                                {url.replace(/^https?:\/\//, '')}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.97 }}
                                  onClick={() => void handleCopyText(chipId, url, 'Link copied')}
                                  aria-label="Copy link"
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border cursor-pointer transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                                    isMine
                                      ? 'bg-[#FAF9F5] hover:bg-[#F3EFE6] border-[#E8E6DF] text-[#111214]'
                                      : 'bg-white dark:bg-[#1C1F26] hover:bg-[#F3EFE6] dark:hover:bg-white/10 border-[#E8E6DF] dark:border-white/15 text-[#111214] dark:text-[#F5F4F0]'
                                  }`}
                                >
                                  {copiedId === chipId ? (
                                    <Check size={11} className="text-[#10B981]" aria-hidden="true" />
                                  ) : (
                                    <Copy size={11} aria-hidden="true" />
                                  )}
                                  <span>{copiedId === chipId ? 'Copied' : 'Copy'}</span>
                                </motion.button>
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label="Open link in new tab"
                                  className="inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[#2546FF] text-white no-underline hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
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

                    {/* Quiet Timestamp + Hover/Tap/Focus Revealed Copy Action + Read Indicator */}
                    <div className="mt-1.5 flex items-center justify-end gap-2 leading-none">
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
                            ? 'text-[#111214]/75 hover:text-[#111214]'
                            : 'text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-white'
                        }`}
                      >
                        {copiedId === entry.id ? <Check size={11} /> : <Copy size={11} />}
                      </button>

                      <span
                        className={`font-mono-data text-[10.5px] ${
                          isMine ? 'text-[#111214]/75' : 'text-[#52555C] dark:text-[#A1A3AA]'
                        }`}
                      >
                        {formatClock(entry.timestamp)}
                      </span>

                      {isMine && (
                        <CheckCheck
                          size={12}
                          className="text-[#111214]/75"
                          aria-label="Delivered"
                        />
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>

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

        {/* Floating Dock-Style Chat Composer (Concentric 18px box = 10px controls + 8px padding) */}
        <div className="p-3 sm:p-4 border-t border-[#E8E6DF] dark:border-white/10 bg-[#FAF9F5]/80 dark:bg-[#0E0F12]/60 shrink-0">
          <div className="flex items-end gap-2 rounded-[18px] bg-white dark:bg-[#15171C] border border-[#E8E6DF] dark:border-white/12 p-2 shadow-xs focus-within:border-[#2546FF] dark:focus-within:border-[#4B6BFF] transition-[border-color] duration-150">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => fileInputRef.current?.click()}
              title="Attach files"
              aria-label="Attach files"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="w-10 h-10 rounded-[10px] bg-transparent hover:bg-[#FAF9F5] dark:hover:bg-white/5 text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] border-0 inline-flex items-center justify-center cursor-pointer shrink-0 transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <Paperclip size={17} aria-hidden="true" />
            </motion.button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={composerValue}
              onChange={handleTextareaChange}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Type a message or paste a link..."
              aria-label="Message input"
              className="chat-input flex-1 min-w-0 max-h-32 resize-none bg-transparent border-0 py-2 text-[14px] leading-snug text-[#111214] dark:text-[#F5F4F0] placeholder-[#686C75] dark:placeholder-[#8C919B] focus:outline-none"
            />

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={handleSend}
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="chat-send-btn inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] ps-3.5 pe-4 min-h-[40px] text-[13px] font-semibold border-0 cursor-pointer shrink-0 hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              <Send size={14} className="translate-x-px" aria-hidden="true" />
              <span>Send</span>
            </motion.button>
          </div>
        </div>
      </aside>
    </motion.div>
  );
};
