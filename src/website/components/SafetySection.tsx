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
    verdictTitle: 'Hold on, disguised program',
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
    verdictTitle: 'Script file, inspect source first',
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
  const [lensPct, setLensPct] = useState(50);
  const [userInteractedLens, setUserInteractedLens] = useState(false);
  const [mobileEncrypted, setMobileEncrypted] = useState(true);

  const [selectedId, setSelectedId] = useState<SampleId>('clean');
  const [isScanning, setIsScanning] = useState(false);
  const [scanRunId, setScanRunId] = useState(0);

  const activeSample = SAMPLES.find((s) => s.id === selectedId) ?? SAMPLES[0];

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
    const clamped = Math.max(20, Math.min(80, rawPct));
    setUserInteractedLens(true);
    setLensPct(clamped);
  };

  const handleSelectFile = (id: SampleId) => {
    setSelectedId(id);
    setScanRunId((n) => n + 1);
    setIsScanning(true);
    window.setTimeout(() => setIsScanning(false), 350);
  };

  const halfWidth = 18;
  const leftClip = Math.max(0, lensPct - halfWidth);
  const rightClip = Math.max(0, 100 - (lensPct + halfWidth));

  return (
    <section
      id="safety"
      className="bg-[#111214] dark:bg-[#08090B] dark:border-y dark:border-white/10 text-[#F5F4F0] py-20 sm:py-28"
    >
      <div className="max-w-[1400px] w-[92vw] mx-auto">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 mb-14">
          <div className="max-w-3xl">
            <EditorialHeading
              as="h2"
              tier={tier}
              className="section-title text-[2.2rem] sm:text-[3.3rem] font-extrabold text-[#F5F4F0] m-0 mb-4 tracking-[-0.02em] leading-[1.1]"
            >
              Built for privacy because it is your data, not ours.
            </EditorialHeading>
            <p className="text-[16px] leading-[1.65] text-[#A1A3AA] m-0 max-w-2xl">
              Your files and messages stream directly from your device to theirs, scrambled the whole way. Slide the lens below to see what the internet sees versus what you and your friend actually unlock.
            </p>
          </div>

          {/* Unboxed Architectural Metrics Filling Widescreen Header */}
          <div className="hidden lg:grid grid-cols-3 gap-6 border-l border-white/15 pl-8 shrink-0 pb-1">
            <div>
              <div className="font-mono-data text-[22px] font-bold text-[#F5F4F0] mb-0.5">0 KB</div>
              <div className="text-[12px] text-[#A1A3AA]">Stored in cloud ☁️</div>
            </div>
            <div>
              <div className="font-mono-data text-[22px] font-bold text-[#F5F4F0] mb-0.5">100%</div>
              <div className="text-[12px] text-[#A1A3AA]">Local safety scan 🛡️</div>
            </div>
            <div>
              <div className="font-mono-data text-[22px] font-bold text-[#F5F4F0] mb-0.5">E2E</div>
              <div className="text-[12px] text-[#A1A3AA]">Private stream 🔐</div>
            </div>
          </div>
        </div>

        {/* PART A: Dual-Layer Interactive X-Ray Privacy Lens */}
        <div id="xray-privacy-stage" className="mb-16">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#A1A3AA] mb-4">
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
            <span className="hidden lg:inline text-[#A1A3AA]">
              Hover or drag lens left and right
            </span>
            <span>Their device</span>
          </div>

          <div
            ref={trackRef}
            onPointerMove={handleTrackMove}
            data-testid="xray-track"
            className="relative py-12 border-t border-b border-white/12 select-none overflow-hidden cursor-ew-resize"
          >
            {/* Horizontal flow axis */}
            <div
              className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[1px] bg-white/10"
              aria-hidden="true"
            />

            {/* Bottom Layer (100% Width): Vivid Readable Consumer Media & Chat */}
            <div className="relative z-0 grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-8 items-center px-2 sm:px-6">
              <div className="h-[74px] flex items-center gap-3.5 bg-[#1B1D22] border border-white/10 rounded-2xl px-4">
                <div
                  className="w-11 h-11 rounded-xl shrink-0 bg-gradient-to-br from-[#2546FF] via-[#0EA5E9] to-[#FFE66D]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-white truncate">Sunset_Trip.jpg</div>
                  <div className="font-mono-data text-[11.5px] text-[#A1A3AA]">24.8 MB • Original</div>
                </div>
              </div>

              <div className="h-[74px] flex items-center justify-center">
                <div className="w-full max-w-[270px] h-[54px] flex items-center justify-center bg-[#FFE66D] text-[#111214] rounded-2xl px-4 text-[14px] font-semibold shadow-sm truncate">
                  Sending the 4K clips now
                </div>
              </div>

              <div className="h-[74px] flex items-center gap-3.5 bg-[#1B1D22] border border-white/10 rounded-2xl px-4">
                <div
                  className="w-11 h-11 rounded-xl shrink-0 bg-[#FF4757] flex items-center justify-center text-white"
                  aria-hidden="true"
                >
                  <Film size={18} strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-white truncate">Vacation_4K.mp4</div>
                  <div className="font-mono-data text-[11.5px] text-[#FF5464] font-semibold">1.8 GB</div>
                </div>
              </div>
            </div>

            {/* Top Layer: Identical Grid Scrambled & Masked Strictly to Frosted Lens Slice */}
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
              className="pointer-events-none absolute inset-0 z-10 bg-[#111214] dark:bg-[#08090B] flex items-center"
            >
              <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-8 items-center px-2 sm:px-6">
                <div className="h-[74px] flex items-center gap-3.5 bg-[#17191E] border border-white/25 rounded-2xl px-4">
                  <div className="w-11 h-11 rounded-xl shrink-0 bg-white/8 border border-dashed border-white/25 flex items-center justify-center text-white/80">
                    <Lock size={15} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono-data text-[13px] font-semibold text-white truncate">
                      x8@Q3nZ!7w_p2
                    </div>
                    <div className="font-mono-data text-[11px] text-[#A1A3AA]">Encrypted packet</div>
                  </div>
                </div>

                <div className="h-[74px] flex items-center justify-center">
                  <div
                    data-testid="xray-cipher-text"
                    className="w-full max-w-[270px] h-[54px] bg-[#17191E] border border-white/30 text-white rounded-2xl px-4 font-mono-data text-[13.5px] font-semibold tracking-wider flex items-center justify-center gap-2"
                  >
                    <Lock size={13} className="text-white/80 shrink-0" />
                    <span>9f#K2!mP8x_7qR</span>
                  </div>
                </div>

                <div className="h-[74px] flex items-center gap-3.5 bg-[#17191E] border border-white/25 rounded-2xl px-4">
                  <div className="w-11 h-11 rounded-xl shrink-0 bg-white/8 border border-dashed border-white/25 flex items-center justify-center text-white/80">
                    <Lock size={15} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono-data text-[13px] font-semibold text-white truncate">
                      k4$M9vR!0t_9aB
                    </div>
                    <div className="font-mono-data text-[11px] text-[#A1A3AA]">Encrypted packet</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Frosted Vertical Glass Lens Frame (Desktop) */}
            {tier === 'full' && (
              <div
                data-testid="xray-glass-lens"
                style={{ left: `${lensPct}%`, width: `${halfWidth * 2}%` }}
                className="pointer-events-none hidden lg:flex flex-col items-center justify-between absolute top-0 bottom-0 -translate-x-1/2 z-20 border-l border-r border-white/45 bg-white/[0.02]"
              >
                <div className="bg-[#111214] dark:bg-[#08090B] border border-white/30 border-t-0 rounded-b-lg px-3 py-1 font-mono-data text-[11px] font-semibold text-white tracking-wide whitespace-nowrap">
                  What the internet sees
                </div>
                <div className="w-10 h-1 rounded-full bg-white/40 mb-2" />
              </div>
            )}
          </div>

          <div className="pt-5 flex flex-wrap items-center justify-center gap-3 sm:gap-5 text-[13px] font-medium text-[#A1A3AA]">
            <span>Encrypted on your screen</span>
            <span className="text-white/30">·</span>
            <span className="font-mono-data text-white">Never stored on any cloud server</span>
            <span className="text-white/30">·</span>
            <span>Decrypted only on their screen</span>
          </div>
        </div>

        {/* PART B: Tactile Horizontal File Check Deck */}
        <div id="threat-sandbox" className="pt-6">
          <div className="max-w-2xl mb-7">
            <h3 className="text-[1.45rem] sm:text-[1.75rem] font-bold text-[#F5F4F0] m-0 mb-2 tracking-[-0.02em]">
              Checking incoming files before you open them.
            </h3>
            <p className="text-[14.5px] text-[#A1A3AA] m-0">
              If someone sends you a file with a disguised extension or suspicious script, your browser checks it locally and warns you before you save it.
            </p>
          </div>

          <div className="sandbox-buttons grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5 mb-6">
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
                      : 'bg-white/[0.03] border-white/10 text-[#A1A3AA] hover:border-white/25 hover:text-white'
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
                    <div className="font-mono-data text-[12px] text-[#A1A3AA]">{sample.size}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div
            id="sandbox-output"
            className="relative overflow-hidden border-t border-b border-white/12 py-6 sm:py-7"
          >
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
                    <span id="sandbox-filename" className="font-mono-data text-[#A1A3AA]">
                      {activeSample.fileName}
                    </span>
                  </div>

                  <h4
                    id="sandbox-badge"
                    className="text-[1.25rem] sm:text-[1.45rem] font-bold text-[#F5F4F0] m-0 mb-1.5 tracking-[-0.02em]"
                  >
                    {activeSample.verdictTitle}
                  </h4>
                  <p id="sandbox-reason" className="text-[14.5px] leading-[1.6] text-[#A1A3AA] m-0">
                    {activeSample.reason}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-[13px] font-semibold text-[#A1A3AA] shrink-0">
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
