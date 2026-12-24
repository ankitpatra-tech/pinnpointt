import { useCallback, useEffect, useRef, useState } from 'react';
import { generateSessionSecret } from '../lib/crypto';
import { QREngine } from '../lib/qr/QREngine';
import { QRCanvas } from '../lib/qr/QRCanvas';
import {
  PeerManager,
  getCustomIceServersFromStorage,
  type ActiveConnectionType,
  type PeerEvents,
} from '../lib/webrtc/PeerConnection';
import {
  CHUNK_SIZE,
  OPFS_WORKER_THRESHOLD,
  sendFile,
  registerIncomingFileReceiver,
  downloadFile,
  isDirectSavePickerSupported,
  saveLargeFileDirect,
  cleanupOrphanedOpfsTempFiles,
  flushActiveOpfsTransfers,
  type TransferProgress,
  type ReceivedFile,
} from '../lib/webrtc/BinaryStreamer';
import { MultiPeerPool, isMultiPeerSignalMessage } from '../lib/webrtc/multiPeerPool';
import { HASH_ALGO_TREE_1M, isWebCryptoDigestAvailable } from '../lib/hashTree';
import { preloadServerlessSignaling } from '../lib/webrtc/signalingAdapter';
import {
  detectClipboardContentType,
  isClipboardSyncMessage,
  readSystemClipboard,
  copyTextToClipboard,
  type ClipboardItemData,
} from '../lib/clipboardSync';
import { getSavedUsername, saveUsername, generateDefaultUsername } from '../lib/username';
import { wakeLock } from '../lib/wakeLock';
import { stripImageMetadata, isMetadataStrippable } from '../lib/privacyShield';
import { TransferController, TransferManager } from '../lib/webrtc/transferController';
import { inspectFileSafety } from '../lib/safety';
import { playConnectSound, playCompleteSound, isSoundMuted, toggleSoundMuted } from '../lib/audioHaptics';
import type { QRScannerSession, RoomInvite } from '../lib/qrScanner';
import { extractFilesFromDataTransfer } from '../lib/dropFiles';
import type { AppConnectionState, ChatFeedEntry, TransferItemState } from './types';

