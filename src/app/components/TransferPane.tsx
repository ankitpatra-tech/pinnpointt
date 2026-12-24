import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clipboard,
  Download,
  Eye,
  File as FileIcon,
  FileArchive,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  Pause,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { extractFilesFromDataTransfer } from '../../lib/dropFiles';
import type { ActiveConnectionType } from '../../lib/webrtc/PeerConnection';
import type { TransferItemState } from '../types';

export interface TransferPaneProps {
  tier: PerformanceTier;
  visible: boolean;
  connectionType: ActiveConnectionType;
  usingCustomRelay: boolean;
  safetyCode: string | null;
  linkSecretBound: boolean;
  relayLimitNotice: string | null;
  onDismissRelayLimitNotice: () => void;
  onOpenSettings: () => void;
  transfers: TransferItemState[];
  onPickFiles: () => void;
  onPickFolder: () => void;
  onFilesDropped: (files: FileList | File[]) => void;
  onPauseTransfer: (id: string) => void;
  onResumeTransfer: (id: string) => void;
  onCancelTransfer: (id: string) => void;
  onDownloadTransfer: (id: string) => void;
  onDownloadAllReady: () => void;
  onDismissTransfer: (id: string) => void;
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

interface TransferRowProps {
  item: TransferItemState;
  tier: PerformanceTier;
  reduceMotion: boolean;
  dangerConfirmId: string | null;
  onSetDangerConfirmId: (id: string | null) => void;
  onPauseTransfer: (id: string) => void;
  onResumeTransfer: (id: string) => void;
  onCancelTransfer: (id: string) => void;
  onDownloadTransfer: (id: string) => void;
  onDismissTransfer: (id: string) => void;
}

const TransferRow = React.memo<TransferRowProps>(
  ({
    item,
    tier,
    reduceMotion,
    dangerConfirmId,
    onSetDangerConfirmId,
    onPauseTransfer,
    onResumeTransfer,
    onCancelTransfer,
    onDownloadTransfer,
    onDismissTransfer,
  }) => {
    const pct =
      item.bytesTotal > 0 ? Math.min(100, Math.round((item.bytesSent / item.bytesTotal) * 100)) : 0;
    const showWarning =
      !item.isMine &&
      item.status === 'completed' &&
      (item.riskLevel === 'warning' || item.riskLevel === 'danger' || item.isBlockedHash);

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
      <motion.div
        layout={tier === 'full' && !reduceMotion && item.status !== 'transferring' ? 'position' : false}
        initial={tier === 'full' && !reduceMotion ? { opacity: 0, y: 8 } : false}
        animate={{ opacity: 1, y: 0 }}
        exit={tier === 'full' && !reduceMotion ? { opacity: 0, scale: 0.99 } : { opacity: 0 }}
        transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
        style={showWarning ? { borderInlineStartColor: 'var(--ds-danger)' } : undefined}
        className={`feed-file-row rounded-xl border border-[var(--ds-border)] bg-[var(--ds-bg)] p-3.5 sm:p-4 shadow-2xs dark:shadow-none ${
          showWarning ? 'border-s-4' : ''
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="text-[var(--ds-ink-muted)] shrink-0">
              <FileTypeIcon name={item.fileName} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  title={item.fileName}
                  className="text-[14px] font-bold text-[var(--ds-ink)] truncate"
                >
                  {item.fileName}
                </span>
                <span className="file-type-badge font-mono-data text-[10px] font-bold tracking-wider uppercase text-[var(--ds-ink-muted)] bg-[var(--ds-surface)] border border-[var(--ds-border)] px-1.5 py-0.5 rounded shrink-0 select-none">
                  {getShortTypeBadge(item.fileName)}
                </span>
                <span className="text-[11.5px] font-medium text-[var(--ds-ink-muted)] shrink-0">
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

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-data text-[12px] text-[var(--ds-ink-muted)] mt-0.5">
                <span>{formatBytes(item.fileSize)}</span>
                {item.status === 'transferring' && (
                  <>
                    <span aria-hidden="true">/</span>
                    <span className="text-[var(--ds-accent-text)] font-semibold tabular-nums">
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
                    <span style={{ color: 'var(--ds-danger)' }}>
                      {item.error || 'Transfer failed'}
                    </span>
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
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] ps-2.5 pe-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[var(--ds-ink)] cursor-pointer hover:border-[var(--ds-accent)]/50 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
                  >
                    <Play size={12} className="translate-x-px" aria-hidden="true" />
                    <span>Resume</span>
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onPauseTransfer(item.id)}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] ps-2.5 pe-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[var(--ds-ink)] cursor-pointer hover:border-[var(--ds-focus)]/40 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] ps-2.5 pe-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[var(--ds-ink-muted)] hover:text-[var(--ds-danger)] cursor-pointer transition-[color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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
                className="inline-flex items-center gap-1 rounded-full bg-[var(--ds-surface)] border border-[var(--ds-border)] px-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[var(--ds-ink-muted)] hover:text-[var(--ds-ink)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
              >
                <X size={12} aria-hidden="true" />
                <span>Dismiss</span>
              </button>
            )}

            {item.status === 'completed' && !showWarning && (
              <div className="feed-file-done flex items-center gap-2.5">
                <span
                  className="feed-file-verified inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ds-ink-muted)]"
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
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--ds-ink)]">
                    <Check size={13} style={{ color: 'var(--ds-success)' }} aria-hidden="true" />
                    <span>Saved to disk</span>
                  </span>
                ) : item.hasDownload ? (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    style={{ WebkitTapHighlightColor: 'transparent' }}
                    onClick={() => onDownloadTransfer(item.id)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-ink)] text-[var(--ds-bg)] ps-3.5 pe-4 py-1.5 min-h-[38px] text-[12.5px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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

        {/* Progress Bar */}
        {(item.status === 'transferring' || item.status === 'paused') && (
          <div className="mt-3 h-1.5 w-full rounded-full bg-[var(--ds-surface)] overflow-hidden">
            <div
              className="feed-file-fill h-full rounded-full bg-[var(--ds-accent)] transition-[width] duration-150 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}

        {/* Calm Editorial Safety Warning Inside Row */}
        {showWarning && (
          <div className="mt-3 pt-3 border-t border-[var(--ds-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-left">
              {item.isBlockedHash ? (
                <ShieldAlert
                  size={16}
                  style={{ color: 'var(--ds-danger)' }}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  size={16}
                  style={{ color: 'var(--ds-danger)' }}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
              )}
              <div>
                <div className="text-[13px] font-bold text-[var(--ds-ink)]">
                  {item.isBlockedHash ? 'Known unsafe signature blocked' : 'Caution before opening'}
                </div>
                <div className="text-[12.5px] text-[var(--ds-ink-muted)]">
                  {item.riskReason ||
                    'This file is an executable or disguised script. Only save it if you trust the sender.'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!item.isBlockedHash &&
                item.hasDownload &&
                (item.riskLevel === 'danger' && dangerConfirmId !== item.id ? (
                  <button
                    type="button"
                    onClick={() => onSetDangerConfirmId(item.id)}
                    className="rounded-full bg-[var(--ds-surface)] border border-[var(--ds-danger)]/60 px-3.5 py-1.5 min-h-[36px] text-[12px] font-semibold text-[var(--ds-danger)] cursor-pointer hover:bg-[var(--ds-danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
                  >
                    Save anyway…
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onSetDangerConfirmId(null);
                      onDownloadTransfer(item.id);
                    }}
                    style={
                      item.riskLevel === 'danger'
                        ? {
                            backgroundColor: 'var(--ds-danger)',
                            borderColor: 'var(--ds-danger)',
                          }
                        : undefined
                    }
                    className={`rounded-full border px-3.5 py-1.5 min-h-[36px] text-[12px] font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] ${
                      item.riskLevel === 'danger'
                        ? 'text-white hover:opacity-90'
                        : 'bg-[var(--ds-surface)] border-[var(--ds-border)] text-[var(--ds-ink)] hover:border-[var(--ds-danger)]/50'
                    }`}
                  >
                    {item.riskLevel === 'danger' ? 'Confirm unsafe save' : 'Save anyway'}
                  </button>
                ))}
              <button
                type="button"
                onClick={() => {
                  if (dangerConfirmId === item.id) onSetDangerConfirmId(null);
                  onDismissTransfer(item.id);
                }}
                className="rounded-full bg-transparent border border-transparent hover:bg-[var(--ds-surface-hover)] px-3 py-1.5 min-h-[36px] text-[12px] font-semibold text-[var(--ds-ink-muted)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </motion.div>
    );
  },
);
TransferRow.displayName = 'TransferRow';

export const TransferPane = React.memo<TransferPaneProps>(
  ({
    tier,
    visible,
    connectionType,
    usingCustomRelay,
    safetyCode,
    linkSecretBound,
    relayLimitNotice,
    onDismissRelayLimitNotice,
    onOpenSettings,
    transfers,
    onPickFiles,
    onPickFolder,
    onFilesDropped,
    onPauseTransfer,
    onResumeTransfer,
    onCancelTransfer,
    onDownloadTransfer,
    onDownloadAllReady,
    onDismissTransfer,
  }) => {
    const reduceMotion = Boolean(useReducedMotion());
    const [paneDragOver, setPaneDragOver] = useState(false);
    const [relayTipOpen, setRelayTipOpen] = useState(false);
    const [relayTipHovered, setRelayTipHovered] = useState(false);
    const [dangerConfirmId, setDangerConfirmId] = useState<string | null>(null);
    const paneDragCounterRef = useRef(0);
    const popoverContainerRef = useRef<HTMLDivElement>(null);
    const isPopoverVisible = relayTipOpen || relayTipHovered;

    const visibleTransfers = useMemo(
      () => transfers.filter((t) => !t.dismissed),
      [transfers],
    );
    const downloadableCount = useMemo(
      () =>
        visibleTransfers.filter(
          (t) =>
            t.status === 'completed' &&
            t.hasDownload &&
            !t.isBlockedHash &&
            t.riskLevel === 'safe',
        ).length,
      [visibleTransfers],
    );
    const activeSpeedBps = useMemo(
      () =>
        visibleTransfers.reduce(
          (sum, t) => (t.status === 'transferring' && t.speedBps > 0 ? sum + t.speedBps : sum),
          0,
        ),
      [visibleTransfers],
    );

    const isRelayed = connectionType === 'relayed';
    const hasPopoverDetails = isRelayed || Boolean(safetyCode);
    const relayTooltipText = usingCustomRelay
      ? 'Encrypted · Relayed using your custom relay. Unlimited file transfers, live chat, and clipboard sync are enabled.'
      : 'Chat, clipboard, and files up to 3 MB work across any network. Unlimited large files transfer directly when both devices share Wi-Fi or a hotspot.';

    // Close popover reliably on outside tap/click or Escape (touchscreen-safe).
    useEffect(() => {
      if (!isPopoverVisible) return;
      const onPointerDown = (e: PointerEvent) => {
        if (!popoverContainerRef.current?.contains(e.target as Node)) {
          setRelayTipOpen(false);
          setRelayTipHovered(false);
        }
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setRelayTipOpen(false);
          setRelayTipHovered(false);
        }
      };
      document.addEventListener('pointerdown', onPointerDown);
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('pointerdown', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }, [isPopoverVisible]);

    return (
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
            if (dropped.length > 0) onFilesDropped(dropped);
          });
        }}
        className={`lg:col-span-7 flex-1 min-h-0 flex-col overflow-hidden bg-[var(--ds-surface)] border-0 lg:border border-[var(--ds-border)] rounded-none lg:rounded-2xl shadow-xs dark:shadow-none ${
          visible ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {/* Unified Fixed-Height Header (h-14, px-5) */}
        <div
          style={{ backgroundColor: 'var(--ds-header)' }}
          className="h-14 px-5 border-b border-[var(--ds-border)] flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-[14.5px] font-bold text-[var(--ds-ink)] m-0 tracking-[-0.015em]">
              Transfers
            </h2>
            {visibleTransfers.length > 0 && (
              <span className="font-mono-data text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--ds-surface-hover)] text-[var(--ds-ink-muted)]">
                {visibleTransfers.length}
              </span>
            )}
          </div>

          <div
            ref={popoverContainerRef}
            className="relative inline-flex items-center"
            onMouseEnter={() => {
              if (hasPopoverDetails) setRelayTipHovered(true);
            }}
            onMouseLeave={() => {
              setRelayTipHovered(false);
            }}
          >
            <button
              type="button"
              data-testid="room-status-pill"
              onClick={() => {
                if (!hasPopoverDetails) return;
                setRelayTipOpen((v) => {
                  const next = !v;
                  if (!next) setRelayTipHovered(false);
                  return next;
                });
              }}
              title={isRelayed ? relayTooltipText : 'Direct encrypted browser-to-browser connection'}
              aria-label={
                isRelayed
                  ? 'Encrypted relayed connection and safety code details'
                  : 'Encrypted direct connection and safety code details'
              }
              aria-expanded={hasPopoverDetails ? isPopoverVisible : undefined}
              style={{
                backgroundColor: isRelayed ? 'var(--ds-warning-soft)' : 'var(--ds-success-soft)',
                borderColor: 'var(--ds-border)',
                color: isRelayed ? 'var(--ds-warning)' : 'var(--ds-success)',
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-data text-[11px] font-semibold leading-tight ${
                hasPopoverDetails ? 'cursor-pointer' : 'cursor-default'
              } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]`}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: isRelayed ? 'var(--ds-warning)' : 'var(--ds-success)' }}
                aria-hidden="true"
              />
              <span>
                {isRelayed ? 'Encrypted · Relayed' : 'Encrypted · Direct'}
                {activeSpeedBps > 0 ? ` · ${formatSpeed(activeSpeedBps)}` : ''}
              </span>
              {hasPopoverDetails && (
                <ChevronDown
                  size={11}
                  className={`opacity-80 shrink-0 transition-transform duration-150 ${isPopoverVisible ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              )}
            </button>

            {hasPopoverDetails && isPopoverVisible && (
              <div
                role="dialog"
                aria-label="Connection safety details"
                style={{
                  backgroundColor: 'var(--ds-bg)',
                  borderColor: 'var(--ds-border)',
                  color: 'var(--ds-ink)',
                  borderRadius: 'var(--radius-md)',
                }}
                className="absolute right-0 top-full mt-2 z-30 w-72 border p-3 text-left text-[12px] leading-relaxed shadow-lg"
              >
                {safetyCode && (
                  <div className="mb-2 pb-2 border-b border-[var(--ds-border)] flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--ds-ink-muted)]">
                      <ShieldCheck
                        size={13}
                        style={{ color: 'var(--ds-success)' }}
                        aria-hidden="true"
                      />
                      <span>Safety code</span>
                    </span>
                    <span
                      data-testid="room-safety-code"
                      className="font-mono-data text-[13px] font-bold tracking-wider text-[var(--ds-ink)]"
                    >
                      {safetyCode}
                    </span>
                  </div>
                )}

                <p className="m-0 font-medium text-[var(--ds-ink)]">
                  {isRelayed
                    ? relayTooltipText
                    : 'Direct encrypted connection between both browsers. Verify the 6-digit safety code matches on both screens.'}
                </p>

                {isRelayed && !linkSecretBound && (
                  <p className="m-0 mt-2 text-[11.5px] text-[var(--ds-ink-muted)] leading-snug">
                    Joined via room code. Verify the 6-digit safety code matches on both screens.
                  </p>
                )}

                {isRelayed && !usingCustomRelay && (
                  <button
                    type="button"
                    onClick={() => {
                      setRelayTipOpen(false);
                      onOpenSettings();
                    }}
                    className="mt-2 inline-flex items-center text-[11.5px] font-semibold text-[var(--ds-accent-text)] bg-transparent border-0 p-0 cursor-pointer hover:underline"
                  >
                    Add free 20 GB relay in Settings
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div
          className={
            visibleTransfers.length === 0
              ? 'empty-transfer-stage flex-1 min-h-0 flex flex-col'
              : 'flex-1 min-h-0 flex flex-col'
          }
        >
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 flex flex-col gap-4">
            {/* 1. Compact, Minimal Drop & Action Bar */}
            <div
              onClick={onPickFiles}
              role="button"
              tabIndex={0}
              aria-label="Drop files or click to select files"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onPickFiles();
                }
              }}
              className={`group stage-dropzone rounded-xl border border-dashed p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 cursor-pointer transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] ${
                paneDragOver
                  ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)] shadow-[0_0_0_3px_var(--ds-accent-soft)]'
                  : 'border-[var(--ds-border-strong)] bg-[var(--ds-bg)] shadow-2xs dark:shadow-none hover:border-[var(--ds-accent)]/60'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                {visibleTransfers.length === 0 ? (
                  <Upload
                    size={18}
                    strokeWidth={1.8}
                    className="text-[var(--ds-ink-muted)] group-hover:text-[var(--ds-accent-text)] shrink-0 mt-0.5 sm:mt-0 transition-colors"
                    aria-hidden="true"
                  />
                ) : (
                  <Plus
                    size={18}
                    strokeWidth={1.8}
                    className="text-[var(--ds-ink-muted)] group-hover:text-[var(--ds-accent-text)] shrink-0 mt-0.5 sm:mt-0 transition-colors"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-[var(--ds-ink)] truncate">
                    {visibleTransfers.length === 0
                      ? 'Drop files or folders here, or click to browse'
                      : 'Drop more files or click to add'}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--ds-ink-muted)] mt-0.5">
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
                          {visibleTransfers.length}{' '}
                          {visibleTransfers.length === 1 ? 'item' : 'items'} in session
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
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-accent)] hover:bg-[var(--ds-accent-hover)] text-white ps-3.5 pe-4 py-2 min-h-[38px] text-[12.5px] font-semibold border-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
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
                    onPickFiles();
                  }}
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-ink)] text-[var(--ds-bg)] ps-3.5 pe-4 py-2 min-h-[38px] text-[12.5px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
                >
                  <FileIcon size={13} aria-hidden="true" />
                  <span>{visibleTransfers.length === 0 ? 'Select files' : 'Add files'}</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPickFolder();
                  }}
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-surface)] text-[var(--ds-ink)] border border-[var(--ds-border)] ps-3.5 pe-4 py-2 min-h-[38px] text-[12.5px] font-semibold cursor-pointer hover:border-[var(--ds-accent)]/50 transition-[border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
                >
                  <Folder size={13} className="text-[var(--ds-accent-text)]" aria-hidden="true" />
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
                    backgroundColor: 'var(--ds-bg)',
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
                      <div className="text-[13px] font-semibold text-[var(--ds-ink)]">
                        {relayLimitNotice.includes('3 MB')
                          ? 'Relayed connection cap (3 MB)'
                          : 'Relayed transfer paused'}
                      </div>
                      <p className="text-[12.5px] m-0 mt-0.5 leading-relaxed text-[var(--ds-ink-muted)]">
                        {relayLimitNotice}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      style={{ borderRadius: 'var(--radius-md)' }}
                      className="bg-[var(--ds-ink)] text-[var(--ds-bg)] px-3 py-1.5 text-[12px] font-semibold border-0 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
                    >
                      Open Settings
                    </button>
                    <button
                      type="button"
                      onClick={onDismissRelayLimitNotice}
                      aria-label="Dismiss relay limit notice"
                      style={{ borderRadius: 'var(--radius-md)' }}
                      className="p-1.5 bg-transparent border-0 text-[var(--ds-ink-muted)] cursor-pointer hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)]"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 2. Structured Transfer Stage */}
            {visibleTransfers.length === 0 ? (
              <div className="flex-1 min-h-[180px] rounded-xl bg-[var(--ds-bg)] border border-[var(--ds-border)] p-6 sm:p-8 flex flex-col justify-center items-center text-center">
                <div className="flex flex-col items-center max-w-sm">
                  <Upload
                    size={20}
                    strokeWidth={1.7}
                    className="text-[var(--ds-ink-muted)] mb-3"
                    aria-hidden="true"
                  />
                  <h3 className="text-[15px] font-bold text-[var(--ds-ink)] m-0 mb-1.5 tracking-[-0.015em]">
                    No files shared yet
                  </h3>
                  <p className="text-[13px] text-[var(--ds-ink-muted)] m-0 leading-relaxed">
                    Drop anything above to send at original quality.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <AnimatePresence initial={false}>
                  {visibleTransfers.map((item) => (
                    <TransferRow
                      key={item.id}
                      item={item}
                      tier={tier}
                      reduceMotion={reduceMotion}
                      dangerConfirmId={dangerConfirmId}
                      onSetDangerConfirmId={setDangerConfirmId}
                      onPauseTransfer={onPauseTransfer}
                      onResumeTransfer={onResumeTransfer}
                      onCancelTransfer={onCancelTransfer}
                      onDownloadTransfer={onDownloadTransfer}
                      onDismissTransfer={onDismissTransfer}
                    />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>

          {/* Harmonized Bottom Footer Matching Right Composer Height */}
          <div
            style={{ backgroundColor: 'var(--ds-header)' }}
            className="min-h-[82px] px-4 sm:px-5 py-3 border-t border-[var(--ds-border)] flex items-center justify-center gap-1.5 shrink-0 font-mono-data text-[11px] sm:text-[11.5px] font-medium text-[var(--ds-ink-muted)] text-center"
          >
            {isRelayed ? (
              <>
                <span>End-to-end encrypted</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline">0 bytes stored on server</span>
              </>
            ) : (
              <>
                <span>Direct browser to browser</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline">0 bytes stored on server</span>
              </>
            )}
          </div>
        </div>
      </section>
    );
  },
);
TransferPane.displayName = 'TransferPane';
