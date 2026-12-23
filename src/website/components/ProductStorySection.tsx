import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Film,
  MessageSquare,
  MousePointer2,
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
    title: 'Open on both devices',
    body: 'Open PinnPointt in any browser on your phone and laptop. Point your camera at the QR code or type the short 6-character room code. You are connected.',
  },
  {
    id: '02',
    title: 'Share files and chat live',
    body: 'Chat back and forth, paste quick links, or drop 20 GB videos at full quality in the exact same private room.',
  },
  {
    id: '03',
    title: 'Close the tab when you are done',
    body: 'Your files and messages move straight between your two screens and never touch a cloud storage server. When you close the tab, your room disappears completely.',
  },
];

export const ProductStorySection: React.FC<ProductStorySectionProps> = ({ tier }) => {
  const reduceMotion = useReducedMotion();
  const [activeBeat, setActiveBeat] = useState<BeatId>('01');
  const [pausedAuto, setPausedAuto] = useState(false);
  const [copiedStoryLink, setCopiedStoryLink] = useState(false);

  useEffect(() => {
    if (pausedAuto || tier !== 'full' || reduceMotion) return;
    const id = window.setInterval(() => {
      setActiveBeat((prev) => (prev === '01' ? '02' : prev === '02' ? '03' : '01'));
    }, 5000);
    return () => window.clearInterval(id);
  }, [pausedAuto, tier, reduceMotion]);

  const handleSelectBeat = (beat: StoryBeat) => {
    setPausedAuto(true);
    setActiveBeat(beat.id);
  };

  const handleCopyStory = () => {
    setCopiedStoryLink(true);
    window.setTimeout(() => setCopiedStoryLink(false), 1400);
  };

  const activeIndex = BEATS.findIndex((b) => b.id === activeBeat);
  const progressPct = ((activeIndex + 1) / BEATS.length) * 100;

  return (
    <section
      id="how-it-works"
      data-testid="sticky-story-chapter"
      className="bg-[#F3EFE6] dark:bg-[#15171C] py-20 sm:py-24 border-b border-[#E5DFD3] dark:border-white/10"
    >
      <div className="w-[94vw] max-w-[1520px] mx-auto">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10 sm:mb-12">
          <div className="max-w-3xl">
            <EditorialHeading
              as="h2"
              tier={tier}
              className="section-title text-[2.2rem] sm:text-[3.2rem] font-black leading-[1.08] tracking-[-0.02em] text-[#111214] dark:text-[#F5F4F0] m-0 mb-3"
            >
              Why this exists. And how you use it.
            </EditorialHeading>
            <p className="text-[16px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0">
              Sending a photo or video to the device sitting right next to you should not take five minutes or require uploading to someone else's server. Here is how simple it actually is.
            </p>
          </div>

          <div className="hidden lg:flex items-center gap-2 shrink-0 pb-1">
            {[
              { icon: <QrCode size={13} className="text-[#4E6BBE] dark:text-[#8CA4F7]" />, text: 'Scan code' },
              { icon: <MessageSquare size={13} className="text-[#C95A7D] dark:text-[#EB8CA9]" />, text: 'Chat + drop files' },
              { icon: <X size={13} className="text-[#D95C2B] dark:text-[#F07A48]" />, text: 'Clears on exit' },
            ].map((chip) => (
              <span
                key={chip.text}
                className="inline-flex items-center gap-1.5 bg-white/75 dark:bg-[#1E2028]/80 backdrop-blur-md border border-[#E1DACB] dark:border-white/10 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] whitespace-nowrap"
              >
                {chip.icon}
                <span>{chip.text}</span>
              </span>
            ))}
          </div>
        </div>

        <div
          onMouseEnter={() => setPausedAuto(true)}
          onMouseLeave={() => setPausedAuto(false)}
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center"
        >
          {/* Left Column */}
          <div className="lg:col-span-5 relative flex flex-col divide-y divide-[#E1DACB] dark:divide-white/10 border-t border-b border-[#E1DACB] dark:border-white/10 ps-4">
            <div
              className="absolute start-0 top-0 bottom-0 w-[2px] bg-[#E1DACB] dark:bg-white/10 overflow-hidden"
              aria-hidden="true"
            >
              <motion.div
                className="w-full origin-top"
                animate={{
                  height: `${progressPct}%`,
                  backgroundColor:
                    activeBeat === '01' ? '#2546FF' : activeBeat === '02' ? '#FF3B6B' : '#FF4F00',
                }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>

            {BEATS.map((beat) => {
              const isActive = activeBeat === beat.id;
              const numColor =
                beat.id === '01'
                  ? 'text-[#2546FF] dark:text-[#4B6BFF]'
                  : beat.id === '02'
                    ? 'text-[#FF3B6B] dark:text-[#FF4F7B]'
                    : 'text-[#FF4F00] dark:text-[#FF5E1A]';
              return (
                <button
                  key={beat.id}
                  type="button"
                  data-story-beat={beat.id}
                  onClick={() => handleSelectBeat(beat)}
                  className="story-beat-btn group text-start bg-transparent border-0 py-5 sm:py-6 px-0 cursor-pointer flex items-start gap-4 transition-opacity"
                >
                  <span
                    className={`font-mono-data text-[13px] font-semibold pt-1.5 shrink-0 transition-colors ${
                      isActive ? numColor : 'text-[#52555C]/60 dark:text-[#A1A3AA]/50'
                    }`}
                  >
                    {beat.id}
                  </span>

                  <div className="flex-1 min-w-0">
                    <h3
                      className={`text-[1.25rem] sm:text-[1.35rem] font-bold m-0 mb-1.5 tracking-[-0.015em] transition-colors ${
                        isActive
                          ? 'text-[#111214] dark:text-[#F5F4F0]'
                          : 'text-[#52555C] dark:text-[#A1A3AA] group-hover:text-[#111214] dark:group-hover:text-white'
                      }`}
                    >
                      {beat.title}
                    </h3>
                    <p
                      className={`text-[14.5px] sm:text-[15px] leading-[1.6] m-0 transition-colors ${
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

          {/* Right Column: 3D Perspective Morph + Custom Mini-Scenes */}
          <div style={tier === 'full' ? { perspective: 1200 } : undefined} className="lg:col-span-7">
            <div className="bg-white dark:bg-[#1C1E25] border border-[#E5DFD3] dark:border-white/10 rounded-[28px] p-6 sm:p-10 shadow-[0_24px_64px_-20px_rgba(17,18,20,0.1)] dark:shadow-[0_24px_64px_-20px_rgba(0,0,0,0.55)] min-h-[340px] sm:min-h-[400px] flex flex-col justify-between overflow-hidden">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#52555C] dark:text-[#A1A3AA] pb-4 border-b border-[#E8E6DF] dark:border-white/10">
                <span className="font-mono-data">Step {activeBeat} / 03</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#111214] dark:text-[#F5F4F0]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" aria-hidden="true" />
                  Direct Link Active
                </span>
              </div>

              <div className="flex-1 flex items-center justify-center py-6">
                <AnimatePresence mode="wait">
                  {activeBeat === '01' && (
                    <motion.div
                      key="visual-01"
                      data-testid="story-visual-01"
                      initial={tier === 'full' ? { opacity: 0, rotateY: -8, scale: 0.96 } : { opacity: 0 }}
                      animate={{ opacity: 1, rotateY: 0, scale: 1 }}
                      exit={tier === 'full' ? { opacity: 0, rotateY: 8, scale: 0.96 } : { opacity: 0 }}
                      transition={
                        tier === 'full'
                          ? { type: 'spring', duration: 0.3, bounce: 0 }
                          : { duration: 0.16 }
                      }
                      className="w-full flex flex-col sm:flex-row items-center justify-center gap-7 sm:gap-10"
                    >
                      <motion.div
                        initial={tier === 'full' ? { scale: 0.96, rotate: -2 } : undefined}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
                        className="relative w-40 h-40 rounded-[32px] bg-[#4E6BBE]/85 dark:bg-[#4E6BBE]/60 backdrop-blur-xl border border-white/25 p-4 flex items-center justify-center shadow-[0_20px_40px_-16px_rgba(78,107,190,0.32)] overflow-hidden"
                      >
                        <div className="relative z-10 w-full h-full bg-white rounded-2xl flex items-center justify-center overflow-hidden">
                          <QrCode size={78} strokeWidth={1.7} className="text-[#111214]" aria-hidden="true" />
                          {/* Animated Scanning Laser Bar */}
                          {tier === 'full' && (
                            <motion.div
                              aria-hidden="true"
                              animate={{ y: [-48, 48, -48] }}
                              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                              className="absolute inset-x-2 h-[3px] rounded-full bg-[#C95A7D] shadow-[0_0_8px_#C95A7D]"
                            />
                          )}
                        </div>
                      </motion.div>

                      <div className="flex flex-col gap-3 max-w-[260px] w-full">
                        <div className="bg-[#FAF9F5] dark:bg-[#15171C] border border-[#E5DFD3] dark:border-white/10 rounded-2xl px-4 py-3.5 flex items-center justify-between">
                          <span className="text-[12px] font-semibold text-[#52555C] dark:text-[#A1A3AA]">Room Code</span>
                          <span className="font-mono-data text-[16px] font-bold text-[#111214] dark:text-[#F5F4F0] tracking-[0.06em]">
                            89X-402
                          </span>
                        </div>

                        <motion.div
                          animate={tier === 'full' ? { scale: [1, 1.03, 1] } : undefined}
                          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                          className="bg-[#ECFDF5] dark:bg-[#10B981]/15 border border-[#A7F3D0] dark:border-[#10B981]/30 rounded-2xl px-4 py-2.5 flex items-center gap-2 text-[13px] font-semibold text-[#059669] dark:text-[#34D399]"
                        >
                          <CheckCircle2 size={15} className="text-[#10B981] shrink-0" />
                          <span>Snapped locked in 0.8s</span>
                        </motion.div>
                      </div>
                    </motion.div>
                  )}

                  {activeBeat === '02' && (
                    <motion.div
                      key="visual-02"
                      data-testid="story-visual-02"
                      initial={tier === 'full' ? { opacity: 0, rotateY: -8, scale: 0.96 } : { opacity: 0 }}
                      animate={{ opacity: 1, rotateY: 0, scale: 1 }}
                      exit={tier === 'full' ? { opacity: 0, rotateY: 8, scale: 0.96 } : { opacity: 0 }}
                      transition={
                        tier === 'full'
                          ? { type: 'spring', duration: 0.3, bounce: 0 }
                          : { duration: 0.16 }
                      }
                      className="w-full max-w-lg flex flex-col gap-4"
                    >
                      <div className="bg-[#FAF9F5] dark:bg-[#15171C] rounded-2xl p-4 flex items-center gap-3.5 relative overflow-hidden">
                        <div
                          className="w-12 h-12 rounded-xl shrink-0 bg-[#FF3B6B] dark:bg-[#FF4F7B] flex items-center justify-center text-white"
                          aria-hidden="true"
                        >
                          <Film size={19} strokeWidth={2.2} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-[14px] mb-1.5">
                            <span className="font-bold text-[#111214] dark:text-[#F5F4F0] truncate">
                              Edit_Master_4K.mov
                            </span>
                            <span className="font-mono-data text-[12px] font-semibold text-[#FF3B6B] dark:text-[#FF4F7B] shrink-0">
                              20.0 GB
                            </span>
                          </div>
                          <div className="relative h-2 rounded-full bg-white dark:bg-[#111214] overflow-hidden">
                            <motion.div
                              initial={{ width: '16%' }}
                              animate={{ width: '94%' }}
                              transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                              className="h-full rounded-full bg-[#FF3B6B] dark:bg-[#FF4F7B]"
                            />
                            {tier === 'full' && (
                              <motion.span
                                aria-hidden="true"
                                animate={{ x: ['-10%', '380%'] }}
                                transition={{ duration: 1.4, repeat: Infinity, ease: 'linear' }}
                                className="absolute top-0 bottom-0 w-10 bg-white/45 rounded-full"
                              />
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2.5">
                        <div className="self-start inline-flex items-center gap-2 bg-[#F3F2EE] dark:bg-[#252833] rounded-2xl rounded-bl-sm px-4 py-2.5 text-[13.5px] font-medium text-[#111214] dark:text-[#F5F4F0]">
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
                            pinnpointt.app/app?room=89X402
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
                      initial={tier === 'full' ? { opacity: 0, rotateY: -8, scale: 0.96 } : { opacity: 0 }}
                      animate={{ opacity: 1, rotateY: 0, scale: 1 }}
                      exit={tier === 'full' ? { opacity: 0, rotateY: 8, scale: 0.96 } : { opacity: 0 }}
                      transition={
                        tier === 'full'
                          ? { type: 'spring', duration: 0.3, bounce: 0 }
                          : { duration: 0.16 }
                      }
                      className="w-full max-w-lg flex flex-col gap-5"
                    >
                      {/* Looping "Tab Poof" Mini-GIF */}
                      <div
                        data-testid="gif-tab-poof"
                        className="relative bg-[#FAF9F5] dark:bg-[#15171C] border border-[#E5DFD3] dark:border-white/10 rounded-2xl overflow-hidden p-4"
                      >
                        <div className="relative flex items-center justify-between bg-[#E8E2D5] dark:bg-[#23252C] rounded-xl px-3 py-2 mb-4">
                          <motion.div
                            animate={
                              tier === 'full'
                                ? { scaleX: [1, 1, 0.25, 0.25, 1], opacity: [1, 1, 0.35, 0.35, 1] }
                                : undefined
                            }
                            transition={{ duration: 3.2, repeat: Infinity, times: [0, 0.35, 0.55, 0.85, 1] }}
                            className="inline-flex items-center gap-2 bg-white dark:bg-[#141519] rounded-lg px-3 py-1.5 text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] origin-left"
                          >
                            <span className="w-2 h-2 rounded-full bg-[#FF4F00]" />
                            <span>Room 89X-402</span>
                            <span className="w-4 h-4 rounded-full bg-[#EF4444] text-white inline-flex items-center justify-center">
                              <X size={10} />
                            </span>
                          </motion.div>

                          {tier === 'full' && (
                            <motion.div
                              aria-hidden="true"
                              animate={{ x: [24, -8, -8, 24], y: [10, -2, 0, 10] }}
                              transition={{ duration: 3.2, repeat: Infinity }}
                              className="text-[#111214] dark:text-white pointer-events-none"
                            >
                              <MousePointer2 size={16} />
                            </motion.div>
                          )}
                        </div>

                        {tier === 'full' && (
                          <div className="flex justify-center gap-3 mb-2" aria-hidden="true">
                            {['#FFE66D', '#FF3B6B', '#2546FF', '#FF4F00'].map((col, idx) => (
                              <motion.span
                                key={col}
                                style={{ backgroundColor: col }}
                                animate={{ y: [0, -8, 0], scale: [0.6, 1.2, 0.6], opacity: [0.3, 1, 0.3] }}
                                transition={{ duration: 1.6, repeat: Infinity, delay: idx * 0.16 }}
                                className="w-2.5 h-2.5 rounded-full"
                              />
                            ))}
                          </div>
                        )}

                        <div className="text-center">
                          <div className="text-[14px] font-bold text-[#111214] dark:text-[#F5F4F0] mb-1">
                            Poof. 0 bytes left.
                          </div>
                          <div className="text-[12.5px] text-[#52555C] dark:text-[#A1A3AA]">
                            Room wiped cleanly into open memory when the tab closes.
                          </div>
                        </div>
                      </div>

                      <div className="border border-dashed border-[#DFDBD2] dark:border-white/15 rounded-2xl p-4 flex items-center justify-between gap-3 bg-[#FAFAFA] dark:bg-[#15171C]">
                        <div className="flex items-center gap-2.5 opacity-70">
                          <CloudOff size={16} className="text-[#FF4F00] dark:text-[#FF5E1A] shrink-0" />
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

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E8E6DF] dark:border-white/10">
                <div className="flex items-center gap-2">
                {BEATS.map((beat) => {
                  const dotActiveColor =
                    beat.id === '01'
                      ? 'bg-[#2546FF] dark:bg-[#4B6BFF]'
                      : beat.id === '02'
                        ? 'bg-[#FF3B6B] dark:bg-[#FF4F7B]'
                        : 'bg-[#FF4F00] dark:bg-[#FF5E1A]';
                  return (
                    <button
                      key={beat.id}
                      type="button"
                      onClick={() => handleSelectBeat(beat)}
                      aria-label={`Show step ${beat.id}`}
                      className={`h-1.5 rounded-full border-0 cursor-pointer transition-[width,background-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00] ${
                        activeBeat === beat.id ? `w-10 ${dotActiveColor}` : 'w-4 bg-[#E8E6DF] dark:bg-white/15 hover:bg-[#C6C3BA]'
                      }`}
                    />
                  );
                })}
                </div>
                {tier === 'full' && !reduceMotion && (
                  <button
                    type="button"
                    onClick={() => setPausedAuto((p) => !p)}
                    className="bg-transparent border-0 p-1 text-[11.5px] font-medium text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                  >
                    {pausedAuto ? 'Resume' : 'Pause'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
