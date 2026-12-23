import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView } from 'framer-motion';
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
    dotColor: '#22A06B',
    statusLabel: 'Integrity verified',
    status: 'safe',
    verdictTitle: 'No extension warning',
    reason:
      'Standard PDF document sent directly between your devices with zero cloud stops and checked byte-for-byte before saving.',
  },
  {
    id: 'double-ext',
    fileName: 'Invoice_Receipt.pdf.exe',
    size: '1.4 MB',
    dotColor: '#C94A4A',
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
    dotColor: '#22A06B',
    statusLabel: 'Integrity verified',
    status: 'safe',
    verdictTitle: 'No extension warning',
    reason:
      'Large archive streamed and verified piece by piece right inside your browser before saving to your device.',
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
  if (id === 'double-ext') return <FileWarning size={17} strokeWidth={1.9} className="text-[#C94A4A]" />;
  if (id === 'archive') return <FileArchive size={17} strokeWidth={1.9} className="text-[#D1D5DB]" />;
  if (id === 'script') return <FileCode2 size={17} strokeWidth={1.9} className="text-[#A1A1AA]" />;
  return <FileText size={17} strokeWidth={1.9} className="text-[#D1D5DB]" />;
}

interface FileInspectionCardProps {
  sample: SafetySample;
  isActive: boolean;
  tier: PerformanceTier;
  onSelect: () => void;
}

const FileInspectionCard: React.FC<FileInspectionCardProps> = ({
  sample,
  isActive,
  tier,
  onSelect,
}) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, sheenX: 50, sheenY: 50, active: false });

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (tier !== 'full') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - ny) * 8,
      ry: (nx - 0.5) * 8,
      sheenX: nx * 100,
      sheenY: ny * 100,
      active: true,
    });
  };

  const handleLeave = () => {
    setTilt({ rx: 0, ry: 0, sheenX: 50, sheenY: 50, active: false });
  };

  return (
    <motion.button
      type="button"
      data-sample={sample.id}
      aria-pressed={isActive}
      onClick={onSelect}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      animate={
        tier === 'full'
          ? { rotateX: tilt.rx, rotateY: tilt.ry }
          : undefined
      }
      whileTap={{ scale: 0.96 }}
      transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
      style={tier === 'full' ? { transformPerspective: 800 } : undefined}
      className={`sandbox-btn relative overflow-hidden text-start rounded-2xl p-4 sm:p-5 border transition-colors duration-150 cursor-pointer flex flex-col justify-between gap-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
        isActive
          ? 'active bg-[#1D1F25] border-white/45 text-white'
          : 'bg-white/[0.03] border-white/10 text-[#A1A3AA] hover:border-white/30 hover:text-white'
      }`}
    >
      {tier === 'full' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: tilt.active ? 1 : 0,
            background: `radial-gradient(200px circle at ${tilt.sheenX}% ${tilt.sheenY}%, rgba(255, 255, 255, 0.11), transparent 70%)`,
          }}
        />
      )}
      <div className="relative z-10 flex items-center justify-between">
        <SampleIcon id={sample.id} />
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: sample.dotColor }}
          aria-hidden="true"
        />
      </div>
      <div className="relative z-10 min-w-0">
        <div className="sandbox-btn-text text-[13.5px] font-semibold text-white truncate mb-1">
          {sample.fileName}
        </div>
        <div className="font-mono-data text-[12px] text-[#A1A3AA]">{sample.size}</div>
      </div>
    </motion.button>
  );
};

