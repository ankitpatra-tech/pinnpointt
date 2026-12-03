import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  FileCode2,
  FileText,
  FileWarning,
  Film,
  Lock,
  ScanLine,
  SlidersHorizontal,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';

interface SafetySectionProps {
  tier: PerformanceTier;
}

type SampleId = 'clean' | 'double-ext' | 'archive' | 'script';

interface SafetySample {
  id: SampleId;
  fileName: string;
  size: string;
  dotColor: string;
  statusLabel: string;
  status: 'safe' | 'danger' | 'warn';
  verdictTitle: string;
  reason: string;
}

const SAMPLES: SafetySample[] = [
  {
    id: 'clean',
    fileName: 'Holiday-Album.pdf',
    size: '14.2 MB',
    dotColor: '#34D399',
    statusLabel: 'Verified safe',
    status: 'safe',
    verdictTitle: 'Looks safe to save',
    reason:
      'Standard PDF document sent directly between your devices with zero cloud stops and verified intact before saving.',
  },
  {
    id: 'double-ext',
    fileName: 'Invoice_Receipt.pdf.exe',
    size: '1.4 MB',
    dotColor: '#FB7185',
    statusLabel: 'Disguised file',
    status: 'danger',
    verdictTitle: 'Hold on — disguised program',
    reason:
      'Uses a sneaky double extension (.pdf.exe) to pretend it is a document when it is actually an executable app.',
  },
  {
    id: 'archive',
    fileName: 'Project_Video.zip',
    size: '4.8 GB',
    dotColor: '#34D399',
    statusLabel: 'Verified intact',
    status: 'safe',
    verdictTitle: 'Looks safe to save',
    reason:
      'Large archive verified piece by piece right inside your browser before saving straight to your device disk.',
  },
  {
    id: 'script',
    fileName: 'Setup_Script.ps1',
    size: '24 KB',
    dotColor: '#A1A1AA',
    statusLabel: 'Ask before running',
    status: 'warn',
    verdictTitle: 'Script file — inspect source first',
    reason:
      'Scripts can run commands on your computer. PinnPointt warns you to confirm you trust the sender first.',
  },
];

function SampleIcon({ id }: { id: SampleId }) {
  if (id === 'double-ext') return <FileWarning size={17} strokeWidth={1.9} className="text-[#FB7185]" />;
  if (id === 'archive') return <FileArchive size={17} strokeWidth={1.9} className="text-[#D1D5DB]" />;
  if (id === 'script') return <FileCode2 size={17} strokeWidth={1.9} className="text-[#A1A1AA]" />;
  return <FileText size={17} strokeWidth={1.9} className="text-[#D1D5DB]" />;
}

