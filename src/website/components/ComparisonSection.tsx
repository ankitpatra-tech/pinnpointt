import React, { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { Check, Cloud, Copy, Film, Link2, Sparkles, Wifi } from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';
import { SpotlightCard } from './SpotlightCard';

interface ComparisonSectionProps {
  tier: PerformanceTier;
}

const USUAL_MESSAGES = [
  { id: 'u1', side: 'right', text: 'Just sent you the 4K clip on chat' },
  { id: 'u2', side: 'left', text: 'Why does it look like it was filmed on a potato 💀' },
  { id: 'u3', side: 'right', text: 'Ugh hold on, uploading to cloud drive... 38 mins left' },
  { id: 'u4', side: 'alert', text: 'Storage almost full. Upgrade for $9.99/mo' },
  { id: 'u5', side: 'left', text: 'Forget it, just bring a USB cable tomorrow 😭' },
] as const;

const PotatoVideoMiniScene: React.FC<{ animateLoop: boolean }> = ({ animateLoop }) => (
  <div
    data-testid="gif-potato-video"
    className="self-start max-w-[85%] bg-white dark:bg-[#1E2028] border border-[#E8E6DF] dark:border-white/10 rounded-2xl p-2.5 flex items-center gap-3"
  >
    {/* Chunky pixelated flickering tile + trembling cloud with cartoon sweat drops */}
    <div className="relative w-14 h-11 rounded-lg overflow-hidden bg-[#1F242D] grid grid-cols-4 grid-rows-3 shrink-0">
      {['#374151', '#4B5563', '#6B7280', '#374151', '#4B5563', '#9CA3AF', '#4B5563', '#374151', '#374151', '#6B7280', '#4B5563', '#1F2937'].map((col, idx) => (
        <motion.div
          key={idx}
          style={{ backgroundColor: col }}
          animate={animateLoop ? { opacity: [0.55, 0.95, 0.45, 0.85] } : undefined}
          transition={{ duration: 0.9, repeat: Infinity, delay: (idx % 4) * 0.14 }}
        />
      ))}
      <motion.div
        animate={animateLoop ? { x: [-1, 1.5, -1.5, 1, 0] } : undefined}
        transition={{ duration: 0.45, repeat: Infinity }}
        className="absolute inset-0 flex items-center justify-center"
      >
        <Cloud size={17} className="text-white/90" />
      </motion.div>
      {animateLoop && (
        <motion.span
          aria-hidden="true"
          animate={{ y: [0, 7], opacity: [0.9, 0] }}
          transition={{ duration: 0.85, repeat: Infinity }}
          className="absolute top-1.5 right-2 w-1 h-1.5 rounded-full bg-[#38BDF8]"
        />
      )}
    </div>

    <div className="min-w-0">
      <div className="font-mono-data text-[11px] font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
        144p · Stuck at 99%
      </div>
      <div className="font-mono-data text-[10.5px] text-[#52555C] dark:text-[#A1A3AA]">
        38 mins left...
      </div>
    </div>
  </div>
);

const Crystal4KMiniScene: React.FC<{ animateLoop: boolean }> = ({ animateLoop }) => (
  <div
    data-testid="gif-4k-reel"
    className="self-end w-full max-w-[92%] bg-[#4E6BBE]/[0.10] dark:bg-[#5E7CE2]/[0.14] backdrop-blur-md border border-[#4E6BBE]/22 dark:border-[#7B95EE]/28 rounded-2xl p-3 flex items-center justify-between gap-3"
  >
    <div className="flex items-center gap-3 min-w-0">
      <div className="relative w-12 h-10 rounded-xl bg-gradient-to-br from-[#4E6BBE] via-[#C95A7D] to-[#C9A63B] flex items-center justify-center text-white shrink-0">
        <Film size={16} strokeWidth={2.2} />
        {animateLoop && (
          <>
            <motion.span
              aria-hidden="true"
              animate={{ scale: [0.5, 1.3, 0.5], opacity: [0.4, 1, 0.4] }}
              transition={{ duration: 1.8, repeat: Infinity }}
              className="absolute -top-1 -left-1 w-2 h-2 rounded-full bg-[#E8CC75]"
            />
            <motion.span
              aria-hidden="true"
              animate={{ scale: [0.6, 1.35, 0.6], opacity: [0.4, 1, 0.4] }}
              transition={{ duration: 1.8, repeat: Infinity, delay: 0.45 }}
              className="absolute -bottom-1 -right-1 w-2 h-2 rounded-full bg-[#EB8CA9]"
            />
          </>
        )}
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-mono-data text-[12px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate">
            Trip_4K_Raw.mp4
          </span>
          <span className="font-mono-data text-[10px] font-extrabold bg-[#4E6BBE]/90 text-white px-1.5 py-0.5 rounded">
            4K HDR
          </span>
        </div>
        <div className="font-mono-data text-[11px] text-[#059669] dark:text-[#34D399] font-semibold">
          0.8s · Full Quality ✨
        </div>
      </div>
    </div>

    <span className="font-mono-data text-[11px] font-bold text-[#059669] dark:text-[#34D399] shrink-0">
      Done ✅
    </span>
  </div>
);

export const ComparisonSection: React.FC<ComparisonSectionProps> = ({ tier }) => {
  const sectionRef = useRef<HTMLElement>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showTyping, setShowTyping] = useState(false);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start end', 'center center'],
  });
  const usualScale = useTransform(scrollYProgress, [0, 1], [1, 0.98]);
  const usualRotateY = useTransform(scrollYProgress, [0, 1], [0, 2]);
  const pinnScale = useTransform(scrollYProgress, [0, 1], [0.98, 1.02]);
  const pinnRotateY = useTransform(scrollYProgress, [0, 1], [-2, 0]);

  useEffect(() => {
    if (tier === 'lite') {
      setShowTyping(false);
      return;
    }
    const t1 = window.setTimeout(() => setShowTyping(true), 450);
    const t2 = window.setTimeout(() => setShowTyping(false), 1100);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [tier]);

  const handleCopy = () => {
    navigator.clipboard?.writeText('https://maps.link/dinner').catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1500);
  };

  return (
    <section
      ref={sectionRef}
      id="comparison"
      data-testid="comparison-section"
      className="bg-[#FAF9F5] dark:bg-[#111216] bg-dot-grid py-20 sm:py-24 border-b border-[#E8E6DF] dark:border-white/10"
    >
      <div className="w-[94vw] max-w-[1520px] mx-auto">
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-14">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.2rem] sm:text-[3.25rem] font-black leading-[1.08] tracking-[-0.02em] text-[#111214] dark:text-[#F5F4F0] m-0 mb-3"
          >
            Stop texting yourself blurry videos. 🎞️
          </EditorialHeading>
          <p className="text-[16px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0 max-w-2xl mx-auto">
            Most apps either crush your quality, lock big files behind a paywall, or force you to log in just to send a link to your own laptop.
          </p>
        </div>

        <div
          style={tier === 'full' ? { perspective: 1400 } : undefined}
          className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-stretch"
        >
          {/* Left Card: The usual way + "144p Potato Video" Mini-GIF */}
          <motion.div
            data-testid="comparison-usual-card"
            style={tier === 'full' ? { scale: usualScale, rotateY: usualRotateY } : undefined}
            initial={tier === 'full' ? { opacity: 0, y: 18 } : { opacity: 1 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 'some' }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="bg-[#F3EFE6]/70 dark:bg-[#15171C] border border-[#E8E6DF] dark:border-white/10 rounded-3xl p-6 sm:p-8 flex flex-col justify-between opacity-95"
          >
            <div>
              <div className="flex items-center justify-between pb-4 mb-6 border-b border-[#E8E6DF] dark:border-white/10">
                <span className="text-[15px] font-bold text-[#52555C] dark:text-[#A1A3AA]">
                  The usual way
                </span>
                <span className="font-mono-data text-[11px] font-medium text-[#52555C]/80 dark:text-[#A1A3AA]/80 bg-white/80 dark:bg-white/5 px-2.5 py-1 rounded-full">
                  Compressed + Cloud queues
                </span>
              </div>

              <div className="flex flex-col gap-3">
                {USUAL_MESSAGES.map((msg, idx) => {
                  if (msg.side === 'alert') {
                    return (
                      <motion.div
                        key={msg.id}
                        initial={tier === 'full' ? { opacity: 0, scale: 0.96 } : { opacity: 1 }}
                        whileInView={{ opacity: 1, scale: 1 }}
                        viewport={{ once: true, amount: 'some' }}
                        transition={{ duration: 0.3, delay: tier === 'full' ? idx * 0.08 : 0 }}
                        className="my-1 self-center inline-flex items-center gap-2 rounded-full bg-[#FEE2E2] dark:bg-[#2F161D] border border-[#FECACA] dark:border-[#EF4444]/30 px-4 py-1.5 text-[12px] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
                      >
                        {msg.text}
                      </motion.div>
                    );
                  }

                  const isRight = msg.side === 'right';
                  return (
                    <React.Fragment key={msg.id}>
                      <motion.div
                        initial={tier === 'full' ? { opacity: 0, y: 10 } : { opacity: 1 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, amount: 'some' }}
                        transition={{ duration: 0.32, delay: tier === 'full' ? idx * 0.08 : 0 }}
                        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[14px] leading-snug ${
                          isRight
                            ? 'self-end rounded-br-sm bg-[#E5E3DC] dark:bg-[#252730] text-[#3F4248] dark:text-[#D1D5DB]'
                            : 'self-start rounded-bl-sm bg-white dark:bg-[#1E2028] border border-[#E8E6DF] dark:border-white/10 text-[#3F4248] dark:text-[#D1D5DB]'
                        }`}
                      >
                        {msg.text}
                      </motion.div>
                      {msg.id === 'u2' && <PotatoVideoMiniScene animateLoop={tier === 'full'} />}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-[#E8E6DF] dark:border-white/10 text-[12.5px] text-[#52555C]/80 dark:text-[#A1A3AA]/80">
              Slow uploads, downgraded videos, and accounts just to share across one desk.
            </div>
          </motion.div>

          {/* Right Card: In a PinnPointt room (Electric Cobalt top bar + 4K Crystal Reel mini-GIF) */}
          <motion.div
            style={tier === 'full' ? { scale: pinnScale, rotateY: pinnRotateY } : undefined}
            className="h-full"
          >
            <SpotlightCard
              tier={tier}
              className="h-full bg-white/90 dark:bg-[#181A22]/90 backdrop-blur-xl border border-[#4E6BBE]/25 dark:border-[#7B95EE]/30 border-t-4 border-t-[#4E6BBE] dark:border-t-[#5E7CE2] rounded-3xl p-6 sm:p-8 shadow-[0_24px_60px_-24px_rgba(78,107,190,0.18)] dark:shadow-[0_28px_70px_-20px_rgba(0,0,0,0.65)]"
            >
              <div data-testid="comparison-pinnpointt-card" className="flex flex-col justify-between h-full">
                <div>
                  <div className="flex items-center justify-between gap-2 pb-4 mb-6 border-b border-[#E8E6DF] dark:border-white/10">
                    <span className="text-[14.5px] sm:text-[15.5px] font-bold text-[#111214] dark:text-[#F5F4F0] whitespace-nowrap">
                      In a PinnPointt room ⚡
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono-data text-[11px] sm:text-[11.5px] font-semibold text-[#059669] dark:text-[#34D399] bg-[#ECFDF5]/85 dark:bg-[#10B981]/15 backdrop-blur-md border border-[#A7F3D0] dark:border-[#10B981]/30 px-2.5 sm:px-3 py-1 rounded-full whitespace-nowrap shrink-0">
                      <Wifi size={12} aria-hidden="true" />
                      <span>Live room · 89X-402</span>
                    </span>
                  </div>

                  <div className="flex flex-col gap-3">
                    <motion.div
                      initial={tier === 'full' ? { opacity: 0, y: 12, scale: 0.96 } : { opacity: 1 }}
                      whileInView={{ opacity: 1, y: 0, scale: 1 }}
                      viewport={{ once: true, amount: 'some' }}
                      transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.05 }}
                      className="self-end max-w-[85%] bg-[#EBD98A]/75 border border-[#C9AF47]/30 backdrop-blur-sm rounded-2xl rounded-br-sm px-4 py-2.5 text-[14px] font-semibold text-[#111214]"
                    >
                      Opened PinnPointt, scan this code real quick 👀
                    </motion.div>

                    <Crystal4KMiniScene animateLoop={tier === 'full'} />

                    {showTyping && (
                      <div className="self-start inline-flex items-center gap-1 bg-[#F3F2EE] dark:bg-[#1E2028] rounded-full px-3.5 py-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#52555C] dark:bg-[#A1A3AA] animate-bounce" />
                        <span className="w-1.5 h-1.5 rounded-full bg-[#52555C] dark:bg-[#A1A3AA] animate-bounce [animation-delay:120ms]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-[#52555C] dark:bg-[#A1A3AA] animate-bounce [animation-delay:240ms]" />
                      </div>
                    )}

                    <motion.div
                      initial={tier === 'full' ? { opacity: 0, y: 12, scale: 0.96 } : { opacity: 1 }}
                      whileInView={{ opacity: 1, y: 0, scale: 1 }}
                      viewport={{ once: true, amount: 'some' }}
                      transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.24 }}
                      className="self-start max-w-[85%] bg-[#F3F2EE] dark:bg-[#1E2028] rounded-2xl rounded-bl-sm px-4 py-2.5 text-[14px] font-medium text-[#111214] dark:text-[#F5F4F0]"
                    >
                      Wait it actually sent in full 4K with zero login?? 🔥
                    </motion.div>

                    <motion.div
                      initial={tier === 'full' ? { opacity: 0, y: 12, scale: 0.96 } : { opacity: 1 }}
                      whileInView={{ opacity: 1, y: 0, scale: 1 }}
                      viewport={{ once: true, amount: 'some' }}
                      transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.34 }}
                      className="self-end flex flex-col items-end gap-2 max-w-[90%]"
                    >
                      <div className="bg-[#EBD98A]/75 border border-[#C9AF47]/30 backdrop-blur-sm rounded-2xl rounded-br-sm px-4 py-2.5 text-[14px] font-semibold text-[#111214]">
                        Yep! Dropped the dinner link here too 👇
                      </div>
                      <button
                        type="button"
                        data-testid="comparison-copy-link"
                        onClick={handleCopy}
                        className="inline-flex items-center gap-2 rounded-full bg-[#C95A7D]/12 dark:bg-[#DC6D90]/18 hover:bg-[#C95A7D]/20 dark:hover:bg-[#DC6D90]/25 backdrop-blur-md border border-[#C95A7D]/25 dark:border-[#EB8CA9]/30 px-3.5 py-1.5 font-mono-data text-[12px] font-semibold text-[#8E2B4A] dark:text-[#F8C2D2] cursor-pointer transition-colors"
                      >
                        <Link2 size={12} className="text-[#A63D5E] dark:text-[#F29BB6]" aria-hidden="true" />
                        <span>maps.link/dinner</span>
                        <span className="text-[#52555C] dark:text-[#A1A3AA]">·</span>
                        {copiedLink ? (
                          <span className="inline-flex items-center gap-1 text-[#059669] dark:text-[#34D399]">
                            <Check size={12} />
                            Copied ✓
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <Copy size={11} />
                            Copy
                          </span>
                        )}
                      </button>
                    </motion.div>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-[#E8E6DF] dark:border-white/10 flex items-center justify-between gap-2 text-[12.5px] font-medium text-[#52555C] dark:text-[#A1A3AA]">
                  <span>Private browser chat + unlimited files. Gone when you close the tab.</span>
                  <Sparkles size={14} className="text-[#FF4F00] dark:text-[#FF5E1A] shrink-0" aria-hidden="true" />
                </div>
              </div>
            </SpotlightCard>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