export const SafetySection: React.FC<SafetySectionProps> = ({ tier }) => {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const isInView = useInView(sectionRef, { amount: 0.1 });
  const [lensPct, setLensPct] = useState(50);
  const [userInteractedLens, setUserInteractedLens] = useState(false);
  const [mobileEncrypted, setMobileEncrypted] = useState(true);

  const [selectedId, setSelectedId] = useState<SampleId>('clean');
  const [isScanning, setIsScanning] = useState(false);
  const [scanRunId, setScanRunId] = useState(0);

  const activeSample = SAMPLES.find((s) => s.id === selectedId) ?? SAMPLES[0];

  useEffect(() => {
    if (tier !== 'full' || userInteractedLens || !isInView) return;
    let frame = 0;
    const id = window.setInterval(() => {
      frame += 0.05;
      setLensPct(50 + Math.sin(frame) * 14);
    }, 45);
    return () => window.clearInterval(id);
  }, [tier, userInteractedLens, isInView]);

  const handleTrackMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tier !== 'full' || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
    const clamped = Math.max(20, Math.min(80, rawPct));
    setUserInteractedLens(true);
    setLensPct(clamped);
  };

  const handleTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setUserInteractedLens(true);
      setLensPct((p) => Math.max(20, p - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setUserInteractedLens(true);
      setLensPct((p) => Math.min(80, p + 5));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setUserInteractedLens(true);
      setLensPct(20);
    } else if (e.key === 'End') {
      e.preventDefault();
      setUserInteractedLens(true);
      setLensPct(80);
    }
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
      ref={sectionRef}
      id="safety"
      className="bg-[#111214] dark:bg-[#08090B] dark:border-y dark:border-white/10 text-[#F5F4F0] py-20 sm:py-28"
    >
      <div className="max-w-[1520px] w-[94vw] mx-auto">
        <div className="max-w-3xl mb-14">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.2rem] sm:text-[3.4rem] font-black text-[#F5F4F0] m-0 mb-4 tracking-[-0.02em] leading-[1.08]"
          >
            Built for privacy because it is your data, not ours.
          </EditorialHeading>
          <p className="text-[16px] leading-[1.65] text-[#A1A3AA] m-0 max-w-2xl">
            Your files and messages stream directly from your device to theirs, scrambled the whole way. Slide the lens below to see what the internet sees versus what you and your friend actually unlock.
          </p>
        </div>

        {/* PART A: Dual-Layer Interactive X-Ray Privacy Lens */}
        <div id="xray-privacy-stage" className="mb-16">
          <div className="flex items-center justify-between text-[12px] font-medium text-[#A1A3AA] mb-4">
            <span>Your device</span>
            <button
              type="button"
              data-testid="mobile-lens-toggle"
              onClick={() => setMobileEncrypted((v) => !v)}
              className={`${
                tier === 'full' ? 'lg:hidden' : ''
              } inline-flex items-center gap-1.5 bg-white/8 border border-white/15 rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-white cursor-pointer`}
            >
              <SlidersHorizontal size={12} aria-hidden="true" />
              <span>{mobileEncrypted ? 'Show readable stream' : 'Toggle Encrypted View'}</span>
            </button>
            {tier === 'full' && (
              <span className="hidden lg:inline text-[#A1A3AA]">
                Hover or drag lens left and right
              </span>
            )}
            <span>Their device</span>
          </div>

          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="Encryption privacy lens position"
            aria-valuemin={20}
            aria-valuemax={80}
            aria-valuenow={Math.round(lensPct)}
            onPointerMove={handleTrackMove}
            onKeyDown={handleTrackKeyDown}
            data-testid="xray-track"
            className="relative py-12 border-t border-b border-white/12 select-none overflow-hidden cursor-ew-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
          >
            {/* Horizontal flow axis */}
            <div
              className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[1px] bg-white/10"
              aria-hidden="true"
            />

            {/* Bottom Layer (100% Width): Vivid Multi-Color Consumer Media & Chat */}
            <div className="relative z-0 grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-8 items-center px-2 sm:px-6">
              <div className="h-[74px] flex items-center gap-3.5 bg-[#1B1D22] border border-white/10 rounded-2xl px-4">
                <div
                  className="w-11 h-11 rounded-xl shrink-0 bg-gradient-to-br from-[#2546FF] via-[#3B82F6] to-[#38BDF8]"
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
                  className="w-11 h-11 rounded-xl shrink-0 bg-[#FF3B6B] flex items-center justify-center text-white"
                  aria-hidden="true"
                >
                  <Film size={18} strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-white truncate">Vacation_4K.mp4</div>
                  <div className="font-mono-data text-[11.5px] text-[#FF4F7B] font-semibold">1.8 GB</div>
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
          <div className="max-w-2xl mb-7 flex items-start gap-4">
            <motion.div
              data-testid="safety-radar-scanner"
              aria-hidden="true"
              animate={
                tier !== 'full' || !isInView
                  ? undefined
                  : activeSample.id === 'double-ext'
                    ? { x: [0, -4, 4, -3, 3, 0] }
                    : { scale: [1, 1.05, 1] }
              }
              transition={
                activeSample.id === 'double-ext'
                  ? { duration: 0.45, repeat: Infinity, repeatDelay: 2.1 }
                  : { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
              }
              className={`w-12 h-12 rounded-2xl shrink-0 border flex items-center justify-center ${
                activeSample.status === 'danger'
                  ? 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]'
                  : activeSample.status === 'safe'
                    ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                    : 'bg-white/10 border-white/20 text-[#FFE66D]'
              }`}
            >
              <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
                <circle cx="13" cy="13" r="10" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.4" />
                <motion.circle
                  cx="13"
                  cy="13"
                  r="6"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeDasharray="10 6"
                  animate={tier === 'full' && isInView ? { rotate: 360 } : undefined}
                  transition={{ duration: 4.5, repeat: Infinity, ease: 'linear' }}
                  style={{ originX: '13px', originY: '13px' }}
                />
                {activeSample.status === 'danger' ? (
                  <path
                    d="M10.5 10.5L15.5 15.5M15.5 10.5L10.5 15.5"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ) : (
                  <motion.circle
                    cx="13"
                    cy="13"
                    r="2.4"
                    fill="currentColor"
                    animate={tier === 'full' && isInView ? { scaleY: [1, 1, 0.15, 1, 1] } : undefined}
                    transition={{ duration: 3.2, repeat: Infinity, times: [0, 0.72, 0.78, 0.84, 1] }}
                    style={{ originX: '13px', originY: '13px' }}
                  />
                )}
              </svg>
            </motion.div>

            <div className="min-w-0">
              <h3 className="text-[1.45rem] sm:text-[1.75rem] leading-tight font-bold text-[#F5F4F0] m-0 mb-2 tracking-[-0.015em]">
                Checking files before you save.
              </h3>
              <p className="text-[14.5px] text-[#A1A3AA] m-0">
                If someone sends you a file with a disguised extension or suspicious script, your browser checks it locally and warns you before you save it.
              </p>
            </div>
          </div>

          <div className="sandbox-buttons grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5 mb-6">
            {SAMPLES.map((sample) => (
              <FileInspectionCard
                key={sample.id}
                sample={sample}
                isActive={sample.id === selectedId}
                tier={tier}
                onSelect={() => handleSelectFile(sample.id)}
              />
            ))}
          </div>

          <div
            id="sandbox-output"
            aria-live="polite"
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
                initial={tier === 'full' ? { opacity: 0, y: 4 } : { opacity: 0 }}
                animate={{ opacity: 1, y: 0 }}
                exit={tier === 'full' ? { opacity: 0, y: -4 } : { opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-5"
              >
                <div className="max-w-2xl">
                  <div className="inline-flex items-center gap-2.5 text-[13px] font-semibold text-[#D1D5DB] mb-2">
                    {activeSample.status === 'safe' && (
                      <CheckCircle2 size={15} className="text-[#22A06B]" aria-hidden="true" />
                    )}
                    {activeSample.status === 'danger' && (
                      <AlertTriangle size={15} className="text-[#C94A4A]" aria-hidden="true" />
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