export const SafetySection: React.FC<SafetySectionProps> = ({ tier }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  // Lens position in percentage across stream (50 = centered)
  const [lensPct, setLensPct] = useState(50);
  const [userInteractedLens, setUserInteractedLens] = useState(false);
  const [mobileEncrypted, setMobileEncrypted] = useState(true);

  // Tactile horizontal file deck state
  const [selectedId, setSelectedId] = useState<SampleId>('clean');
  const [isScanning, setIsScanning] = useState(false);
  const [scanRunId, setScanRunId] = useState(0);

  const activeSample = SAMPLES.find((s) => s.id === selectedId) ?? SAMPLES[0];

  // Gentle idle breathing drift on desktop until hovered/dragged
  useEffect(() => {
    if (tier !== 'full' || userInteractedLens) return;
    let frame = 0;
    const id = window.setInterval(() => {
      frame += 0.05;
      setLensPct(50 + Math.sin(frame) * 14);
    }, 45);
    return () => window.clearInterval(id);
  }, [tier, userInteractedLens]);

  const handleTrackMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tier !== 'full' || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
    const clamped = Math.max(22, Math.min(78, rawPct));
    setUserInteractedLens(true);
    setLensPct(clamped);
  };

  const handleSelectFile = (id: SampleId) => {
    setSelectedId(id);
    setScanRunId((n) => n + 1);
    setIsScanning(true);
    window.setTimeout(() => setIsScanning(false), 350);
  };

  // Lens slice half-width on desktop = 19% -> 38% frosted window
  const leftClip = tier === 'full' ? Math.max(0, lensPct - 19) : mobileEncrypted ? 0 : 100;
  const rightClip = tier === 'full' ? Math.max(0, 100 - (lensPct + 19)) : mobileEncrypted ? 0 : 100;

  return (
    <section id="safety" className="bg-[#111214] text-white py-20 sm:py-28">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        {/* Clean Bold Plus Jakarta Sans Heading (No trailing dot, no italic) */}
        <div className="max-w-3xl mb-14">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.2rem] sm:text-[3.35rem] font-extrabold text-white m-0 mb-4 tracking-[-0.025em] leading-[1.08]"
          >
            Private by design. Checked before you save.
          </EditorialHeading>
          <p className="text-[16px] leading-[1.6] text-[#A8ADB8] m-0 max-w-2xl">
            Move the privacy lens across your live stream to see what crosses the internet versus what only you and your friend unlock.
          </p>
        </div>

        {/* PART A: Unboxed Interactive "X-Ray Privacy Lens" (Sits directly on #111214) */}
        <div id="xray-privacy-stage" className="mb-16">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#8E95A2] mb-4">
            <span>Your device</span>
            <button
              type="button"
              data-testid="mobile-lens-toggle"
              onClick={() => setMobileEncrypted((v) => !v)}
              className="lg:hidden inline-flex items-center gap-1.5 bg-white/8 border border-white/15 rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-white cursor-pointer"
            >
              <SlidersHorizontal size={12} aria-hidden="true" />
              <span>{mobileEncrypted ? 'Show readable stream' : 'Toggle Encrypted View'}</span>
            </button>
            <span className="hidden lg:inline text-[#A1A1AA]">
              Hover or drag lens left &amp; right
            </span>
            <span>Their device</span>
          </div>

          {/* Open Full-Width Interactive Lens Stream (ZERO rounded outer box!) */}
          <div
            ref={trackRef}
            onPointerMove={handleTrackMove}
            data-testid="xray-track"
            className="relative py-10 sm:py-12 border-t border-b border-white/12 select-none overflow-hidden cursor-ew-resize"
          >
            {/* Subtle horizontal axis line */}
            <div
              className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[1px] bg-white/10"
              aria-hidden="true"
            />

            {/* Layer 1: Vivid Readable Consumer Content (Photos, Butter Chat, Signal Coral Video) */}
            <div className="relative z-0 grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-7 items-center px-2 sm:px-6">
              {/* Sunset_Trip.jpg colorful photo card */}
              <div className="flex items-center gap-3.5 bg-[#1B1D22] border border-white/10 rounded-2xl p-3.5">
                <div
                  className="w-12 h-12 rounded-xl shrink-0 bg-gradient-to-br from-[#2546FF] via-[#0EA5E9] to-[#FFE66D]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-white truncate">Sunset_Trip.jpg</div>
                  <div className="font-mono-data text-[11.5px] text-[#A8ADB8]">24.8 MB • Original</div>
                </div>
              </div>

              {/* Warm Butter Chat Bubble */}
              <div className="flex justify-center">
                <div className="bg-[#FFE66D] text-[#111214] rounded-2xl rounded-bl-sm px-4 py-3 text-[14px] font-semibold shadow-sm max-w-full truncate">
                  Sending the 4K clips now
                </div>
              </div>

              {/* Signal Coral Video Chip */}
              <div className="flex items-center gap-3.5 bg-[#1B1D22] border border-white/10 rounded-2xl p-3.5">
                <div
                  className="w-12 h-12 rounded-xl shrink-0 bg-[#FF4757] flex items-center justify-center text-white"
                  aria-hidden="true"
                >
                  <Film size={19} strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-white truncate">Vacation_4K.mp4</div>
                  <div className="font-mono-data text-[11.5px] text-[#FF4757] font-semibold">1.8 GB</div>
                </div>
              </div>
            </div>

            {/* Layer 2: Clipped X-Ray Cipher Overlay (100% opaque #111214 inside lens, 1:1 cursor sync) */}
            <div
              data-testid="xray-cipher-layer"
              style={
                tier === 'full'
                  ? { clipPath: `inset(0 ${rightClip}% 0 ${leftClip}%)` }
                  : {
                      opacity: mobileEncrypted ? 1 : 0,
                      transition: 'opacity 180ms ease',
                    }
              }
              className="pointer-events-none absolute inset-0 z-10 bg-[#111214] flex items-center"
            >
              <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-7 items-center px-2 sm:px-6">
                {/* Scrambled Photo Wireframe */}
                <div className="flex items-center gap-3.5 bg-white/[0.04] border border-white/20 rounded-2xl p-3.5">
                  <div className="w-12 h-12 rounded-xl shrink-0 bg-white/10 border border-dashed border-white/25 flex items-center justify-center text-white/75">
                    <Lock size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono-data text-[13px] font-semibold text-white truncate">
                      x8@Q3nZ!7w_p2
                    </div>
                    <div className="font-mono-data text-[11px] text-[#8E95A2]">AES/DTLS cipher</div>
                  </div>
                </div>

                {/* Scrambled Cipher Text */}
                <div className="flex justify-center">
                  <div
                    data-testid="xray-cipher-text"
                    className="bg-white/[0.06] border border-white/25 text-white rounded-2xl px-4 py-3 font-mono-data text-[13.5px] font-semibold tracking-wider flex items-center gap-2"
                  >
                    <Lock size={13} className="text-white/75 shrink-0" />
                    <span>9f#K2!mP8x_7qR</span>
                  </div>
                </div>

                {/* Scrambled Video Wireframe */}
                <div className="flex items-center gap-3.5 bg-white/[0.04] border border-white/20 rounded-2xl p-3.5">
                  <div className="w-12 h-12 rounded-xl shrink-0 bg-white/10 border border-dashed border-white/25 flex items-center justify-center text-white/75">
                    <Lock size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono-data text-[13px] font-semibold text-white truncate">
                      k4$M9vR!0t_9aB
                    </div>
                    <div className="font-mono-data text-[11px] text-[#8E95A2]">Locked packet</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Frosted Vertical Glass Lens Frame (Desktop) */}
            {tier === 'full' && (
              <div
                data-testid="xray-glass-lens"
                style={{ left: `${lensPct}%` }}
                className="pointer-events-none hidden lg:flex flex-col items-center justify-between absolute top-0 bottom-0 -translate-x-1/2 w-[38%] z-20 border-l border-r border-white/45 bg-white/[0.03]"
              >
                <div className="bg-[#111214] border border-white/30 border-t-0 rounded-b-lg px-3 py-1 font-mono-data text-[11px] font-semibold text-white tracking-wide">
                  What the internet sees — Encrypted
                </div>
                <div className="w-10 h-1 rounded-full bg-white/40 mb-2" />
              </div>
            )}
          </div>

          {/* Single Clean Architectural Summary Line */}
          <div className="pt-5 flex flex-wrap items-center justify-center gap-3 sm:gap-6 text-[13px] font-medium text-[#A8ADB8]">
            <span>Locked on your screen</span>
            <span className="hidden sm:inline-block w-12 h-[1px] bg-white/20" aria-hidden="true" />
            <span className="font-mono-data text-white">0 bytes saved to cloud</span>
            <span className="hidden sm:inline-block w-12 h-[1px] bg-white/20" aria-hidden="true" />
            <span>Unlocked only on their screen</span>
          </div>
        </div>

        {/* PART B: Tactile Horizontal File Check Deck (Direct on #111214 — Zero Outer Box) */}
        <div id="threat-sandbox" className="pt-6">
          <div className="max-w-2xl mb-7">
            <h3 className="text-[1.45rem] sm:text-[1.7rem] font-bold text-white m-0 mb-2 tracking-[-0.02em]">
              Quietly checked before you save.
            </h3>
            <p className="text-[14.5px] text-[#9EA3AE] m-0">
              Tap any incoming file to watch your browser inspect it locally—nothing is ever uploaded.
            </p>
          </div>

          {/* 4 Sleek Horizontal Physical File Cards */}
          <div className="sandbox-buttons grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 mb-6">
            {SAMPLES.map((sample) => {
              const isActive = sample.id === selectedId;
              return (
                <button
                  key={sample.id}
                  type="button"
                  data-sample={sample.id}
                  onClick={() => handleSelectFile(sample.id)}
                  className={`sandbox-btn text-left rounded-2xl p-4 sm:p-5 border transition-all duration-150 cursor-pointer flex flex-col justify-between gap-5 ${
                    isActive
                      ? 'active bg-[#1D1F25] border-white/45 text-white'
                      : 'bg-white/[0.03] border-white/10 text-[#A8ADB8] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <SampleIcon id={sample.id} />
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: sample.dotColor }}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="sandbox-btn-text text-[13.5px] font-semibold text-white truncate mb-1">
                      {sample.fileName}
                    </div>
                    <div className="font-mono-data text-[12px] text-[#8E95A2]">{sample.size}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Open Horizontal Scanner Readout Strip (Unboxed) */}
          <div
            id="sandbox-output"
            className="relative overflow-hidden border-t border-b border-white/12 py-6 sm:py-7"
          >
            {/* 350ms Hairline Laser Scan Sweep */}
            <AnimatePresence>
              {isScanning && (
                <motion.div
                  key={`scan-${scanRunId}`}
                  data-testid="safety-scan-sweep"
                  initial={{ x: '-100%', opacity: 0.95 }}
                  animate={{ x: '220%', opacity: 0.95 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-white to-transparent"
                  aria-hidden="true"
                />
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              <motion.div
                key={`${activeSample.id}-${isScanning ? 'scan' : 'ready'}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-5"
              >
                <div className="max-w-2xl">
                  <div className="inline-flex items-center gap-2.5 text-[13px] font-semibold text-[#D1D5DB] mb-2">
                    {activeSample.status === 'safe' && (
                      <CheckCircle2 size={15} className="text-[#34D399]" aria-hidden="true" />
                    )}
                    {activeSample.status === 'danger' && (
                      <AlertTriangle size={15} className="text-[#FB7185]" aria-hidden="true" />
                    )}
                    {activeSample.status === 'warn' && (
                      <FileWarning size={15} className="text-[#A1A1AA]" aria-hidden="true" />
                    )}
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: activeSample.dotColor }}
                      aria-hidden="true"
                    />
                    <span id="sandbox-status-text">{activeSample.statusLabel}</span>
                    <span className="text-white/25">·</span>
                    <span id="sandbox-filename" className="font-mono-data text-[#8E95A2]">
                      {activeSample.fileName}
                    </span>
                  </div>

                  <h4
                    id="sandbox-badge"
                    className="text-[1.25rem] sm:text-[1.4rem] font-bold text-white m-0 mb-1.5 tracking-[-0.02em]"
                  >
                    {activeSample.verdictTitle}
                  </h4>
                  <p id="sandbox-reason" className="text-[14.5px] leading-[1.6] text-[#B4B8C2] m-0">
                    {activeSample.reason}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-[13px] font-semibold text-[#A8ADB8] shrink-0">
                  <ScanLine size={15} className="text-white/60" aria-hidden="true" />
                  <span id="sandbox-network">Checked locally in your browser</span>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
};
