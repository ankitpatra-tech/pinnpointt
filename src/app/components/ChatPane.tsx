import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDown,
  Check,
  CheckCheck,
  Clipboard,
  Copy,
  ExternalLink,
  Paperclip,
  Send,
  Smile,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { copyTextToClipboard } from '../../lib/clipboardSync';
import type { ChatFeedEntry } from '../types';

export interface ChatPaneProps {
  tier: PerformanceTier;
  visible: boolean;
  peerUsername: string;
  chatEntries: ChatFeedEntry[];
  onSendMessage: (text: string) => void;
  onSendClipboard: () => Promise<boolean>;
  onAttachFilesClick: () => void;
  onShowToast: (msg: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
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
          isMine ? 'text-white decoration-white/80' : 'text-[var(--ds-accent-text)]'
        }`}
      >
        {url}
      </a>,
    );
    lastIndex = match.index + url.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export const ChatPane = React.memo<ChatPaneProps>(
  ({
    tier,
    visible,
    peerUsername,
    chatEntries,
    onSendMessage,
    onSendClipboard,
    onAttachFilesClick,
    onShowToast,
    textareaRef,
  }) => {
    const reduceMotion = useReducedMotion();
    const [composerValue, setComposerValue] = useState('');
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
    const [syncedClipboard, setSyncedClipboard] = useState(false);
    const [showJumpLatest, setShowJumpLatest] = useState(false);
    const chatFeedRef = useRef<HTMLDivElement>(null);

    const iconHidden = reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.82 };
    const iconShown = reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 };
    const iconTransition = { type: 'spring' as const, duration: 0.18, bounce: 0 };

    const hasConversationalEntries = useMemo(
      () => chatEntries.some((entry) => entry.kind !== 'system'),
      [chatEntries],
    );
    const peerInitial = (peerUsername || 'P').trim().charAt(0).toUpperCase();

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

    const handleClipboardSyncClick = async () => {
      const ok = await onSendClipboard();
      if (ok) {
        setSyncedClipboard(true);
        setTimeout(() => setSyncedClipboard(false), 1500);
      }
    };

    const handleChatScroll = () => {
      const feed = chatFeedRef.current;
      if (!feed) return;
      const dist = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
      setShowJumpLatest(dist > 90);
    };

    const scrollToLatest = () => {
      if (chatFeedRef.current) {
        chatFeedRef.current.scrollTo({
          top: chatFeedRef.current.scrollHeight,
          behavior: 'smooth',
        });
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
      <aside
        aria-label="Live chat"
        className={`lg:col-span-5 flex-1 min-h-0 flex-col overflow-hidden bg-[var(--ds-surface)] border-0 lg:border border-[var(--ds-border)] rounded-none lg:rounded-2xl shadow-xs dark:shadow-none relative ${
          visible ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {/* Unified Fixed-Height Chat Header (h-14, px-5) */}
        <div
          style={{ backgroundColor: 'var(--ds-header)' }}
          className="h-14 px-5 border-b border-[var(--ds-border)] flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-[14.5px] font-bold text-[var(--ds-ink)] m-0 tracking-[-0.015em] shrink-0">
              Live chat
            </h2>
            {peerUsername && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-surface-hover)] border border-[var(--ds-border)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--ds-ink)] max-w-[140px]">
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
            className="btn-clipboard-sync inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-bg)] border border-[var(--ds-border)] ps-2.5 pe-3 py-1 min-h-[32px] text-[12px] font-semibold text-[var(--ds-ink)] cursor-pointer hover:border-[var(--ds-accent)]/50 transition-[border-color] duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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
                    <span className="flex-1 h-px bg-[var(--ds-border)]" aria-hidden="true" />
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-bg)] border border-[var(--ds-border)] px-3 py-1 text-[11.5px] font-medium text-[var(--ds-ink-muted)] max-w-[85%] text-center">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: isDisconnect ? 'var(--ds-danger)' : 'var(--ds-success)',
                        }}
                        aria-hidden="true"
                      />
                      <span className="break-words">{entry.text}</span>
                      <span className="opacity-45 shrink-0" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono-data text-[10.5px] opacity-80 shrink-0">
                        {formatClock(entry.timestamp)}
                      </span>
                    </span>
                    <span className="flex-1 h-px bg-[var(--ds-border)]" aria-hidden="true" />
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
                    <div className="clipboard-sync-card w-[92%] max-w-[380px] rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-bg)] p-3.5 shadow-2xs dark:shadow-none">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="clipboard-type-badge inline-flex items-center gap-1 font-mono-data text-[10.5px] font-bold uppercase tracking-wider text-[var(--ds-accent-text)]">
                          <Clipboard size={11} aria-hidden="true" />
                          <span>Clipboard · {(item.type || 'text').toUpperCase()}</span>
                        </span>
                        <span className="font-mono-data text-[10.5px] text-[var(--ds-ink-muted)]">
                          {formatClock(item.timestamp)}
                        </span>
                      </div>
                      <pre className="m-0 mb-2.5 text-[12px] font-mono-data text-[var(--ds-ink)] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                        {item.content}
                      </pre>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => void handleCopyText(entry.id, item.content, 'Copied to clipboard!')}
                        className="btn-copy-clipboard inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] ps-2.5 pe-3 py-1 min-h-[32px] text-[12px] font-semibold text-[var(--ds-ink)] cursor-pointer hover:border-[var(--ds-accent)]/45 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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
                        className="w-1.5 h-1.5 rounded-full bg-[var(--ds-accent-text)]"
                        aria-hidden="true"
                      />
                      <span className="text-[11px] font-semibold text-[var(--ds-ink-muted)]">
                        {peerUsername || 'Peer'}
                      </span>
                    </div>
                  )}

                  <div
                    onClick={() => setActiveNoteId((curr) => (curr === entry.id ? null : entry.id))}
                    className={`group/bubble chat-bubble max-w-[80%] rounded-2xl px-4 py-2.5 ${
                      isMine
                        ? 'bg-[var(--ds-accent)] text-white rounded-br-sm border border-[var(--ds-accent-hover)]/80 shadow-2xs'
                        : 'bg-[var(--ds-bg)] text-[var(--ds-ink)] rounded-bl-sm border border-[var(--ds-border)] shadow-2xs dark:shadow-none'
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
                                  ? 'bg-white border-black/10 text-[#111214] shadow-2xs'
                                  : 'bg-[var(--ds-surface)] border-[var(--ds-border)] text-[var(--ds-ink)]'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span
                                  className={`font-mono-data text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded shrink-0 ${
                                    isMine
                                      ? 'bg-[#F1F2F4] text-[#52555C]'
                                      : 'bg-[var(--ds-bg)] border border-[var(--ds-border)] text-[var(--ds-ink-muted)]'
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
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border cursor-pointer transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] ${
                                    isMine
                                      ? 'bg-[#FAFAFA] hover:bg-[#F1F2F4] border-[#E5E5E5] text-[#111214]'
                                      : 'bg-[var(--ds-bg)] hover:bg-[var(--ds-surface-hover)] border-[var(--ds-border)] text-[var(--ds-ink)]'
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
                                  className="inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-[var(--ds-accent)] hover:bg-[var(--ds-accent-hover)] text-white no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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

                    {/* Crisp Timestamp + Hover/Tap/Focus Copy Action + Honest Delivery Indicator */}
                    <div className="mt-1.5 flex items-center justify-end gap-1.5 leading-none">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCopyText(entry.id, entry.text, 'Note copied to clipboard!');
                        }}
                        title="Copy note"
                        aria-label="Copy note text"
                        className={`btn-copy-note p-0.5 rounded bg-transparent border-0 cursor-pointer transition-opacity duration-150 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] ${
                          isActionRevealed
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/bubble:opacity-100 group-focus-within/bubble:opacity-100'
                        } ${
                          isMine
                            ? 'text-white/75 hover:text-white'
                            : 'text-[var(--ds-ink-muted)] hover:text-[var(--ds-ink)]'
                        }`}
                      >
                        {copiedId === entry.id ? <Check size={11} /> : <Copy size={11} />}
                      </button>

                      <span
                        className={`font-mono-data text-[10px] ${
                          isMine ? 'text-white/70' : 'text-[var(--ds-ink-muted)]'
                        }`}
                      >
                        {formatClock(entry.timestamp)}
                      </span>

                      {isMine &&
                        (entry.delivered ? (
                          <CheckCheck size={12} className="text-white/85" aria-label="Delivered" />
                        ) : (
                          <Check size={12} className="text-white/65" aria-label="Sent" />
                        ))}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {/* Centered Welcoming Scratchpad Empty State */}
          {!hasConversationalEntries && (
            <div className="my-auto flex flex-col items-center text-center px-4 py-6">
              <div className="w-full max-w-[340px] rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-bg)] p-5 shadow-2xs dark:shadow-none">
                <div className="relative w-11 h-11 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] flex items-center justify-center text-[15px] font-bold text-[var(--ds-ink)] mx-auto mb-3">
                  <span>{peerInitial}</span>
                  <span
                    style={{ backgroundColor: 'var(--ds-success)' }}
                    className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-[var(--ds-bg)]"
                    aria-hidden="true"
                  />
                </div>

                <h3 className="text-[14.5px] font-bold text-[var(--ds-ink)] m-0 mb-1.5 tracking-[-0.01em]">
                  Connected with {peerUsername || 'peer'}
                </h3>
                <p className="text-[12.5px] text-[var(--ds-ink-muted)] m-0 leading-relaxed">
                  Messages, links, and clipboard items stay strictly in browser memory and clear when
                  you close this tab.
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
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-bg)] border border-[var(--ds-border)] hover:border-[var(--ds-accent)]/45 px-3 py-1.5 text-[12px] font-medium text-[var(--ds-ink)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
            >
              <Clipboard size={12} aria-hidden="true" />
              <span>Paste clipboard</span>
            </button>
            <button
              type="button"
              onClick={() => onSendMessage(`Hi ${peerUsername || 'there'}, ready to share.`)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-bg)] border border-[var(--ds-border)] hover:border-[var(--ds-accent)]/45 px-3 py-1.5 text-[12px] font-medium text-[var(--ds-ink)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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
              className="absolute bottom-24 right-5 inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-ink)] text-[var(--ds-bg)] px-3.5 py-1.5 text-[12px] font-semibold shadow-lg border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
            >
              <ArrowDown size={13} aria-hidden="true" />
              <span>Jump to latest</span>
            </motion.button>
          )}
        </AnimatePresence>

        {/* Integrated Docked Composer matching Left Footer Baseline */}
        <div
          style={{ backgroundColor: 'var(--ds-header)' }}
          className="min-h-[82px] px-4 py-2.5 border-t border-[var(--ds-border)] shrink-0 flex flex-col justify-center"
        >
          <div className="w-full flex items-end gap-2 rounded-xl bg-[var(--ds-bg)] border border-[var(--ds-border)] p-1.5 shadow-2xs focus-within:border-[var(--ds-accent)] focus-within:ring-2 focus-within:ring-[var(--ds-accent-soft)] transition-[border-color,box-shadow] duration-150">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onAttachFilesClick}
              title="Attach files"
              aria-label="Attach files"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="w-9 h-9 rounded-lg bg-transparent hover:bg-[var(--ds-surface-hover)] text-[var(--ds-ink-muted)] hover:text-[var(--ds-ink)] border-0 inline-flex items-center justify-center cursor-pointer shrink-0 transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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
              className="chat-input flex-1 min-w-0 max-h-32 resize-none bg-transparent border-0 py-1.5 text-[14px] leading-snug text-[var(--ds-ink)] placeholder:text-[var(--ds-ink-muted)]/70 focus:outline-none"
            />

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={handleSend}
              title="Send message"
              aria-label="Send message"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              className="chat-send-btn inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--ds-accent)] hover:bg-[var(--ds-accent-hover)] text-white px-3.5 h-9 text-[13px] font-semibold border-0 cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
            >
              <Send size={13.5} className="translate-x-px" aria-hidden="true" />
              <span>Send</span>
            </motion.button>
          </div>
          <div className="hidden sm:flex items-center justify-end mt-1 px-0.5 text-[10.5px] text-[var(--ds-ink-muted)] opacity-75 select-none">
            <span>Enter to send · Shift+Enter for new line</span>
          </div>
        </div>
      </aside>
    );
  },
);
ChatPane.displayName = 'ChatPane';
