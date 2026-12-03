import React, { useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useSpring } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Film,
  QrCode,
  X,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';

interface ProductStorySectionProps {
  tier: PerformanceTier;
}

type BeatId = '01' | '02' | '03';

interface StoryBeat {
  id: BeatId;
  title: string;
  body: string;
}

const BEATS: StoryBeat[] = [
  {
    id: '01',
    title: 'Open & snap together',
    body: 'Open PinnPointt on any phone, laptop, or tablet. Scan the QR code or type the 6-character code—linked in one second, zero accounts.',
  },
  {
    id: '02',
    title: 'Drop huge files & chat live',
    body: 'Send 20 GB videos at full quality, share links, or chat back and forth in the exact same private room. Completely free.',
  },
  {
    id: '03',
    title: 'Close the tab, leave zero trace',
    body: 'Data travels straight from screen to screen—completely skipping cloud servers. Close the tab and everything vanishes.',
  },
];

export const ProductStorySection: React.FC<ProductStorySectionProps> = ({ tier }) => {
  const storyListRef = useRef<HTMLDivElement>(null);
  const lastClickAtRef = useRef<number>(0);
  const [activeBeat, setActiveBeat] = useState<BeatId>('01');
  const [copiedStoryLink, setCopiedStoryLink] = useState(false);

  const { scrollYProgress } = useScroll({
    target: storyListRef,
    offset: ['start 55%', 'end 55%'],
  });
  const smoothScroll = useSpring(scrollYProgress, { stiffness: 180, damping: 28 });

  useMotionValueEvent(smoothScroll, 'change', (progress) => {
    if (tier !== 'full') return;
    if (Date.now() - lastClickAtRef.current < 1000) return;
    if (progress <= 0 || progress >= 1) return;

    const next: BeatId = progress < 0.34 ? '01' : progress < 0.68 ? '02' : '03';
    setActiveBeat((prev) => (prev === next ? prev : next));
  });

  const handleSelectBeat = (id: BeatId) => {
    lastClickAtRef.current = Date.now();
    setActiveBeat(id);
  };

  const handleCopyStory = () => {
    navigator.clipboard?.writeText('https://pinnpointt.app/room/89X402').catch(() => {});
    setCopiedStoryLink(true);
    window.setTimeout(() => setCopiedStoryLink(false), 1400);
  };

  return (
    <section id="how-it-works" className="bg-[#F3EFE6] py-20 sm:py-28 border-b border-[#E5DFD3]">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <EditorialHeading
          as="h2"
          tier={tier}
          className="section-title text-[2.2rem] sm:text-[3.4rem] lg:text-[4rem] font-extrabold leading-[1.06] tracking-[-0.025em] text-[#111214] m-0 mb-12 sm:mb-16 max-w-4xl"
        >
          Three beats. Zero cloud.
        </EditorialHeading>

        <div ref={storyListRef} className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-start">
          {/* Left Column (5 cols): Interactive Scroll/Click Beats */}
          <div className="lg:col-span-5 flex flex-col divide-y divide-[#E1DACB] border-t border-b border-[#E1DACB]">
            {BEATS.map((beat) => {
              const isActive = activeBeat === beat.id;
              return (
                <button
                  key={beat.id}
                  type="button"
                  data-story-beat={beat.id}
                  onClick={() => handleSelectBeat(beat.id)}
                  className="story-beat-btn group text-left bg-transparent border-0 py-7 sm:py-8 px-0 cursor-pointer flex items-start gap-4 sm:gap-5 transition-opacity"
                >
                  <span
                    className={`font-mono-data text-[13px] font-semibold pt-1.5 shrink-0 transition-colors ${
                      isActive ? 'text-[#2546FF]' : 'text-[#565961]/60'
                    }`}
                  >
                    {beat.id}
                  </span>

                  <div className="flex-1 min-w-0">
                    <h3
                      className={`text-[1.25rem] sm:text-[1.4rem] font-bold m-0 mb-2 tracking-[-0.02em] transition-colors ${
                        isActive ? 'text-[#111214]' : 'text-[#565961] group-hover:text-[#111214]'
                      }`}
                    >
                      {beat.title}
                    </h3>
                    <p
                      className={`text-[15px] leading-[1.6] m-0 transition-colors ${
                        isActive ? 'text-[#565961]' : 'text-[#565961]/75'
                      }`}
                    >
                      {beat.body}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Column (7 cols): Scroll-Scrubbed Matte Pop Canvas */}
          <div className="lg:col-span-7 lg:sticky lg:top-28">
            <div className="bg-white rounded-[28px] p-6 sm:p-11 shadow-[0_24px_64px_-20px_rgba(17,18,20,0.1)] min-h-[360px] sm:min-h-[410px] flex flex-col justify-between overflow-hidden">
              <div className="flex items-center justify-between pb-4 border-b border-[#E8E6DF]">
                <span className="font-mono-data text-[12px] font-semibold text-[#565961]">
                  Beat {activeBeat} / 03
                </span>
                <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#111214]">
                  <span className="w-2 h-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                  <span>Direct Link Active</span>
                </div>
              </div>

              <div className="py-6 sm:py-9 flex-1 flex items-center justify-center">
                <AnimatePresence mode="wait">
                  {activeBeat === '01' && (
                    <motion.div
                      key="visual-01"
                      data-testid="story-visual-01"
                      initial={{ opacity: 0, y: 12, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -10, scale: 0.96 }}
                      transition={{ type: 'spring', stiffness: 280, damping: 24 }}
                      className="w-full flex flex-col sm:flex-row items-center justify-center gap-7 sm:gap-10"
                    >
                      {/* Clean Klein Cobalt & White QR Frame */}
                      <motion.div
                        initial={tier === 'full' ? { scale: 0.9, rotate: -3 } : undefined}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                        className="relative w-40 h-40 rounded-3xl bg-[#2546FF] p-4 flex items-center justify-center shadow-[0_20px_40px_-14px_rgba(37,70,255,0.4)]"
                      >
                        <div className="w-full h-full bg-white rounded-2xl flex items-center justify-center">
                          <QrCode size={78} strokeWidth={1.7} className="text-[#111214]" aria-hidden="true" />
                        </div>
                      </motion.div>

                      <div className="flex flex-col gap-3 max-w-[260px] w-full">
                        <div className="bg-[#F3EFE6] border border-[#E5DFD3] rounded-2xl px-4 py-3.5 flex items-center justify-between">
                          <span className="text-[12px] font-semibold text-[#565961]">Room Code</span>
                          <span className="font-mono-data text-[16px] font-bold text-[#111214] tracking-[0.06em]">
                            89X-402
                          </span>
                        </div>

                        <div className="bg-[#ECFDF5] border border-[#BBF7D0] rounded-2xl px-4 py-2.5 flex items-center gap-2 text-[13px] font-semibold text-[#15803D]">
                          <CheckCircle2 size={15} className="text-[#10B981] shrink-0" />
                          <span>Snapped locked in 0.8s</span>
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {activeBeat === '02' && (
                    <motion.div
                      key="visual-02"
                      data-testid="story-visual-02"
                      initial={{ opacity: 0, y: 12, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -10, scale: 0.98 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="w-full max-w-lg flex flex-col gap-4"
                    >
                      {/* Signal Coral 4K Transfer Bar */}
                      <div className="bg-[#F3EFE6] rounded-2xl p-4 flex items-center gap-3.5">
                        <div
                          className="w-12 h-12 rounded-xl shrink-0 bg-[#FF4757] flex items-center justify-center text-white"
                          aria-hidden="true"
                        >
                          <Film size={19} strokeWidth={2.2} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-[14px] mb-1.5">
                            <span className="font-bold text-[#111214] truncate">
                              Edit_Master_4K.mov
                            </span>
                            <span className="font-mono-data text-[12px] font-semibold text-[#FF4757] shrink-0">
                              20.0 GB
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-white overflow-hidden">
                            <motion.div
                              initial={{ width: '16%' }}
                              animate={{ width: '94%' }}
                              transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                              className="h-full rounded-full bg-[#FF4757]"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Popping Warm Butter Chat + Copy Link Chip */}
                      <div className="flex flex-col gap-2.5">
                        <div className="self-start bg-[#F1F5F9] rounded-2xl rounded-bl-sm px-4 py-2.5 text-[13.5px] font-medium text-[#111214]">
                          Video is streaming straight to your Downloads!
                        </div>
                        <div className="self-end bg-[#FFE66D] rounded-2xl rounded-br-sm px-4 py-2 flex items-center gap-2.5 text-[13px]">
                          <span className="font-mono-data font-medium text-[#111214] truncate max-w-[230px]">
                            pinnpointt.app/room/89X402
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyStory}
                            aria-label="Copy sample room link"
                            className="inline-flex items-center gap-1 bg-white rounded-lg px-2 py-0.5 text-[11px] font-semibold text-[#111214] border-0 cursor-pointer"
                          >
                            {copiedStoryLink ? (
                              <>
                                <Check size={11} className="text-[#10B981]" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy size={11} />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {activeBeat === '03' && (
                    <motion.div
                      key="visual-03"
                      data-testid="story-visual-03"
                      initial={{ opacity: 0, y: 12, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -10, scale: 0.98 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="w-full max-w-lg flex flex-col gap-5"
                    >
                      {/* Browser Tab Closing Visual -> Open Sand Dissolve */}
                      <motion.div
                        initial={{ opacity: 1, scale: 1 }}
                        animate={{ opacity: 0.65, scale: 0.96 }}
                        transition={{ duration: 0.7 }}
                        className="bg-[#F3EFE6] border border-[#E5DFD3] rounded-2xl overflow-hidden"
                      >
                        <div className="bg-[#E8E2D5] px-4 py-2 flex items-center justify-between">
                          <div className="inline-flex items-center gap-2 bg-white rounded-t-lg px-3 py-1 text-[12px] font-semibold text-[#111214]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#FF4757]" />
                            <span>Room 89X-402</span>
                            <X size={12} className="text-[#565961]" />
                          </div>
                          <span className="text-[11px] font-medium text-[#565961]">Tab closed</span>
                        </div>
                        <div className="p-5 text-center">
                          <div className="text-[14px] font-bold text-[#111214] mb-1">
                            Room wiped cleanly
                          </div>
                          <div className="text-[12.5px] text-[#565961]">
                            Dissolved into open memory—nothing left behind.
                          </div>
                        </div>
                      </motion.div>

                      <div className="border border-dashed border-[#E8E6DF] rounded-2xl p-4 flex items-center justify-between gap-3 bg-[#FAFAFA]">
                        <div className="flex items-center gap-2.5 opacity-60">
                          <CloudOff size={16} className="text-[#565961] shrink-0" />
                          <span className="text-[13px] font-semibold text-[#565961] line-through">
                            Cloud Servers
                          </span>
                        </div>
                        <span className="font-mono-data text-[11.5px] font-semibold text-[#565961] bg-white border border-[#E8E6DF] rounded-full px-3 py-1">
                          0 bytes stored
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-[#E8E6DF]">
                {BEATS.map((beat) => (
                  <button
                    key={beat.id}
                    type="button"
                    onClick={() => handleSelectBeat(beat.id)}
                    aria-label={`Show beat ${beat.id}`}
                    className={`h-1.5 rounded-full border-0 cursor-pointer transition-all duration-200 ${
                      activeBeat === beat.id
                        ? 'w-10 bg-[#2546FF]'
                        : 'w-4 bg-[#E8E6DF] hover:bg-[#C6C3BA]'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
