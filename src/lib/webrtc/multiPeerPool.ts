/**
 * Multi-Peer Parallel RTCPeerConnection Stripe Pool (Step 4).
 *
 * Why separate RTCPeerConnections instead of multiple DataChannels on 1 PC?
 *   - All DataChannels on a single RTCPeerConnection share ONE DTLS cipher
 *     core, ONE dcSCTP congestion window, and ONE UDP 5-tuple (bundlePolicy:
 *     'max-bundle'), so extra channels on 1 PC give 0% throughput gain.
 *   - Independent auxiliary RTCPeerConnections each get their own DTLS context,
 *     dcSCTP congestion window, and UDP port — unlocking multi-core throughput
 *     AND multipath resilience on fast Wi-Fi 6 / LAN links.
 *
 * Security Invariant:
 *   - Signaled exclusively over the already-encrypted, authenticated primary
 *     `control` DataChannel (`mp-offer`, `mp-answer`, `mp-ice`, `mp-close`).
 *   - Every auxiliary lane's DTLS fingerprints are verified against the primary
 *     session transcript via SHA-256 binding proof before opening its binary
 *     DataChannel to the receiver.
 */

import { extractDtlsFingerprint } from '../crypto';
import type { PeerRole } from './PeerConnection';

export const DEFAULT_EXTRA_LANES = 2; // 1 primary + 2 auxiliary = 3 parallel UDP/DTLS/SCTP legs
const MP_CHANNEL_PREFIX = 'pp-mp-file-';

export type MultiPeerSignalMessage =
  | { type: 'mp-offer'; laneId: number; sdp: string; bindFp: string }
  | { type: 'mp-answer'; laneId: number; sdp: string; bindFp: string }
  | { type: 'mp-ice'; laneId: number; candidate: RTCIceCandidateInit }
  | { type: 'mp-close'; laneId: number };

export function isMultiPeerSignalMessage(msg: unknown): msg is MultiPeerSignalMessage {
  if (!msg || typeof msg !== 'object') return false;
  const m = msg as Record<string, unknown>;
  if (typeof m.laneId !== 'number' || !Number.isSafeInteger(m.laneId) || m.laneId < 1 || m.laneId > 8) {
    return false;
  }
  switch (m.type) {
    case 'mp-offer':
    case 'mp-answer':
      return typeof m.sdp === 'string' && m.sdp.length > 0 && typeof m.bindFp === 'string' && m.bindFp.length === 64;
    case 'mp-ice':
      return Boolean(m.candidate && typeof m.candidate === 'object' && !Array.isArray(m.candidate));
    case 'mp-close':
      return true;
    default:
      return false;
  }
}

async function computeLaneBindingProof(
  primaryLocalFp: string,
  primaryRemoteFp: string,
  laneId: number,
  laneLocalFp: string,
  isOfferer: boolean,
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return '0'.repeat(64);
  const pOffer = isOfferer ? primaryLocalFp : primaryRemoteFp;
  const pAnswer = isOfferer ? primaryRemoteFp : primaryLocalFp;
  const roleTag = isOfferer ? 'offerer' : 'answerer';
  const payload = new TextEncoder().encode(
    `pinnpointt-mp-v1|${pOffer}|${pAnswer}|${laneId}|${roleTag}|${laneLocalFp}`,
  );
  const digest = new Uint8Array(await subtle.digest('SHA-256', payload));
  let hex = '';
  for (let i = 0; i < digest.length; i++) hex += digest[i].toString(16).padStart(2, '0');
  return hex;
}

interface AuxLane {
  laneId: number;
  pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  pendingCandidates: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  verified: boolean;
  closed: boolean;
}

export interface MultiPeerPoolOptions {
  role: PeerRole;
  getRtcConfig: () => RTCConfiguration;
  getPrimaryFingerprints: () => { local: string | null; remote: string | null };
  sendSignal: (msg: MultiPeerSignalMessage) => void;
  onLaneOpen?: (laneId: number, channel: RTCDataChannel) => void;
  onLaneClose?: (laneId: number, channel: RTCDataChannel | null) => void;
  extraLaneCount?: number;
}

export class MultiPeerPool {
  private readonly lanes = new Map<number, AuxLane>();
  private readonly extraLaneCount: number;
  private started = false;
  private disposed = false;