const INVITE_SECRET_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** Lightweight room-invite parser kept in the engine so the camera QR scanner loads lazily. */
function parseRoomInvite(raw: string): RoomInvite | null {
  if (!raw) return null;
  const str = raw.trim();
  const schemeMatch = str.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    const isInvitePrefix = scheme === 'room' || scheme === 'pin' || scheme === 'pinnpointt';
    if (!isInvitePrefix && scheme !== 'http' && scheme !== 'https') {
      return null;
    }
  }
  try {
    const url = new URL(str, window.location.origin);
    const hash = url.hash.replace(/^#/, '');
    const hashParams = new URLSearchParams(hash);
    const rawSecret = hashParams.get('k')?.trim() || '';
    const secret = INVITE_SECRET_PATTERN.test(rawSecret) ? rawSecret : undefined;
    const roomParam = url.searchParams.get('room');
    if (roomParam && /^[A-Za-z0-9]{6,8}$/.test(roomParam.trim())) {
      return { code: roomParam.trim().toUpperCase(), secret };
    }
    const hashRoom = hashParams.get('room');
    if (hashRoom && /^[A-Za-z0-9]{6,8}$/.test(hashRoom.trim())) {
      return { code: hashRoom.trim().toUpperCase(), secret };
    }
    const pathMatch = url.pathname.match(/\/([A-Za-z0-9]{6})$/);
    if (pathMatch) return { code: pathMatch[1].toUpperCase(), secret };
  } catch {
    // Not a full URL
  }
  const paramMatch = str.match(/[?&#]room=([A-Za-z0-9]{6,8})/i);
  if (paramMatch) {
    const secretMatch = str.match(/[#&]k=([A-Za-z0-9_-]{16,64})/i);
    return {
      code: paramMatch[1].toUpperCase(),
      secret: secretMatch ? secretMatch[1] : undefined,
    };
  }
  const prefixMatch = str.match(/^(?:ROOM|PIN|PINNPOINTT):?\s*([A-Za-z0-9]{6,8})$/i);
  if (prefixMatch) return { code: prefixMatch[1].toUpperCase() };
  if (/^[A-Za-z0-9]{6}$/.test(str)) {
    return { code: str.toUpperCase() };
  }
  return null;
}

function parseRoomCode(raw: string): string | null {
  return parseRoomInvite(raw)?.code ?? null;
}

const getSignalUrl = (): string => {
  const env = (import.meta as unknown as { env?: { VITE_SIGNALING_URL?: string; VITE_SIGNAL_URL?: string } }).env;
  const envUrl = env?.VITE_SIGNALING_URL || env?.VITE_SIGNAL_URL;
  if (envUrl) return envUrl;
  const isLocalHost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    !window.location.hostname;
  if (isLocalHost && window.location.port === '5173') {
    return 'ws://127.0.0.1:8787';
  }
  if (isLocalHost && window.location.port === '5174') {
    return 'ws://127.0.0.1:8789';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
};

const SIGNAL_URL = getSignalUrl();
const RELAY_FILE_LIMIT_BYTES = 3 * 1024 * 1024; // 3 MB public relay cap unless direct or BYO-Relay
const MAX_CONTROL_TEXT_BYTES = 48 * 1024; // 48 KB safe JSON ceiling across WebRTC SCTP & WS relay
const MAX_INCOMING_CHAT_CHARS = 65_536;
const MAX_CHAT_ENTRIES = 500;

function sanitizeDisplayName(raw: unknown, fallback = 'Other Device'): string {
  if (typeof raw !== 'string') return fallback;
  const clean = raw
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return clean || fallback;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .slice(0, MAX_INCOMING_CHAT_CHARS);
}

function appendCappedChatEntry(prev: ChatFeedEntry[], next: ChatFeedEntry): ChatFeedEntry[] {
  if (prev.length < MAX_CHAT_ENTRIES) return [...prev, next];
  return [...prev.slice(-(MAX_CHAT_ENTRIES - 1)), next];
}

export function usePinnPointtEngine(
  initialRoomFromUrl: string | null,
  initialSecretFromUrl: string | null = null,
) {
  const [state, setState] = useState<AppConnectionState>('creating');
  const [roomCode, setRoomCode] = useState<string>('');
  const [myUsername, setMyUsername] = useState<string>(() => getSavedUsername());
  const [peerUsername, setPeerUsername] = useState<string>('Other Device');
  const [joiningStageText, setJoiningStageText] = useState<string>('Waiting for peer...');
  const [telemetryText, setTelemetryText] = useState<string>('Direct WebRTC ready');
  const [errorMessage, setErrorMessage] = useState<string>('Connection lost.');
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [transfers, setTransfers] = useState<TransferItemState[]>([]);
  const [chatEntries, setChatEntries] = useState<ChatFeedEntry[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isDraggingGlobal, setIsDraggingGlobal] = useState<boolean>(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isSoundMuted());
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [connectionType, setConnectionType] = useState<ActiveConnectionType>('unknown');
  const [usingCustomRelay, setUsingCustomRelay] = useState<boolean>(
    () => getCustomIceServersFromStorage().usingCustomRelay,
  );
  const [relayLimitNotice, setRelayLimitNotice] = useState<string | null>(null);
  const [safetyCode, setSafetyCode] = useState<string | null>(null);
  const [linkSecretBound, setLinkSecretBound] = useState<boolean>(false);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [reconnectingMessage, setReconnectingMessage] = useState<string>('Connection paused. Reconnecting...');

  const stateRef = useRef<AppConnectionState>('creating');
  const connectionTypeRef = useRef<ActiveConnectionType>('unknown');
  const usingCustomRelayRef = useRef<boolean>(usingCustomRelay);
  const lastActionRef = useRef<{ mode: 'host' } | { mode: 'join'; code: string; secret?: string }>({ mode: 'host' });
  const peerRef = useRef<PeerManager | null>(null);
  const peerSupportsTreeHashRef = useRef<boolean>(false);
  const peerSupportsMultiPeerRef = useRef<boolean>(false);
  const multiPeerPoolRef = useRef<MultiPeerPool | null>(null);
  const attachExtraChannelRef = useRef<((ch: RTCDataChannel) => () => void) | null>(null);
  const extraChannelDisposersRef = useRef<Map<number, () => void>>(new Map());
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const fileChannelRef = useRef<RTCDataChannel | null>(null);
  const disposeFileReceiverRef = useRef<(() => void) | null>(null);
  const keepaliveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const joinTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const coldStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const joiningStageRef = useRef<string>('connecting-server');
  const peerUsernameRef = useRef<string>('Other Device');
  const myUsernameRef = useRef<string>(myUsername);
  const roomCodeRef = useRef<string>('');
  const roomSecretRef = useRef<string>('');
  const isSendingRef = useRef<boolean>(false);
  const pendingSendQueueRef = useRef<File[]>([]);
  const queuedFilesRef = useRef<File[]>([]);
  const transfersRef = useRef<TransferItemState[]>([]);
  transfersRef.current = transfers;
  const transferManagerRef = useRef<TransferManager>(new TransferManager());
  const controllersByIdRef = useRef<Map<string, TransferController>>(new Map());
  const downloadsByIdRef = useRef<Map<string, () => void>>(new Map());
  const objectUrlsByIdRef = useRef<Map<string, string>>(new Map());
  const relayBlockedReasonRef = useRef<Map<string, string>>(new Map());
  const lastRelayErrToastAtRef = useRef<number>(0);
  const cleanupsByIdRef = useRef<Map<string, () => Promise<void>>>(new Map());
  const saveAllTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const didInitRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragCounterRef = useRef<number>(0);
  const qrScannerRef = useRef<QRScannerSession | null>(null);
  const scannerSessionGenRef = useRef<number>(0);
  const sessionGenRef = useRef<number>(0);

  const updateAppState = useCallback((next: AppConnectionState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const showToast = useCallback((msg: string, durationMs = 2400) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, durationMs);
  }, []);

  const appendSystemNotice = useCallback((text: string) => {
    setChatEntries((prev) =>
      appendCappedChatEntry(prev, {
        kind: 'system',
        id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text,
        timestamp: Date.now(),
      }),
    );
  }, []);

  const sendJSON = useCallback((data: object): boolean => {
    const ch = dataChannelRef.current;
    if (!ch || ch.readyState !== 'open') return false;
    try {
      ch.send(JSON.stringify(data));
      return true;
    } catch (err) {
      console.warn('[DataChannel] sendJSON failed:', err);
      return false;
    }
  }, []);

  const clearColdStartTimer = useCallback(() => {
    if (coldStartTimerRef.current) {
      clearTimeout(coldStartTimerRef.current);
      coldStartTimerRef.current = null;
    }
  }, []);

  const armColdStartTimer = useCallback((isCurrent: () => boolean) => {
    clearColdStartTimer();
    coldStartTimerRef.current = setTimeout(() => {
      coldStartTimerRef.current = null;
      if (
        isCurrent() &&
        ((stateRef.current === 'joining' && joiningStageRef.current === 'connecting-server') ||
          (stateRef.current === 'creating' && !roomCodeRef.current))
      ) {
        setJoiningStageText('Waking pairing server. This can take a few seconds...');
      }
    }, 4_000);
  }, [clearColdStartTimer]);

  const cleanup = useCallback(() => {
    sessionGenRef.current += 1;
    clearColdStartTimer();
    while (saveAllTimersRef.current.length > 0) {
      const t = saveAllTimersRef.current.pop();
      if (t) clearTimeout(t);
    }
    if (disposeFileReceiverRef.current) {
      disposeFileReceiverRef.current();
      disposeFileReceiverRef.current = null;
    }
    void wakeLock.releaseAll();

    for (const url of objectUrlsByIdRef.current.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
    objectUrlsByIdRef.current.clear();

    for (const fn of cleanupsByIdRef.current.values()) {
      void fn().catch(() => {});
    }
    cleanupsByIdRef.current.clear();

    if (joinTimeoutRef.current) {
      clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
    if (keepaliveTimerRef.current) {
      clearInterval(keepaliveTimerRef.current);
      keepaliveTimerRef.current = null;
    }
    if (peerRef.current) {
      peerRef.current.close();
      peerRef.current = null;
    }
    scannerSessionGenRef.current += 1;
    if (qrScannerRef.current) {
      qrScannerRef.current.stop();
      qrScannerRef.current = null;
    }
    for (const disposeCh of extraChannelDisposersRef.current.values()) {
      disposeCh();
    }
    extraChannelDisposersRef.current.clear();
    attachExtraChannelRef.current = null;
    if (multiPeerPoolRef.current) {
      multiPeerPoolRef.current.close();
      multiPeerPoolRef.current = null;
    }
    dataChannelRef.current = null;
    fileChannelRef.current = null;
    peerSupportsTreeHashRef.current = false;
    peerSupportsMultiPeerRef.current = false;
    roomCodeRef.current = '';
    roomSecretRef.current = '';
    setRoomCode('');
    isSendingRef.current = false;
    pendingSendQueueRef.current = [];
    transferManagerRef.current.clear();
    controllersByIdRef.current.clear();
    downloadsByIdRef.current.clear();
    relayBlockedReasonRef.current.clear();
    connectionTypeRef.current = 'unknown';
    setConnectionType('unknown');
    setRelayLimitNotice(null);
    setSafetyCode(null);
    setLinkSecretBound(false);
    setIsReconnecting(false);
    setReconnectingMessage('Connection paused. Reconnecting...');
  }, [clearColdStartTimer]);

  const patchTransfer = useCallback((id: string, updater: (prev: TransferItemState) => TransferItemState) => {
    setTransfers((prev) => prev.map((t) => (t.id === id ? updater(t) : t)));
  }, []);

  const armJoinWatchdog = useCallback(() => {
    if (joinTimeoutRef.current) {
      clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
    const isNegotiatingStage =
      joiningStageRef.current === 'negotiating' || joiningStageRef.current === 'opening-channels';
    const timeoutMs = isNegotiatingStage
      ? 32_000
      : joiningStageRef.current === 'connecting-server'
        ? 35_000
        : 18_000;
    joinTimeoutRef.current = setTimeout(() => {
      joinTimeoutRef.current = null;
      if (stateRef.current !== 'joining') return;
      if (joiningStageRef.current === 'connecting-server') {
        setErrorMessage('Cannot reach pairing server.');
      } else if (joiningStageRef.current === 'joining-room') {
        setErrorMessage('Room not found. Check the code and ensure the other device is open.');
      } else {
        setErrorMessage(
          'Connection timed out even with TURN relay fallback. Try switching networks or connecting both devices to the same Wi-Fi.',
        );
      }
      cleanup();
      updateAppState('error');
    }, timeoutMs);
  }, [cleanup, updateAppState]);

  const filterFilesForRelayLimit = useCallback(
    (files: File[]): File[] => {
      const isPublicRelayed =
        connectionTypeRef.current === 'relayed' && !usingCustomRelayRef.current;
      if (!isPublicRelayed) return files;

      const allowed: File[] = [];
      const blocked: File[] = [];
      for (const f of files) {
        if (f.size > RELAY_FILE_LIMIT_BYTES) {
          blocked.push(f);
        } else {
          allowed.push(f);
        }
      }

      if (blocked.length > 0) {
        const label =
          blocked.length === 1 ? `"${blocked[0].name}"` : `${blocked.length} files`;
        const notice = `${label} exceeded the 3 MB public relay limit (FILE_SIZE_LIMIT_RELAY). Connect both devices to the same Wi-Fi/hotspot for unlimited transfers, or add your own free 20 GB relay in Settings.`;
        setRelayLimitNotice(notice);
        appendSystemNotice(
          `Skipped ${label} (> 3 MB on public relay). Same Wi-Fi/hotspot or custom relay removes this limit.`,
        );
        showToast('Public relay allows files up to 3 MB. Add your free relay in Settings.');
      }

      return allowed;
    },
    [appendSystemNotice, showToast],
  );

  const ensureMultiPeerPool = useCallback((allowUnknown = false) => {
    const peer = peerRef.current;
    if (
      !peer ||
      peer.isWsRelayActive() ||
      (!allowUnknown && (!peerSupportsMultiPeerRef.current || connectionTypeRef.current !== 'direct')) ||
      (allowUnknown && connectionTypeRef.current === 'relayed') ||
      !peer.role
    ) {
      return null;
    }
    if (!multiPeerPoolRef.current) {
      multiPeerPoolRef.current = new MultiPeerPool({
        role: peer.role,
        getRtcConfig: () => peer.getActiveRtcConfiguration(),
        getPrimaryFingerprints: () => peer.getPrimaryDtlsFingerprints(),
        sendSignal: (msg) => {
          sendJSON(msg);
        },
        onLaneOpen: (laneId, ch) => {
          const existing = extraChannelDisposersRef.current.get(laneId);
          if (existing) existing();
          const attach = attachExtraChannelRef.current;
          if (attach) {
            extraChannelDisposersRef.current.set(laneId, attach(ch));
          }
        },
        onLaneClose: (laneId) => {
          const dispose = extraChannelDisposersRef.current.get(laneId);
          if (dispose) {
            extraChannelDisposersRef.current.delete(laneId);
            dispose();
          }
        },
      });
    }
    if (!allowUnknown) {
      multiPeerPoolRef.current.ensureStarted();
    }
    return multiPeerPoolRef.current;
  }, [sendJSON]);

  const sendFilesInternal = useCallback(async (files: File[]) => {
    if (!dataChannelRef.current || dataChannelRef.current.readyState !== 'open') return;
    if (files.length === 0) return;
    const myGen = sessionGenRef.current;
    if (
      peerRef.current &&
      !peerRef.current.isWsRelayActive() &&
      connectionTypeRef.current === 'unknown'
    ) {
      const resolvedType = await peerRef.current.ensureConnectionType(350);
      if (myGen !== sessionGenRef.current || !dataChannelRef.current || dataChannelRef.current.readyState !== 'open') {
        return;
      }
      if (resolvedType !== 'unknown') {
        connectionTypeRef.current = resolvedType;
        setConnectionType(resolvedType);
      }
    }
    const allowedFiles = filterFilesForRelayLimit(files);
    if (allowedFiles.length === 0) return;
    // Note: Keep a single direct RTCPeerConnection by default — opening 3 parallel PCs
    // floods shared phone-hotspot Wi-Fi radios and triggers SCTP packet-loss collapse.
    if (isSendingRef.current) {
      pendingSendQueueRef.current.push(...allowedFiles);
      showToast(
        allowedFiles.length === 1
          ? `Queued "${allowedFiles[0].name}" to send next`
          : `Queued ${allowedFiles.length} files to send next`,
      );
      return;
    }

    isSendingRef.current = true;
    pendingSendQueueRef.current.push(...allowedFiles);
    void wakeLock.acquire('transfer');

    try {
      while (pendingSendQueueRef.current.length > 0) {
        if (!dataChannelRef.current || dataChannelRef.current.readyState !== 'open') break;
        const rawFile = pendingSendQueueRef.current.shift()!;
        let fileToSend = rawFile;
        let isMetadataStripped = false;
        if (isMetadataStrippable(rawFile)) {
          try {
            const stripRes = await stripImageMetadata(rawFile);
            if (stripRes.stripped) {
              fileToSend = stripRes.file;
              isMetadataStripped = true;
            } else if (stripRes.failed) {
              appendSystemNotice(
                `Could not strip EXIF metadata from "${rawFile.name}"; sent original file.`,
              );
              showToast(`EXIF strip failed for "${rawFile.name}". Sent original.`, 3500);
            }
          } catch {
            appendSystemNotice(
              `Could not strip EXIF metadata from "${rawFile.name}"; sent original file.`,
            );
            showToast(`EXIF strip failed for "${rawFile.name}". Sent original.`, 3500);
          }
        }

        const fileId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${fileToSend.name}`;
        const totalChunks = Math.ceil(fileToSend.size / CHUNK_SIZE) || 1;
        const safetyInitial = inspectFileSafety(fileToSend.name, fileToSend.size);

        const controller = new TransferController(
          fileId,
          'sender',
          totalChunks,
          (msg) => sendJSON(msg),
        );
        transferManagerRef.current.register(controller);
        controllersByIdRef.current.set(fileId, controller);

        setTransfers((prev) => [
          ...prev,
          {
            id: fileId,
            fileName: fileToSend.name,
            fileSize: fileToSend.size,
            isMine: true,
            status: 'transferring',
            bytesSent: 0,
            bytesTotal: fileToSend.size,
            speedBps: 0,
            etaSeconds: 0,
            isMetadataStripped,
            riskLevel: safetyInitial.riskLevel,
            riskReason: safetyInitial.reason,
            badgeLabel: safetyInitial.badgeLabel,
            hasDownload: false,
          },
        ]);

        controller.onStateChange((ctrlState, details) => {
          if (ctrlState === 'paused_by_sender' || ctrlState === 'paused_by_receiver') {
            patchTransfer(fileId, (t) => ({
              ...t,
              status: 'paused',
              pausedBy: details?.by === 'sender' ? 'you' : 'peer',
            }));
          } else if (ctrlState === 'resuming' || ctrlState === 'transferring') {
            patchTransfer(fileId, (t) => ({
              ...t,
              status: 'transferring',
              pausedBy: undefined,
            }));
          } else if (ctrlState === 'cancelled') {
            if (relayBlockedReasonRef.current.has(fileId)) return;
            patchTransfer(fileId, (t) => ({
              ...t,
              status: 'cancelled',
              cancelledBy: details?.by === 'receiver' ? 'peer' : 'you',
            }));
          }
        });

        try {
          const result = await sendFile(
            dataChannelRef.current,
            fileToSend,
            (progress: TransferProgress) => {
              patchTransfer(fileId, (t) => ({
                ...t,
                bytesSent: progress.bytesSent,
                bytesTotal: progress.bytesTotal,
                speedBps: progress.speedBps,
                etaSeconds: progress.etaSeconds,
              }));
            },
            {
              isMetadataStripped,
              isRelayed: peerRef.current?.isWsRelayActive()
                ? true
                : connectionTypeRef.current === 'relayed'
                  ? true
                  : connectionTypeRef.current === 'direct'
                    ? false
                    : undefined,
              usingCustomRelay: Boolean(peerRef.current?.isUsingCustomRelay()) && !peerRef.current?.isWsRelayActive(),
              getIsRelayed: () =>
                peerRef.current?.isWsRelayActive()
                  ? true
                  : connectionTypeRef.current === 'relayed'
                    ? true
                    : connectionTypeRef.current === 'direct'
                      ? false
                      : undefined,
              getUsingCustomRelay: () =>
                Boolean(peerRef.current?.isUsingCustomRelay()) && !peerRef.current?.isWsRelayActive(),
              getRttMs: () => {
                peerRef.current?.refreshLinkMetrics();
                return peerRef.current?.getEstimatedRttMs() ?? null;
              },
              getFileChannels: () => [],
              useSenderWorker: false,
              supportsTreeHash: peerSupportsTreeHashRef.current && isWebCryptoDigestAvailable(),
              fileId,
              controller,
            },
            fileChannelRef.current || peerRef.current?.getFileChannel() || null,
            controller,
            peerRef.current?.getPeerConnection() || null,
          );

          const finalSafety = inspectFileSafety(
            fileToSend.name,
            fileToSend.size,
            result.sha256,
            result.integrityMode,
          );
          patchTransfer(fileId, (t) => ({
            ...t,
            status: 'completed',
            bytesSent: fileToSend.size,
            bytesTotal: fileToSend.size,
            sha256: result.sha256,
            integrityMode: result.integrityMode,
            riskLevel: finalSafety.riskLevel,
            riskReason: finalSafety.reason,
            badgeLabel: finalSafety.badgeLabel,
            isBlockedHash: finalSafety.isBlockedHash,
          }));
          playCompleteSound();
        } catch (err) {
          const relayErr = relayBlockedReasonRef.current.get(fileId);
          if (relayErr) {
            relayBlockedReasonRef.current.delete(fileId);
            patchTransfer(fileId, (t) => ({
              ...t,
              status: 'error',
              error: relayErr,
            }));
          } else if (controller.isCancelled()) {
            patchTransfer(fileId, (t) => ({ ...t, status: 'cancelled', cancelledBy: 'you' }));
          } else {
            patchTransfer(fileId, (t) => ({
              ...t,
              status: 'error',
              error: err instanceof Error ? err.message : 'Send failed',
            }));
          }
        } finally {
          relayBlockedReasonRef.current.delete(fileId);
          transferManagerRef.current.remove(fileId);
          controllersByIdRef.current.delete(fileId);
        }
      }
    } finally {
      isSendingRef.current = false;
      void wakeLock.release('transfer');
    }
  }, [appendSystemNotice, ensureMultiPeerPool, filterFilesForRelayLimit, patchTransfer, sendJSON, showToast]);

  const attachIncomingFiles = useCallback((controlChannel: RTCDataChannel, fileChannel: RTCDataChannel | null) => {
    if (disposeFileReceiverRef.current) disposeFileReceiverRef.current();

    disposeFileReceiverRef.current = registerIncomingFileReceiver(
      controlChannel,
      fileChannel,
      {
        options: {
          isRelayed: Boolean(peerRef.current?.isWsRelayActive()),
        },
        onAttachExtraChannel: (attach) => {
          attachExtraChannelRef.current = attach;
        },
        onMeta: (meta) => {
          const isPublicRelayed =
            Boolean(peerRef.current?.isWsRelayActive()) ||
            (connectionTypeRef.current === 'relayed' && !usingCustomRelayRef.current);
          if (isPublicRelayed && meta.size > RELAY_FILE_LIMIT_BYTES) {
            meta.controller.cancel(true);
            appendSystemNotice(
              `Blocked incoming file "${meta.name}" (> 3 MB on public relay).`,
            );
            return;
          }
          void wakeLock.acquire('transfer');
          transferManagerRef.current.register(meta.controller);
          controllersByIdRef.current.set(meta.fileId, meta.controller);
          const safetyInitial = inspectFileSafety(meta.name, meta.size);

          setTransfers((prev) => [
            ...prev,
            {
              id: meta.fileId,
              fileName: meta.name,
              fileSize: meta.size,
              isMine: false,
              status: 'transferring',
              bytesSent: 0,
              bytesTotal: meta.size,
              speedBps: 0,
              etaSeconds: 0,
              isMetadataStripped: meta.isMetadataStripped,
              isZeroTrace: meta.isZeroTrace,
              riskLevel: safetyInitial.riskLevel,
              riskReason: safetyInitial.reason,
              badgeLabel: safetyInitial.badgeLabel,
              hasDownload: false,
            },
          ]);

          meta.controller.onStateChange((ctrlState, details) => {
            if (ctrlState === 'paused_by_sender' || ctrlState === 'paused_by_receiver') {
              patchTransfer(meta.fileId, (t) => ({
                ...t,
                status: 'paused',
                pausedBy: details?.by === 'receiver' ? 'you' : 'peer',
              }));
            } else if (ctrlState === 'resuming' || ctrlState === 'transferring') {
              patchTransfer(meta.fileId, (t) => ({
                ...t,
                status: 'transferring',
                pausedBy: undefined,
              }));
            } else if (ctrlState === 'cancelled') {
              patchTransfer(meta.fileId, (t) => ({
                ...t,
                status: 'cancelled',
                cancelledBy: details?.by === 'sender' ? 'peer' : 'you',
              }));
            }
          });
        },
        onProgress: (fileId, progress: TransferProgress) => {
          patchTransfer(fileId, (t) => ({
            ...t,
            bytesSent: progress.bytesSent,
            bytesTotal: progress.bytesTotal,
            speedBps: progress.speedBps,
            etaSeconds: progress.etaSeconds,
          }));
        },
        onComplete: (fileId, received: ReceivedFile) => {
          void wakeLock.release('transfer');
          transferManagerRef.current.remove(fileId);
          controllersByIdRef.current.delete(fileId);

          if (received.cleanup) {
            cleanupsByIdRef.current.set(fileId, received.cleanup);
          }

          const finalSafety = inspectFileSafety(
            received.name,
            received.size,
            received.sha256,
            received.integrityMode,
          );

          const triggerDownload = () => {
            if (received.isZeroTrace) {
              void import('../ui/zeroTraceViewer').then(({ openZeroTraceViewer }) =>
                openZeroTraceViewer({
                  blob: received.blob,
                  fileName: received.name,
                  onClose: () => {
                    cleanupsByIdRef.current.delete(fileId);
                    if (received.cleanup) void received.cleanup();
                  },
                }),
              );
              return;
            }
            if (
              received.size > OPFS_WORKER_THRESHOLD &&
              finalSafety.riskLevel === 'safe' &&
              !finalSafety.isBlockedHash &&
              isDirectSavePickerSupported()
            ) {
              void saveLargeFileDirect(received.blob, received.name)
                .then((outcome) => {
                  if (outcome === 'saved') {
                    showToast(`Saved "${received.name}" directly to disk`, 3000);
                  } else if (outcome === 'unsupported') {
                    const url = downloadFile(received.blob, received.name);
                    if (url) objectUrlsByIdRef.current.set(fileId, url);
                  }
                })
                .catch(() => {
                  const url = downloadFile(received.blob, received.name);
                  if (url) objectUrlsByIdRef.current.set(fileId, url);
                });
              return;
            }
            const cachedUrl = objectUrlsByIdRef.current.get(fileId);
            if (cachedUrl) {
              const anchor = document.createElement('a');
              anchor.href = cachedUrl;
              anchor.download = received.name;
              anchor.style.display = 'none';
              document.body.appendChild(anchor);
              anchor.click();
              setTimeout(() => anchor.parentNode?.removeChild(anchor), 250);
              return;
            }
            const url = downloadFile(received.blob, received.name);
            if (url) {
              objectUrlsByIdRef.current.set(fileId, url);
            }
          };

          if (!received.isDirectDiskSave) {
            downloadsByIdRef.current.set(fileId, triggerDownload);
          }

          setTransfers((prev) => {
            const exists = prev.some((t) => t.id === fileId);
            if (!exists) {
              return [
                ...prev,
                {
                  id: fileId,
                  fileName: received.name,
                  fileSize: received.size,
                  isMine: false,
                  status: 'completed',
                  bytesSent: received.size,
                  bytesTotal: received.size,
                  speedBps: 0,
                  etaSeconds: 0,
                  sha256: received.sha256,
                  integrityMode: received.integrityMode,
                  isDirectDiskSave: received.isDirectDiskSave,
                  isMetadataStripped: received.isMetadataStripped,
                  isZeroTrace: received.isZeroTrace,
                  riskLevel: finalSafety.riskLevel,
                  riskReason: finalSafety.reason,
                  badgeLabel: finalSafety.badgeLabel,
                  isBlockedHash: finalSafety.isBlockedHash,
                  hasDownload: !received.isDirectDiskSave,
                },
              ];
            }
            return prev.map((t) =>
              t.id === fileId
                ? {
                    ...t,
                    status: 'completed',
                    bytesSent: received.size,
                    bytesTotal: received.size,
                    sha256: received.sha256,
                    integrityMode: received.integrityMode,
                    isDirectDiskSave: received.isDirectDiskSave,
                    isMetadataStripped: received.isMetadataStripped,
                    isZeroTrace: received.isZeroTrace,
                    riskLevel: finalSafety.riskLevel,
                    riskReason: finalSafety.reason,
                    badgeLabel: finalSafety.badgeLabel,
                    isBlockedHash: finalSafety.isBlockedHash,
                    hasDownload: !received.isDirectDiskSave,
                  }
                : t
            );
          });

          playCompleteSound();
        },
        onError: (fileId, err) => {
          void wakeLock.release('transfer');
          transferManagerRef.current.remove(fileId);
          controllersByIdRef.current.delete(fileId);
          if (!err.message.toLowerCase().includes('cancel')) {
            patchTransfer(fileId, (t) => ({
              ...t,
              status: 'error',
              error: err.message || 'Receive failed',
            }));
          }
        },
      },
      peerRef.current?.getPeerConnection() || null,
    );
  }, [appendSystemNotice, patchTransfer]);

  const attachDataChannel = useCallback((channel: RTCDataChannel, fileChannel?: RTCDataChannel) => {
    dataChannelRef.current = channel;
    fileChannelRef.current = fileChannel || peerRef.current?.getFileChannel() || null;
    setTransfers([]);
    setChatEntries([]);
    setUnreadChatCount(0);
    updateAppState('connected');
    playConnectSound();
    void wakeLock.acquire('webrtc');

    peerSupportsTreeHashRef.current = false;
    peerSupportsMultiPeerRef.current = false;
    sendJSON({
      type: 'peer-intro',
      username: myUsernameRef.current,
      hashAlgos: isWebCryptoDigestAvailable() ? ['sha256', HASH_ALGO_TREE_1M] : ['sha256'],
      multiPeer: true,
    });

    channel.addEventListener('message', (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      try {
        const msg = JSON.parse(event.data) as Record<string, unknown>;
        if (transferManagerRef.current.handleControlMessage(msg)) return;
        if (isMultiPeerSignalMessage(msg)) {
          const pool = ensureMultiPeerPool(true);
          if (pool) void pool.handleSignal(msg);
          return;
        }

        if (isClipboardSyncMessage(msg)) {
          const safeId =
            typeof msg.item.id === 'string' && msg.item.id.length > 0 && msg.item.id.length <= 128
              ? msg.item.id
              : `clip-${Date.now()}`;
          const safeTimestamp =
            typeof msg.item.timestamp === 'number' && Number.isFinite(msg.item.timestamp)
              ? msg.item.timestamp
              : Date.now();
          const safeContent = sanitizeChatText(msg.item.content);
          setChatEntries((prev) =>
            appendCappedChatEntry(prev, {
              kind: 'clipboard',
              id: safeId,
              item: {
                ...msg.item,
                id: safeId,
                sender: sanitizeDisplayName(msg.item.sender, peerUsernameRef.current),
                content: safeContent,
                timestamp: safeTimestamp,
              },
              isMine: false,
            }),
          );
          setUnreadChatCount((c) => c + 1);
          return;
        }

        if (msg.type === 'peer-intro') {
          const name = sanitizeDisplayName(msg.username, 'Other Device');
          peerSupportsTreeHashRef.current =
            Array.isArray(msg.hashAlgos) && msg.hashAlgos.includes(HASH_ALGO_TREE_1M);
          peerSupportsMultiPeerRef.current = msg.multiPeer === true;
          peerUsernameRef.current = name;
          setPeerUsername(name);
          appendSystemNotice(`${name} connected`);
        } else if (msg.type === 'dc-ping') {
          sendJSON({ type: 'dc-pong' });
        } else if (msg.type === 'dc-pong') {
          return;
        } else if (msg.type === 'chat-msg') {
          const text = sanitizeChatText(msg.text);
          if (!text) return;
          const safeMsgId =
            typeof msg.id === 'string' && msg.id.length > 0 && msg.id.length <= 128
              ? msg.id
              : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const safeTs =
            typeof msg.timestamp === 'number' && Number.isFinite(msg.timestamp)
              ? msg.timestamp
              : Date.now();
          setChatEntries((prev) =>
            appendCappedChatEntry(prev, {
              kind: 'message',
              id: safeMsgId,
              sender: sanitizeDisplayName(msg.sender, peerUsernameRef.current),
              text,
              timestamp: safeTs,
              isMine: false,
            }),
          );
          if (typeof msg.id === 'string' && msg.id.length > 0 && msg.id.length <= 128) {
            sendJSON({ type: 'chat-ack', id: safeMsgId });
          }
          setUnreadChatCount((c) => c + 1);
        } else if (msg.type === 'chat-ack') {
          if (typeof msg.id === 'string' && msg.id.length > 0 && msg.id.length <= 128) {
            const ackId = msg.id;
            setChatEntries((prev) =>
              prev.map((entry) =>
                entry.kind === 'message' && entry.isMine && entry.id === ackId && !entry.delivered
                  ? { ...entry, delivered: true }
                  : entry,
              ),
            );
          }
        } else if (msg.type === 'username-update') {
          const oldName = peerUsernameRef.current;
          const newName = sanitizeDisplayName(msg.username, 'Other Device');
          peerUsernameRef.current = newName;
          setPeerUsername(newName);
          appendSystemNotice(`${oldName} changed name to ${newName}`);
        }
      } catch {
        // Ignore malformed payloads
      }
    });

    if (keepaliveTimerRef.current) clearInterval(keepaliveTimerRef.current);
    keepaliveTimerRef.current = setInterval(() => {
      if (dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
        sendJSON({ type: 'dc-ping' });
      }
    }, 15_000);

    attachIncomingFiles(channel, fileChannelRef.current);

    if (queuedFilesRef.current.length > 0) {
      const pending = [...queuedFilesRef.current];
      const flushGen = sessionGenRef.current;
      queuedFilesRef.current = [];
      setQueuedFiles([]);
      void Promise.all([
        new Promise<void>((resolve) => setTimeout(resolve, 300)),
        peerRef.current ? peerRef.current.ensureConnectionType(350) : Promise.resolve('unknown' as ActiveConnectionType),
      ]).then(([, resolvedType]) => {
        if (flushGen !== sessionGenRef.current || !dataChannelRef.current || dataChannelRef.current.readyState !== 'open') {
          return;
        }
        if (resolvedType !== 'unknown') {
          connectionTypeRef.current = resolvedType;
          setConnectionType(resolvedType);
        }
        void sendFilesInternal(pending);
      });
    }
  }, [appendSystemNotice, attachIncomingFiles, ensureMultiPeerPool, sendFilesInternal, sendJSON, showToast, updateAppState]);

  const handleConnectedSignalingError = useCallback(
    (err: Error) => {
      const msg = err.message || '';
      const lower = msg.toLowerCase();
      if (
        lower.includes('relay') ||
        lower.includes('bandwidth') ||
        lower.includes('daily') ||
        lower.includes('file transfers are disabled') ||
        lower.includes('rate limit')
      ) {
        const now = Date.now();
        if (now - lastRelayErrToastAtRef.current < 3000) return;
        lastRelayErrToastAtRef.current = now;
        showToast(msg, 4500);
        appendSystemNotice(msg);
        if (lower.includes('limit') || lower.includes('disabled')) {
          setRelayLimitNotice(msg);
          if (peerRef.current?.isWsRelayActive()) {
            for (const t of transfersRef.current) {
              if (t.isMine && (t.status === 'transferring' || t.status === 'paused')) {
                relayBlockedReasonRef.current.set(t.id, msg);
                controllersByIdRef.current.get(t.id)?.cancel(true);
                patchTransfer(t.id, (prev) => ({
                  ...prev,
                  status: 'error',
                  error: msg,
                }));
              }
            }
          }
        }
      }
    },
    [appendSystemNotice, patchTransfer, showToast],
  );

  const createRoom = useCallback(async () => {
    cleanup();
    lastActionRef.current = { mode: 'host' };
    const customStatus = getCustomIceServersFromStorage();
    usingCustomRelayRef.current = customStatus.usingCustomRelay;
    setUsingCustomRelay(customStatus.usingCustomRelay);
    const myGen = sessionGenRef.current;
    updateAppState('creating');
    joiningStageRef.current = 'connecting-server';
    setJoiningStageText('Waiting for your other device...');
    setTelemetryText('Direct browser channel');

    try {
      const peer = new PeerManager(SIGNAL_URL);
      peerRef.current = peer;

      const isCurrent = () => myGen === sessionGenRef.current && peerRef.current === peer;
      armColdStartTimer(isCurrent);
      const events: PeerEvents = {
        onStageChange: (stage, label) => {
          if (!isCurrent()) return;
          joiningStageRef.current = stage;
          setJoiningStageText(label);
          if ((stage === 'negotiating' || stage === 'opening-channels') && stateRef.current === 'creating') {
            updateAppState('joining');
            armJoinWatchdog();
          } else if (stateRef.current === 'joining') {
            armJoinWatchdog();
          }
        },
        onTelemetry: (line) => {
          if (!isCurrent()) return;
          setTelemetryText(line);
        },
        onConnectionTypeChange: (connType, customRelay) => {
          if (!isCurrent()) return;
          connectionTypeRef.current = connType;
          setConnectionType(connType);
          usingCustomRelayRef.current = customRelay;
          setUsingCustomRelay(customRelay);
        },
        onSafetyCode: (code, meta) => {
          if (!isCurrent()) return;
          setSafetyCode(code);
          const bound = Boolean(meta?.linkSecretBound);
          setLinkSecretBound(bound);
          const suffix = meta?.viaRelay && !bound ? ' (joined by code without invite secret)' : '';
          appendSystemNotice(`Session safety code: ${code}${suffix}. Verify both screens match.`);
        },
        onConnected: () => {
          if (!isCurrent()) return;
          clearColdStartTimer();
          setIsReconnecting(false);
          if (joinTimeoutRef.current) {
            clearTimeout(joinTimeoutRef.current);
            joinTimeoutRef.current = null;
          }
          if (stateRef.current !== 'connected') {
            updateAppState('connected');
          }
        },
        onReconnecting: (reason) => {
          if (!isCurrent()) return;
          if (stateRef.current === 'connected') {
            setIsReconnecting(true);
            setReconnectingMessage(reason || 'Connection paused. Reconnecting...');
          }
        },
        onReconnected: () => {
          if (!isCurrent()) return;
          setIsReconnecting(false);
          showToast('Connection restored', 2200);
        },
        onDisconnected: () => {
          if (!isCurrent()) return;
          if (stateRef.current === 'connected') {
            setErrorMessage('The direct connection ended because the other device left the room.');
            cleanup();
            updateAppState('error');
          }
        },
        onError: (err: Error) => {
          if (!isCurrent()) return;
          if (stateRef.current === 'connected') {
            handleConnectedSignalingError(err);
            return;
          }
          clearColdStartTimer();
          if (joinTimeoutRef.current) {
            clearTimeout(joinTimeoutRef.current);
            joinTimeoutRef.current = null;
          }
          setErrorMessage(err.message || 'Direct connection failed.');
          cleanup();
          updateAppState('error');
        },
      };

      peer.setEvents(events);
      const secret = generateSessionSecret();
      roomSecretRef.current = secret;
      const code = await peer.createRoom(undefined, secret);
      if (!isCurrent()) return;
      clearColdStartTimer();
      roomCodeRef.current = code;
      setRoomCode(code);

      peer.onChannelsReady((ctrl, fCh) => {
        if (!isCurrent()) return;
        attachDataChannel(ctrl, fCh);
      });
    } catch (e) {
      if (myGen !== sessionGenRef.current) return;
      clearColdStartTimer();
      setErrorMessage(e instanceof Error ? e.message : 'Failed to create room.');
      updateAppState('error');
    }
  }, [appendSystemNotice, armColdStartTimer, armJoinWatchdog, attachDataChannel, cleanup, clearColdStartTimer, handleConnectedSignalingError, updateAppState]);

  const joinRoom = useCallback(async (rawCode: string, secret?: string) => {
    cleanup();
    const myGen = sessionGenRef.current;
    const cleanCode = rawCode.replace(/\s+/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanSecret = secret && /^[A-Za-z0-9_-]{16,64}$/.test(secret.trim()) ? secret.trim() : undefined;
    lastActionRef.current = { mode: 'join', code: cleanCode, secret: cleanSecret };
    const customStatus = getCustomIceServersFromStorage();
    usingCustomRelayRef.current = customStatus.usingCustomRelay;
    setUsingCustomRelay(customStatus.usingCustomRelay);
    roomCodeRef.current = cleanCode;
    roomSecretRef.current = cleanSecret || '';
    setRoomCode(cleanCode);
    joiningStageRef.current = 'connecting-server';
    setJoiningStageText('Connecting to peer...');
    setTelemetryText('Establishing direct link');
    updateAppState('joining');
    armJoinWatchdog();

    try {
      const peer = new PeerManager(SIGNAL_URL);
      peerRef.current = peer;

      const isCurrent = () => myGen === sessionGenRef.current && peerRef.current === peer;
      armColdStartTimer(isCurrent);
      const events: PeerEvents = {
        onStageChange: (stage, label) => {
          if (!isCurrent()) return;
          joiningStageRef.current = stage;
          setJoiningStageText(label);
          if (stage === 'connecting-server') {
            armColdStartTimer(isCurrent);
          } else {
            clearColdStartTimer();
          }
          if (stateRef.current === 'joining') armJoinWatchdog();
        },
        onTelemetry: (line) => {
          if (!isCurrent()) return;
          setTelemetryText(line);
        },
        onConnectionTypeChange: (connType, customRelay) => {
          if (!isCurrent()) return;
          connectionTypeRef.current = connType;
          setConnectionType(connType);
          usingCustomRelayRef.current = customRelay;
          setUsingCustomRelay(customRelay);
        },
        onSafetyCode: (code, meta) => {
          if (!isCurrent()) return;
          setSafetyCode(code);
          const bound = Boolean(meta?.linkSecretBound);
          setLinkSecretBound(bound);
          const suffix = meta?.viaRelay && !bound ? ' (joined by code without invite secret)' : '';
          appendSystemNotice(`Session safety code: ${code}${suffix}. Verify both screens match.`);
        },
        onConnected: () => {
          if (!isCurrent()) return;
          clearColdStartTimer();
          setIsReconnecting(false);
          if (joinTimeoutRef.current) {
            clearTimeout(joinTimeoutRef.current);
            joinTimeoutRef.current = null;
          }
          if (stateRef.current !== 'connected') {
            updateAppState('connected');
          }
        },
        onReconnecting: (reason) => {
          if (!isCurrent()) return;
          if (stateRef.current === 'connected') {
            setIsReconnecting(true);
            setReconnectingMessage(reason || 'Connection paused. Reconnecting...');
          }
        },
        onReconnected: () => {
          if (!isCurrent()) return;
          setIsReconnecting(false);
          showToast('Connection restored', 2200);
        },
        onDisconnected: () => {
          if (!isCurrent()) return;
          if (stateRef.current === 'connected') {
            setErrorMessage('The direct connection ended because the other device left the room.');
            cleanup();
            updateAppState('error');
          }
        },
        onError: (err: Error) => {
          if (!isCurrent()) return;
          if (stateRef.current === 'connected') {
            handleConnectedSignalingError(err);
            return;
          }
          clearColdStartTimer();
          if (joinTimeoutRef.current) {
            clearTimeout(joinTimeoutRef.current);
            joinTimeoutRef.current = null;
          }
          setErrorMessage(err.message || 'Direct connection failed.');
          cleanup();
          updateAppState('error');
        },
      };

      peer.setEvents(events);
      peer.onChannelsReady((ctrl, fCh) => {
        if (!isCurrent()) return;
        attachDataChannel(ctrl, fCh);
      });

      await peer.joinRoom(cleanCode, cleanSecret);
    } catch (e) {
      if (myGen !== sessionGenRef.current) return;
      clearColdStartTimer();
      if (joinTimeoutRef.current) {
        clearTimeout(joinTimeoutRef.current);
        joinTimeoutRef.current = null;
      }
      setErrorMessage(e instanceof Error ? e.message : 'Failed to join room.');
      cleanup();
      updateAppState('error');
    }
  }, [appendSystemNotice, armColdStartTimer, armJoinWatchdog, attachDataChannel, cleanup, clearColdStartTimer, handleConnectedSignalingError, updateAppState]);

  const retryConnection = useCallback(() => {
    const last = lastActionRef.current;
    if (last.mode === 'join' && last.code) {
      void joinRoom(last.code, last.secret);
    } else {
      void createRoom();
    }
  }, [createRoom, joinRoom]);

  const refreshCustomRelayStatus = useCallback(() => {
    if (peerRef.current?.isWsRelayActive()) {
      usingCustomRelayRef.current = false;
      setUsingCustomRelay(false);
      return;
    }
    const { usingCustomRelay: active } = getCustomIceServersFromStorage();
    usingCustomRelayRef.current = active;
    setUsingCustomRelay(active);
    if (active) {
      setRelayLimitNotice(null);
    }
  }, []);

  const leaveRoom = useCallback(() => {
    setTransfers([]);
    setChatEntries([]);
    setUnreadChatCount(0);
    setPeerUsername('Other Device');
    peerUsernameRef.current = 'Other Device';
    void createRoom();
  }, [createRoom]);

  const sendMessage = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (!dataChannelRef.current || dataChannelRef.current.readyState !== 'open') return;
    if (new TextEncoder().encode(clean).byteLength > MAX_CONTROL_TEXT_BYTES) {
      const file = new File([clean], `message-${Date.now()}.txt`, { type: 'text/plain' });
      appendSystemNotice('Large message converted to text file transfer');
      void sendFilesInternal([file]);
      return;
    }
    const timestamp = Date.now();
    const id = `msg-${timestamp}-${Math.random().toString(36).slice(2, 7)}`;
    const sent = sendJSON({
      type: 'chat-msg',
      id,
      sender: myUsernameRef.current,
      text: clean,
      timestamp,
    });
    if (!sent) {
      showToast('Message could not be sent. Connection not ready.');
      return;
    }
    setChatEntries((prev) =>
      appendCappedChatEntry(prev, {
        kind: 'message',
        id,
        sender: myUsernameRef.current,
        text: clean,
        timestamp,
        isMine: true,
        delivered: false,
      }),
    );
  }, [appendSystemNotice, sendFilesInternal, sendJSON, showToast]);

  const dispatchClipboardSync = useCallback((text: string, overrideType?: 'text' | 'url' | 'code' | 'image') => {
    if (!dataChannelRef.current || dataChannelRef.current.readyState !== 'open') return;
    if (new TextEncoder().encode(text).byteLength > MAX_CONTROL_TEXT_BYTES) {
      const file = new File([text], `clipboard-${Date.now()}.txt`, { type: 'text/plain' });
      appendSystemNotice('Large clipboard text sent as file');
      void sendFilesInternal([file]);
      return;
    }
    const type = overrideType || detectClipboardContentType(text);
    const item: ClipboardItemData = {
      id: Math.random().toString(36).slice(2),
      type,
      content: text,
      timestamp: Date.now(),
      sender: myUsernameRef.current,
    };
    if (!sendJSON({ type: 'clipboard-sync', item })) {
      showToast('Clipboard sync failed. Connection not ready.');
      return;
    }
    setChatEntries((prev) =>
      appendCappedChatEntry(prev, { kind: 'clipboard', id: item.id, item, isMine: true }),
    );
    showToast('Sent to connected device');
  }, [appendSystemNotice, sendFilesInternal, sendJSON, showToast]);

  const sendClipboard = useCallback(async (): Promise<boolean> => {
    try {
      const data = await readSystemClipboard();
      if (!data) {
        showToast('Clipboard is empty or access was denied');
        return false;
      }
      if (data.file) {
        appendSystemNotice(`Sending clipboard image (${data.file.name})`);
        void sendFilesInternal([data.file]);
        return true;
      }
      if (data.content) {
        dispatchClipboardSync(data.content, data.type);
        return true;
      }
      return false;
    } catch {
      showToast('Could not access device clipboard');
      return false;
    }
  }, [appendSystemNotice, dispatchClipboardSync, sendFilesInternal, showToast]);

  const handleQueueOrSendFiles = useCallback((files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    if (stateRef.current === 'connected') {
      void sendFilesInternal(list);
      return;
    }
    const next = [...queuedFilesRef.current, ...list];
    queuedFilesRef.current = next;
    setQueuedFiles(next);
    showToast(`${list.length} file(s) ready to stream once connected`);
  }, [sendFilesInternal, showToast]);

  const removeQueuedFile = useCallback((index: number) => {
    const next = queuedFilesRef.current.filter((_, idx) => idx !== index);
    queuedFilesRef.current = next;
    setQueuedFiles(next);
  }, []);

  const updateUsername = useCallback((newName: string) => {
    const saved = saveUsername(newName);
    myUsernameRef.current = saved;
    setMyUsername(saved);
    if (dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
      sendJSON({ type: 'username-update', username: saved });
    }
  }, [sendJSON]);

  const randomizeUsername = useCallback(() => {
    const generated = generateDefaultUsername();
    updateUsername(generated);
    return generated;
  }, [updateUsername]);

  const renderQrIntoCanvas = useCallback((canvas: HTMLCanvasElement, code: string) => {
    if (!code) return;
    try {
      const qrEngine = new QREngine();
      const origin = window.location.origin || 'http://localhost:5173';
      const fragment = roomSecretRef.current ? `#k=${roomSecretRef.current}` : '';
      const matrix = qrEngine.encode(`${origin}/app?room=${code}${fragment}`);
      const qrCanvas = new QRCanvas(canvas);
      qrCanvas.render(matrix, {
        moduleSize: 5,
        quietZone: 4,
        darkColor: '#111214',
        lightColor: '#FFFFFF',
      });
    } catch {
      // Ignore QR canvas failures cleanly
    }
  }, []);

  const copyRoomCode = useCallback(async () => {
    if (!roomCodeRef.current) return false;
    const ok = await copyTextToClipboard(roomCodeRef.current);
    if (ok) showToast(`Room code ${roomCodeRef.current.slice(0, 3)} ${roomCodeRef.current.slice(3)} copied`);
    return ok;
  }, [showToast]);

  const copyRoomLink = useCallback(async () => {
    if (!roomCodeRef.current) return false;
    const origin = window.location.origin || 'http://localhost:5173';
    const fragment = roomSecretRef.current ? `#k=${roomSecretRef.current}` : '';
    const ok = await copyTextToClipboard(`${origin}/app?room=${roomCodeRef.current}${fragment}`);
    if (ok) showToast('Direct room link copied');
    return ok;
  }, [showToast]);

  const pauseTransfer = useCallback((fileId: string) => {
    controllersByIdRef.current.get(fileId)?.pause(true);
  }, []);

  const resumeTransfer = useCallback((fileId: string) => {
    controllersByIdRef.current.get(fileId)?.resume(true);
  }, []);

  const cancelTransfer = useCallback((fileId: string) => {
    controllersByIdRef.current.get(fileId)?.cancel(true);
  }, []);

  const downloadTransfer = useCallback((fileId: string) => {
    downloadsByIdRef.current.get(fileId)?.();
  }, []);

  const downloadAllReady = useCallback(() => {
    // Only batch-download files verified as safe and unblocked (never warning/danger/blocked payloads).
    const eligibleIds = transfersRef.current
      .filter(
        (t) =>
          !t.dismissed &&
          t.status === 'completed' &&
          t.hasDownload &&
          !t.isBlockedHash &&
          t.riskLevel === 'safe',
      )
      .map((t) => t.id);
    if (eligibleIds.length === 0) return;

    if (eligibleIds.length >= 2) {
      showToast(`Saving ${eligibleIds.length} files. Allow multiple downloads if prompted.`, 4000);
    }

    const myGen = sessionGenRef.current;
    eligibleIds.forEach((id, index) => {
      const timer = setTimeout(() => {
        if (myGen !== sessionGenRef.current) return;
        downloadsByIdRef.current.get(id)?.();
      }, index * 300);
      saveAllTimersRef.current.push(timer);
    });
  }, [showToast]);

  const dismissTransfer = useCallback((fileId: string) => {
    downloadsByIdRef.current.delete(fileId);
    const url = objectUrlsByIdRef.current.get(fileId);
    if (url) {
      objectUrlsByIdRef.current.delete(fileId);
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
    const cleanupFn = cleanupsByIdRef.current.get(fileId);
    if (cleanupFn) {
      cleanupsByIdRef.current.delete(fileId);
      void cleanupFn().catch(() => {});
    }
    setTransfers((prev) => prev.map((t) => (t.id === fileId ? { ...t, dismissed: true } : t)));
  }, []);

  const toggleSound = useCallback(() => {
    const muted = toggleSoundMuted();
    setSoundMuted(muted);
    if (!muted) playCompleteSound();
  }, []);

  const startScanner = useCallback(
    async (
      videoEl: HTMLVideoElement,
      onDetected: (code: string, secret?: string) => void,
      onScannerError: (msg: string) => void,
    ) => {
      scannerSessionGenRef.current += 1;
      const myScannerGen = scannerSessionGenRef.current;
      if (qrScannerRef.current) {
        qrScannerRef.current.stop();
        qrScannerRef.current = null;
      }
      const { startCameraQRScanner } = await import('../lib/qrScanner');
      if (myScannerGen !== scannerSessionGenRef.current) return;
      const session = await startCameraQRScanner(
        videoEl,
        (code, secret) => {
          showToast(`QR detected. Connecting to room ${code}.`);
          qrScannerRef.current?.stop();
          qrScannerRef.current = null;
          onDetected(code, secret);
        },
        () => {
          if (myScannerGen !== scannerSessionGenRef.current) return;
          onScannerError('Camera access denied or unavailable. Enter the 6-character code instead.');
          qrScannerRef.current?.stop();
          qrScannerRef.current = null;
        },
        () => myScannerGen !== scannerSessionGenRef.current,
      );
      if (myScannerGen !== scannerSessionGenRef.current) {
        session.stop();
        return;
      }
      qrScannerRef.current = session;
    },
    [showToast],
  );

  const stopScanner = useCallback(() => {
    scannerSessionGenRef.current += 1;
    if (qrScannerRef.current) {
      qrScannerRef.current.stop();
      qrScannerRef.current = null;
    }
  }, []);

  // Initialize room on mount or auto-join URL code (and sweep stale OPFS temp files)
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    void cleanupOrphanedOpfsTempFiles();
    // Pre-warm a cross-origin signaling server immediately on mount so cold-start containers begin waking right away.
    try {
      const parsed = new URL(SIGNAL_URL, window.location.href);
      const healthProtocol = parsed.protocol === 'wss:' ? 'https:' : 'http:';
      const healthOrigin = `${healthProtocol}//${parsed.host}`;
      if (healthOrigin !== window.location.origin) {
        void fetch(`${healthOrigin}/health`, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' }).catch(() => {});
      }
    } catch {
      // Ignore malformed URLs in isolated environments
    }
    const idleTimer = setTimeout(() => {
      preloadServerlessSignaling();
    }, 4000);
    let onboardingTimer: ReturnType<typeof setTimeout> | undefined;
    if (initialRoomFromUrl) {
      localStorage.setItem('pinnpointt_onboarding_dismissed', '1');
      void joinRoom(initialRoomFromUrl, initialSecretFromUrl || undefined);
    } else {
      void createRoom();
      if (localStorage.getItem('pinnpointt_onboarding_dismissed') !== '1') {
        onboardingTimer = setTimeout(() => {
          void import('../ui/onboardingModal').then((m) => m.openOnboardingModal());
        }, 350);
      }
    }
    return () => {
      clearTimeout(idleTimer);
      if (onboardingTimer) clearTimeout(onboardingTimer);
    };
  }, [createRoom, initialRoomFromUrl, initialSecretFromUrl, joinRoom]);

  // Background/wake & network-roaming resilience: flush OPFS blocks on hide, probe & heal on wake/roam
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushActiveOpfsTransfers();
      } else if (document.visibilityState === 'visible') {
        peerRef.current?.handleAppWake();
        if (dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
          sendJSON({ type: 'dc-ping' });
        }
      }
    };
    const onPageHide = () => {
      flushActiveOpfsTransfers();
    };
    const onPageShow = () => {
      peerRef.current?.handleAppWake();
    };
    const onNetworkChange = () => {
      peerRef.current?.handleNetworkChange();
    };
    const netConn = (navigator as Navigator & {
      connection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
    }).connection;

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onNetworkChange);
    netConn?.addEventListener?.('change', onNetworkChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onNetworkChange);
      netConn?.removeEventListener?.('change', onNetworkChange);
    };
  }, [sendJSON]);

  // Warn before closing or refreshing tab while a file transfer is actively streaming
  useEffect(() => {
    const hasActive = transfers.some((t) => t.status === 'transferring');
    if (!hasActive) return undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [transfers]);

  // Cleanup WebRTC & WakeLock on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  // Global drag-drop across window
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current++;
      if (e.dataTransfer?.types?.includes('Files')) {
        setIsDraggingGlobal(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current--;
      if (dragCounterRef.current <= 0 || e.relatedTarget === null) {
        dragCounterRef.current = 0;
        setIsDraggingGlobal(false);
      }
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingGlobal(false);
      void extractFilesFromDataTransfer(e.dataTransfer).then((dropped) => {
        if (dropped.length > 0) {
          handleQueueOrSendFiles(dropped);
        }
      });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleQueueOrSendFiles]);

  // Global Ctrl+V / Cmd+V handler
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files: File[] = [];
      if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
        for (let i = 0; i < e.clipboardData.files.length; i++) {
          files.push(e.clipboardData.files[i]);
        }
      } else if (e.clipboardData?.items) {
        for (let i = 0; i < e.clipboardData.items.length; i++) {
          const item = e.clipboardData.items[i];
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        handleQueueOrSendFiles(files);
        return;
      }

      const text = e.clipboardData?.getData('text') || '';
      if (!text.trim()) return;
      const target = e.target as HTMLElement | null;
      const isEditingField = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      );
      if (isEditingField) return;

      e.preventDefault();
      if (stateRef.current === 'connected') {
        dispatchClipboardSync(text);
      } else {
        showToast('Connect with another device to share live notes and links');
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [dispatchClipboardSync, handleQueueOrSendFiles, showToast]);

  const dismissRelayLimitNotice = useCallback(() => setRelayLimitNotice(null), []);
  const clearUnreadChat = useCallback(() => setUnreadChatCount(0), []);

  return {
    state,
    roomCode,
    myUsername,
    peerUsername,
    joiningStageText,
    telemetryText,
    errorMessage,
    queuedFiles,
    transfers,
    chatEntries,
    toastMessage,
    isDraggingGlobal,
    soundMuted,
    unreadChatCount,
    connectionType,
    usingCustomRelay,
    relayLimitNotice,
    safetyCode,
    linkSecretBound,
    isReconnecting,
    reconnectingMessage,
    dismissRelayLimitNotice,
    refreshCustomRelayStatus,
    clearUnreadChat,
    showToast,
    createRoom,
    joinRoom,
    retryConnection,
    leaveRoom,
    sendMessage,
    sendClipboard,
    handleQueueOrSendFiles,
    removeQueuedFile,
    updateUsername,
    randomizeUsername,
    renderQrIntoCanvas,
    copyRoomCode,
    copyRoomLink,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    downloadTransfer,
    downloadAllReady,
    dismissTransfer,
    toggleSound,
    startScanner,
    stopScanner,
    extractRoomCode: parseRoomCode,
    extractRoomInvite: parseRoomInvite,
  };
}
