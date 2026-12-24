import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import type { ActiveConnectionType } from '../../lib/webrtc/PeerConnection';
import type { ChatFeedEntry, TransferItemState } from '../types';
import { TransferPane } from './TransferPane';
import { ChatPane } from './ChatPane';

interface ActiveRoomWorkspaceProps {
  tier: PerformanceTier;
  peerUsername: string;
  connectionType: ActiveConnectionType;
  usingCustomRelay: boolean;
  safetyCode: string | null;
  linkSecretBound: boolean;
  isReconnecting?: boolean;
  reconnectingMessage?: string;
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

export const ActiveRoomWorkspace: React.FC<ActiveRoomWorkspaceProps> = ({
  tier,
  peerUsername,
  connectionType,
  usingCustomRelay,
  safetyCode,
  linkSecretBound,
  isReconnecting = false,
  reconnectingMessage = 'Connection paused. Reconnecting...',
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

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handlePickFiles = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handlePickFolder = useCallback(() => {
    folderInputRef.current?.click();
  }, []);

  const visibleTransferCount = useMemo(
    () => transfers.reduce((acc, t) => acc + (t.dismissed ? 0 : 1), 0),
    [transfers],
  );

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

  return (
    <motion.div
      data-mobile-view={mobileTab}
      initial={tier === 'full' && !reduceMotion ? { opacity: 0, scale: 0.99 } : false}
      animate={{ opacity: 1, scale: 1 }}
      exit={tier === 'full' && !reduceMotion ? { opacity: 0, scale: 0.99 } : undefined}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      className="w-full flex-1 min-h-0 h-full flex flex-col overflow-hidden bg-[var(--ds-canvas)]"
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

      {/* Calm Non-Destructive Reconnect Strip (outside the 12-col grid so it never shifts layout) */}
      {isReconnecting && (
        <div
          role="status"
          aria-live="polite"
          data-testid="reconnecting-banner"
          style={{
            backgroundColor: 'var(--ds-warning-soft)',
            borderColor: 'var(--ds-border)',
            color: 'var(--ds-warning)',
          }}
          className="w-full px-4 py-2 border-b text-[12.5px] font-semibold flex items-center justify-center gap-2 shrink-0"
        >
          <span
            className="w-2 h-2 rounded-full animate-pulse shrink-0"
            style={{ backgroundColor: 'var(--ds-warning)' }}
            aria-hidden="true"
          />
          <span>{reconnectingMessage}</span>
        </div>
      )}

      {/* Mobile & Tablet (< 1024px) Segmented Switcher */}
      <div className="lg:hidden px-4 py-2.5 bg-[var(--ds-bg)] border-b border-[var(--ds-border)] shrink-0">
        <div
          role="tablist"
          aria-label="Room view switcher"
          className="grid grid-cols-2 bg-[var(--ds-surface)] border border-[var(--ds-border)] rounded-full p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'transfers'}
            data-mobile-tab="transfers"
            onClick={() => setMobileTab('transfers')}
            className={`mobile-tab-btn relative min-h-[44px] rounded-full text-[13.5px] font-semibold border-0 cursor-pointer transition-colors flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] ${
              mobileTab === 'transfers'
                ? 'active text-[var(--ds-bg)]'
                : 'text-[var(--ds-ink-muted)] bg-transparent'
            }`}
          >
            {mobileTab === 'transfers' && (
              <motion.span
                layoutId={tier === 'full' ? 'mobile-tab-pill' : undefined}
                transition={{ type: 'spring', duration: 0.35, bounce: 0 }}
                className="absolute inset-0 rounded-full bg-[var(--ds-ink)]"
                aria-hidden="true"
              />
            )}
            <span className="mobile-tab-label relative z-10 inline-flex items-center gap-1.5">
              <span>Files</span>
              {visibleTransferCount > 0 && (
                <span className="font-mono-data text-[11.5px] opacity-80">
                  ({visibleTransferCount})
                </span>
              )}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'chat'}
            data-mobile-tab="chat"
            onClick={() => setMobileTab('chat')}
            className={`mobile-tab-btn relative min-h-[44px] rounded-full text-[13.5px] font-semibold border-0 cursor-pointer transition-[color] duration-150 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] ${
              mobileTab === 'chat'
                ? 'active text-[var(--ds-bg)]'
                : 'text-[var(--ds-ink-muted)] bg-transparent'
            }`}
          >
            {mobileTab === 'chat' && (
              <motion.span
                layoutId={tier === 'full' ? 'mobile-tab-pill' : undefined}
                transition={{ type: 'spring', duration: 0.35, bounce: 0 }}
                className="absolute inset-0 rounded-full bg-[var(--ds-ink)]"
                aria-hidden="true"
              />
            )}
            <span className="mobile-tab-label relative z-10 inline-flex items-center gap-2">
              <span>Chat</span>
              {unreadChatCount > 0 && mobileTab !== 'chat' && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[var(--ds-focus)]"
                  aria-label="Unread messages"
                />
              )}
            </span>
          </button>
        </div>
      </div>

      <div className="w-full flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 lg:gap-4 lg:p-4 overflow-hidden">
        <TransferPane
        tier={tier}
        visible={mobileTab === 'transfers'}
        connectionType={connectionType}
        usingCustomRelay={usingCustomRelay}
        safetyCode={safetyCode}
        linkSecretBound={linkSecretBound}
        relayLimitNotice={relayLimitNotice}
        onDismissRelayLimitNotice={onDismissRelayLimitNotice}
        onOpenSettings={onOpenSettings}
        transfers={transfers}
        onPickFiles={handlePickFiles}
        onPickFolder={handlePickFolder}
        onFilesDropped={onFilesSelected}
        onPauseTransfer={onPauseTransfer}
        onResumeTransfer={onResumeTransfer}
        onCancelTransfer={onCancelTransfer}
        onDownloadTransfer={onDownloadTransfer}
        onDownloadAllReady={onDownloadAllReady}
        onDismissTransfer={onDismissTransfer}
      />

      <ChatPane
        tier={tier}
        visible={mobileTab === 'chat'}
        peerUsername={peerUsername}
        chatEntries={chatEntries}
        onSendMessage={onSendMessage}
        onSendClipboard={onSendClipboard}
        onAttachFilesClick={handlePickFiles}
        onShowToast={onShowToast}
          textareaRef={textareaRef}
        />
      </div>
    </motion.div>
  );
};