  constructor(private readonly opts: MultiPeerPoolOptions) {
    this.extraLaneCount = Math.max(1, Math.min(4, opts.extraLaneCount ?? DEFAULT_EXTRA_LANES));
  }

  /** Returns all currently open, verified auxiliary file DataChannels. */
  getOpenChannels(): RTCDataChannel[] {
    const open: RTCDataChannel[] = [];
    for (const lane of this.lanes.values()) {
      if (!lane.closed && lane.verified && lane.channel && lane.channel.readyState === 'open') {
        open.push(lane.channel);
      }
    }
    return open;
  }

  getActiveLaneCount(): number {
    return this.getOpenChannels().length;
  }

  /** Offerer lazily opens auxiliary direct RTCPeerConnections (safe no-op on answerer / if already started). */
  ensureStarted(): void {
    if (this.disposed || this.started || this.opts.role !== 'offerer') return;
    const fps = this.opts.getPrimaryFingerprints();
    if (!fps.local || !fps.remote || typeof RTCPeerConnection === 'undefined') return;
    this.started = true;
    for (let laneId = 1; laneId <= this.extraLaneCount; laneId++) {
      void this.initiateLaneOffer(laneId);
    }
  }

  private createLane(laneId: number): AuxLane {
    const existing = this.lanes.get(laneId);
    if (existing) this.closeLane(laneId);

    const pc = new RTCPeerConnection(this.opts.getRtcConfig());
    const lane: AuxLane = {
      laneId,
      pc,
      channel: null,
      pendingCandidates: [],
      remoteDescSet: false,
      verified: false,
      closed: false,
    };
    this.lanes.set(laneId, lane);

    pc.addEventListener('icecandidate', (ev) => {
      if (this.disposed || lane.closed || !ev.candidate) return;
      this.opts.sendSignal({
        type: 'mp-ice',
        laneId,
        candidate: ev.candidate.toJSON(),
      });
    });

    pc.addEventListener('connectionstatechange', () => {
      if (this.disposed || lane.closed) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.closeLane(laneId);
      }
    });

