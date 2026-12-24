import type { ClipboardItemData } from '../lib/clipboardSync';
import type { IntegrityMode, RiskLevel } from '../lib/safety';

export type AppConnectionState = 'creating' | 'joining' | 'connected' | 'error';

export interface TransferItemState {
  id: string;
  fileName: string;
  fileSize: number;
  isMine: boolean;
  status: 'transferring' | 'paused' | 'completed' | 'cancelled' | 'error';
  pausedBy?: 'you' | 'peer';
  cancelledBy?: 'you' | 'peer';
  bytesSent: number;
  bytesTotal: number;
  speedBps: number;
  etaSeconds: number;
  sha256?: string;
  integrityMode?: IntegrityMode;
  error?: string;
  isDirectDiskSave?: boolean;
  isMetadataStripped?: boolean;
  isZeroTrace?: boolean;
  riskLevel: RiskLevel;
  riskReason?: string;
  badgeLabel?: string;
  isBlockedHash?: boolean;
  dismissed?: boolean;
  hasDownload: boolean;
}

export type ChatFeedEntry =
  | {
      kind: 'system';
      id: string;
      text: string;
      timestamp: number;
    }
  | {
      kind: 'message';
      id: string;
      sender: string;
      text: string;
      timestamp: number;
      isMine: boolean;
      delivered?: boolean;
    }
  | {
      kind: 'clipboard';
      id: string;
      item: ClipboardItemData;
      isMine: boolean;
    };
