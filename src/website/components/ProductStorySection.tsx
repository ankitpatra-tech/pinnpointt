import React, { useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from 'framer-motion';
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
  targetProgress: number;
}

const BEATS: StoryBeat[] = [
  {
    id: '01',
    title: 'Open on both devices',
    body: 'Open PinnPointt in any browser on your phone and laptop. Point your camera at the QR code or type the short 6-letter room code. You are connected.',
    targetProgress: 0.12,
  },
  {
    id: '02',
    title: 'Share files and chat live',
    body: 'Chat back and forth, paste quick links, or drop 20 GB videos at full quality in the exact same private room.',
    targetProgress: 0.5,
  },
  {
    id: '03',
    title: 'Close the tab when you are done',
    body: 'Your files and messages move straight between your two screens and never touch a cloud storage server. When you close the tab, your room disappears completely.',
    targetProgress: 0.85,
  },
];

export const ProductStorySection: React.FC<ProductStorySectionProps> = ({ tier }) => {
  const stickyContainerRef = useRef<HTMLDivElement>(null);
  const lastClickAtRef = useRef<number>(0);
  const [activeBeat, setActiveBeat] = useState<BeatId>('01');
  const [railScale, setRailScale] = useState<number>(0.33);
  const [copiedStoryLink, setCopiedStoryLink] = useState(false);

  // Desktop sticky chapter scroll progression (min-h-[240vh])
  const { scrollYProgress } = useScroll({
    target: stickyContainerRef,
    offset: ['start start', 'end end'],
  });

  useMotionValueEvent(scrollYProgress, 'change', (progress) => {
    if (tier !== 'full') return;
    if (Date.now() - lastClickAtRef.current < 900) return;

    const clamped = Math.max(0.08, Math.min(1, progress));
    setRailScale(clamped);
    const next: BeatId = progress < 0.34 ? '01' : progress < 0.68 ? '02' : '03';
    setActiveBeat((prev) => (prev === next ? prev : next));
  });

  const handleSelectBeat = (beat: StoryBeat) => {
    lastClickAtRef.current = Date.now();
    setActiveBeat(beat.id);
    setRailScale(beat.id === '01' ? 0.33 : beat.id === '02' ? 0.66 : 1);

    if (tier === 'full' && stickyContainerRef.current) {
      const container = stickyContainerRef.current;
      const top = container.getBoundingClientRect().top + window.scrollY;
      const scrollable = Math.max(0, container.offsetHeight - window.innerHeight);
      window.scrollTo({
        top: top + scrollable * beat.targetProgress,
        behavior: 'smooth',
      });
    }
  };

  const handleCopyStory = () => {
    navigator.clipboard?.writeText('https://pinnpointt.app/room/89X402').catch(() => {});
    setCopiedStoryLink(true);
    window.setTimeout(() => setCopiedStoryLink(false), 1400);
  };

  const renderVisualStage = () => (
    <div className="bg-white dark:bg-[#1E2028] border border-[#E5DFD3] dark:border-white/10 rounded-[28px] p-6 sm:p-11 shadow-[0_24px_64px_-20px_rgba(17,18,20,0.1)] dark:shadow-[0_24px_64px_-20px_rgba(0,0,0,0.55)] min-h-[360px] sm:min-h-[430px] flex flex-col justify-between overflow-hidden">
      <div className="flex items-center justify-between pb-4 border-b border-[#E8E6DF] dark:border-white/10">
        <span className="font-mono-data text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA]">
          Step {activeBeat} / 03
        </span>
        <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0]">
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
              <motion.div
                initial={tier === 'full' ? { scale: 0.9, rotate: -3 } : undefined}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                className="relative w-40 h-40 rounded-3xl bg-[#2546FF] dark:bg-[#4B6BFF] p-4 flex items-center justify-center shadow-[0_20px_40px_-14px_rgba(37,70,255,0.4)]"
              >
                {tier === 'full' && (
                  <motion.span
                    aria-hidden="true"
                    animate={{ scale: [1, 1.09, 1], opacity: [0.4, 0, 0.4] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute inset-0 rounded-3xl border-2 border-[#2546FF] dark:border-[#4B6BFF]"
                  />
                )}
                <div className="relative z-10 w-full h-full bg-white rounded-2xl flex items-center justify-center">
                  <QrCode size={78} strokeWidth={1.7} className="text-[#111214]" aria-hidden="true" />
                </div>
              </motion.div>

              <div className="flex flex-col gap-3 max-w-[260px] w-full">
                <div className="bg-[#F3EFE6] dark:bg-[#15161A] border border-[#E5DFD3] dark:border-white/10 rounded-2xl px-4 py-3.5 flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA]">Room Code</span>
                  <span className="font-mono-data text-[16px] font-bold text-[#111214] dark:text-[#F5F4F0] tracking-[0.06em]">
                    89X-402
                  </span>
                </div>

                <div className="bg-[#ECFDF5] dark:bg-[#10B981]/15 border border-[#BBF7D0] dark:border-[#10B981]/30 rounded-2xl px-4 py-2.5 flex items-center gap-2 text-[13px] font-semibold text-[#15803D] dark:text-[#6EE7B7]">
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
              <div className="bg-[#F3EFE6] dark:bg-[#15161A] rounded-2xl p-4 flex items-center gap-3.5">
                <div
                  className="w-12 h-12 rounded-xl shrink-0 bg-[#FF4757] dark:bg-[#FF5464] flex items-center justify-center text-white"
                  aria-hidden="true"
                >
                  <Film size={19} strokeWidth={2.2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-[14px] mb-1.5">
                    <span className="font-bold text-[#111214] dark:text-[#F5F4F0] truncate">
                      Edit_Master_4K.mov
                    </span>
                    <span className="font-mono-data text-[12px] font-semibold text-[#FF4757] dark:text-[#FF5464] shrink-0">
                      20.0 GB
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white dark:bg-[#111214] overflow-hidden">
                    <motion.div
                      initial={{ width: '16%' }}
                      animate={{ width: '94%' }}
                      transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                      className="h-full rounded-full bg-[#FF4757] dark:bg-[#FF5464]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <div className="self-start inline-flex items-center gap-2 bg-[#F1F5F9] dark:bg-[#252833] rounded-2xl rounded-bl-sm px-4 py-2.5 text-[13.5px] font-medium text-[#111214] dark:text-[#F5F4F0]">
                  <span>Video is streaming straight to your Downloads!</span>
                  {tier === 'full' && (
                    <span className="inline-flex items-center gap-0.5 pl-1 opacity-70" aria-hidden="true">
                      <span className="w-1 h-1 rounded-full bg-current animate-bounce" />
                      <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:120ms]" />
                      <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:240ms]" />
                    </span>
                  )}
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
              <motion.div
                initial={{ opacity: 1, scale: 1 }}
                animate={{ opacity: 0.72, scale: 0.96 }}
                transition={{ duration: 0.6 }}
                className="bg-[#F3EFE6] dark:bg-[#15161A] border border-[#E5DFD3] dark:border-white/10 rounded-2xl overflow-hidden"
              >
                <div className="bg-[#E8E2D5] dark:bg-[#23252C] px-4 py-2 flex items-center justify-between">
                  <div className="inline-flex items-center gap-2 bg-white dark:bg-[#141519] rounded-t-lg px-3 py-1 text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#FF4757]" />
                    <span>Room 89X-402</span>
                    <X size={12} className="text-[#52555C] dark:text-[#A1A3AA]" />
                  </div>
                  <span className="text-[11px] font-medium text-[#52555C] dark:text-[#A1A3AA]">Tab closed</span>
                </div>
                <div className="p-5 text-center">
                  <div className="text-[14px] font-bold text-[#111214] dark:text-[#F5F4F0] mb-1">
                    Room wiped cleanly
                  </div>
                  <div className="text-[12.5px] text-[#52555C] dark:text-[#A1A3AA]">
                    Dissolved into open memory, nothing left behind.
                  </div>
                </div>
              </motion.div>

              <div className="border border-dashed border-[#E8E6DF] dark:border-white/15 rounded-2xl p-4 flex items-center justify-between gap-3 bg-[#FAFAFA] dark:bg-[#15161A]">
                <div className="flex items-center gap-2.5 opacity-70">
                  <CloudOff size={16} className="text-[#52555C] dark:text-[#A1A3AA] shrink-0" />
                  <span className="text-[13px] font-semibold text-[#52555C] dark:text-[#A1A3AA] line-through">
                    Cloud Servers
                  </span>
                </div>
                <span className="font-mono-data text-[11.5px] font-semibold text-[#52555C] dark:text-[#A1A3AA] bg-white dark:bg-[#1E2028] border border-[#E8E6DF] dark:border-white/10 rounded-full px-3 py-1">
                  0 bytes stored
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-2 pt-3 border-t border-[#E8E6DF] dark:border-white/10">
        {BEATS.map((beat) => (
          <button
            key={beat.id}
            type="button"
            onClick={() => handleSelectBeat(beat)}
            aria-label={`Show step ${beat.id}`}
            className={`h-1.5 rounded-full border-0 cursor-pointer transition-all duration-200 ${
              activeBeat === beat.id
                ? 'w-10 bg-[#2546FF] dark:bg-[#4B6BFF]'
                : 'w-4 bg-[#E8E6DF] dark:bg-white/15 hover:bg-[#C6C3BA]'
            }`}
          />
        ))}
      </div>
    </div>
  );

  return (
    <section id="how-it-works" className="bg-[#F3EFE6] dark:bg-[#15161A] border-b border-[#E5DFD3] dark:border-white/10">
      {/* Desktop ('full') Tightened Sticky Scroll Chapter */}
      {tier === 'full' ? (
        <div
          ref={stickyContainerRef}
          data-testid="sticky-story-chapter"
          className="hidden lg:block relative min-h-[155vh]"
        >
          <div className="sticky top-0 h-screen flex flex-col justify-center max-w-[1400px] w-[92vw] mx-auto py-10">
            <div className="flex items-end justify-between gap-8 mb-7">
              <div className="max-w-3xl">
                <EditorialHeading
                  as="h2"
                  tier={tier}
                  className="section-title text-[3rem] xl:text-[3.65rem] font-extrabold leading-[1.08] tracking-[-0.02em] text-[#111214] dark:text-[#F5F4F0] m-0 mb-3"
                >
                  Why this exists. And how you use it.
                </EditorialHeading>
                <p className="text-[16px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0">
                  Sending a photo or video to the device sitting right next to you should not take five minutes or require uploading to someone else's server. Here is how simple it actually is.
                </p>
              </div>

              <div className="hidden xl:flex items-center gap-2 shrink-0 pb-1">
                {['📱 Scan code', '💬 Chat + drop files', '🧹 Clears on exit'].map((chip) => (
                  <span
                    key={chip}
                    className="inline-flex items-center bg-white/80 dark:bg-[#1E2028] border border-[#E1DACB] dark:border-white/10 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] whitespace-nowrap"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>

            {/* Animated Progress Rail */}
            <div className="h-[2px] w-full bg-[#E1DACB] dark:bg-white/10 mb-10 overflow-hidden" aria-hidden="true">
              <motion.div
                className="h-full bg-[#2546FF] dark:bg-[#4B6BFF] origin-left"
                animate={{ scaleX: railScale }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
              />
            </div>

            <div className="grid grid-cols-12 gap-14 items-center">
              <div className="col-span-5 flex flex-col divide-y divide-[#E1DACB] dark:divide-white/10 border-t border-b border-[#E1DACB] dark:border-white/10">
                {BEATS.map((beat) => {
                  const isActive = activeBeat === beat.id;
                  return (
                    <button
                      key={beat.id}
                      type="button"
                      data-story-beat={beat.id}
                      onClick={() => handleSelectBeat(beat)}
                      className="story-beat-btn group text-left bg-transparent border-0 py-6 px-0 cursor-pointer flex items-start gap-5 transition-opacity"
                    >
                      <span
                        className={`font-mono-data text-[13px] font-semibold pt-1.5 shrink-0 transition-colors ${
                          isActive
                            ? 'text-[#2546FF] dark:text-[#4B6BFF]'
                            : 'text-[#52555C]/60 dark:text-[#A1A3AA]/50'
                        }`}
                      >
                        {beat.id}
                      </span>

                      <div className="flex-1 min-w-0">
                        <h3
                          className={`text-[1.35rem] font-bold m-0 mb-1.5 tracking-[-0.02em] transition-colors ${
                            isActive
                              ? 'text-[#111214] dark:text-[#F5F4F0]'
                              : 'text-[#52555C] dark:text-[#A1A3AA] group-hover:text-[#111214] dark:group-hover:text-white'
                          }`}
                        >
                          {beat.title}
                        </h3>
                        <p
                          className={`text-[15px] leading-[1.6] m-0 transition-colors ${
                            isActive
                              ? 'text-[#52555C] dark:text-[#A1A3AA]'
                              : 'text-[#52555C]/70 dark:text-[#A1A3AA]/60'
                          }`}
                        >
                          {beat.body}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="col-span-7">{renderVisualStage()}</div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mobile & Lite Clean Natural Vertical Stack */}
      <div className={tier === 'full' ? 'lg:hidden py-16' : 'py-16 sm:py-24'}>
        <div className="max-w-[1400px] w-[92vw] mx-auto">
          <div className="mb-8 max-w-3xl">
            <EditorialHeading
              as="h2"
              tier={tier}
              className="section-title text-[2.1rem] sm:text-[2.9rem] font-extrabold leading-[1.1] tracking-[-0.02em] text-[#111214] dark:text-[#F5F4F0] m-0 mb-3"
            >
              Why this exists. And how you use it.
            </EditorialHeading>
            <p className="text-[15.5px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0">
              Sending a photo or video to the device sitting right next to you should not take five minutes or require uploading to someone else's server. Here is how simple it actually is.
            </p>
          </div>

          <div className="flex flex-col divide-y divide-[#E1DACB] dark:divide-white/10 border-t border-b border-[#E1DACB] dark:border-white/10 mb-8">
            {BEATS.map((beat) => {
              const isActive = activeBeat === beat.id;
              return (
                <button
                  key={beat.id}
                  type="button"
                  data-story-beat={beat.id}
                  onClick={() => handleSelectBeat(beat)}
                  className="story-beat-btn text-left bg-transparent border-0 py-6 px-0 cursor-pointer flex items-start gap-4"
                >
                  <span
                    className={`font-mono-data text-[13px] font-semibold pt-1 shrink-0 ${
                      isActive
                        ? 'text-[#2546FF] dark:text-[#4B6BFF]'
                        : 'text-[#52555C]/60 dark:text-[#A1A3AA]/50'
                    }`}
                  >
                    {beat.id}
                  </span>
                  <div className="flex-1 min-w-0">
                    <h3
                      className={`text-[1.25rem] font-bold m-0 mb-1.5 ${
                        isActive
                          ? 'text-[#111214] dark:text-[#F5F4F0]'
                          : 'text-[#52555C] dark:text-[#A1A3AA]'
                      }`}
                    >
                      {beat.title}
                    </h3>
                    <p className="text-[14.5px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0">
                      {beat.body}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {renderVisualStage()}
        </div>
      </div>
    </section>
  );
};