    return lane;
  }

  private attachLaneChannel(lane: AuxLane, ch: RTCDataChannel): void {
    ch.binaryType = 'arraybuffer';
    lane.channel = ch;

    const notifyIfReady = () => {
      if (this.disposed || lane.closed || lane.channel !== ch) return;
      if (lane.verified && ch.readyState === 'open') {
        this.opts.onLaneOpen?.(lane.laneId, ch);
      }
    };

    if (ch.readyState === 'open') {
      notifyIfReady();
    } else {
      ch.addEventListener('open', notifyIfReady);
    }

    ch.addEventListener('close', () => {
      if (lane.channel !== ch) return;
      this.closeLane(lane.laneId);
    });

    ch.addEventListener('error', () => {
      if (lane.channel !== ch) return;
      this.closeLane(lane.laneId);
    });
  }

  private async initiateLaneOffer(laneId: number): Promise<void> {
    const fps = this.opts.getPrimaryFingerprints();
    if (!fps.local || !fps.remote || this.disposed) return;

    const lane = this.createLane(laneId);
    const ch = lane.pc.createDataChannel(`${MP_CHANNEL_PREFIX}${laneId}`, { ordered: false });
    this.attachLaneChannel(lane, ch);

    try {
      const offer = await lane.pc.createOffer();
      if (this.disposed || lane.closed) return;
      await lane.pc.setLocalDescription(offer);
      if (this.disposed || lane.closed || !lane.pc.localDescription) return;

      const laneLocalFp = extractDtlsFingerprint(lane.pc.localDescription.sdp);
      if (!laneLocalFp) {
        this.closeLane(laneId);
        return;
      }
      const bindFp = await computeLaneBindingProof(fps.local, fps.remote, laneId, laneLocalFp, true);
      if (this.disposed || lane.closed) return;
      this.opts.sendSignal({
        type: 'mp-offer',
        laneId,
        sdp: lane.pc.localDescription.sdp,
        bindFp,
      });
    } catch {
      this.closeLane(laneId);
    }
  }

  async handleSignal(msg: MultiPeerSignalMessage): Promise<void> {
    if (this.disposed) return;

    if (msg.type === 'mp-close') {
      this.closeLane(msg.laneId);
      return;
    }

    if (msg.type === 'mp-ice') {
      const lane = this.lanes.get(msg.laneId);
      if (!lane || lane.closed || lane.pc.signalingState === 'closed') return;
      if (!lane.remoteDescSet || !lane.pc.remoteDescription) {
        if (lane.pendingCandidates.length < 64) {
          lane.pendingCandidates.push(msg.candidate);
        }
        return;
      }
      try {
        await lane.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
      } catch {
        // Ignore stale candidate
      }
      return;
    }

    const fps = this.opts.getPrimaryFingerprints();
    if (!fps.local || !fps.remote) return;

    if (msg.type === 'mp-offer' && this.opts.role === 'answerer') {
      const remoteLaneFp = extractDtlsFingerprint(msg.sdp);
      if (!remoteLaneFp) return;
      const expectedBind = await computeLaneBindingProof(fps.local, fps.remote, msg.laneId, remoteLaneFp, true);
      if (msg.bindFp !== expectedBind) {
        this.opts.sendSignal({ type: 'mp-close', laneId: msg.laneId });
        return;
      }

      const lane = this.createLane(msg.laneId);
      lane.verified = true;
      lane.pc.addEventListener('datachannel', (ev) => {
        if (this.disposed || lane.closed) return;
        if (ev.channel.label === `${MP_CHANNEL_PREFIX}${msg.laneId}`) {
          this.attachLaneChannel(lane, ev.channel);
        }
      });

      try {
        await lane.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
        if (this.disposed || lane.closed) return;
        lane.remoteDescSet = true;
        const answer = await lane.pc.createAnswer();
        if (this.disposed || lane.closed) return;
        await lane.pc.setLocalDescription(answer);
        if (this.disposed || lane.closed || !lane.pc.localDescription) return;

        const localLaneFp = extractDtlsFingerprint(lane.pc.localDescription.sdp);
        if (!localLaneFp) {
          this.closeLane(msg.laneId);
          return;
        }
        const bindFp = await computeLaneBindingProof(fps.local, fps.remote, msg.laneId, localLaneFp, false);
        if (this.disposed || lane.closed) return;
        this.opts.sendSignal({
          type: 'mp-answer',
          laneId: msg.laneId,
          sdp: lane.pc.localDescription.sdp,
          bindFp,
        });
        await this.flushCandidates(lane);
      } catch {
        this.closeLane(msg.laneId);
      }
      return;
    }

    if (msg.type === 'mp-answer' && this.opts.role === 'offerer') {
      const lane = this.lanes.get(msg.laneId);
      if (!lane || lane.closed || lane.pc.signalingState !== 'have-local-offer') return;

      const remoteLaneFp = extractDtlsFingerprint(msg.sdp);
      if (!remoteLaneFp) {
        this.closeLane(msg.laneId);
        return;
      }
      const expectedBind = await computeLaneBindingProof(fps.local, fps.remote, msg.laneId, remoteLaneFp, false);
      if (msg.bindFp !== expectedBind) {
        this.opts.sendSignal({ type: 'mp-close', laneId: msg.laneId });
        this.closeLane(msg.laneId);
        return;
      }

      try {
        await lane.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        if (this.disposed || lane.closed) return;
        lane.remoteDescSet = true;
        lane.verified = true;
        await this.flushCandidates(lane);
        if (lane.channel && lane.channel.readyState === 'open') {
          this.opts.onLaneOpen?.(lane.laneId, lane.channel);
        }
      } catch {
        this.closeLane(msg.laneId);
      }
    }
  }

  private async flushCandidates(lane: AuxLane): Promise<void> {
    const queued = lane.pendingCandidates.splice(0);
    for (const c of queued) {
      if (this.disposed || lane.closed || lane.pc.signalingState === 'closed') break;
      try {
        await lane.pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {}
    }
  }

  private closeLane(laneId: number): void {
    const lane = this.lanes.get(laneId);
    if (!lane || lane.closed) return;
    lane.closed = true;
    this.lanes.delete(laneId);
    const ch = lane.channel;
    lane.channel = null;
    try {
      ch?.close();
    } catch {}
    try {
      lane.pc.close();
    } catch {}
    this.opts.onLaneClose?.(laneId, ch);
  }

  close(): void {
    this.disposed = true;
    for (const laneId of Array.from(this.lanes.keys())) {
      this.closeLane(laneId);
    }
    this.lanes.clear();
  }
}
