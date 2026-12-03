import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Link2, Sparkles, Wifi } from 'lucide-react';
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

export const ComparisonSection: React.FC<ComparisonSectionProps> = ({ tier }) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [showTyping, setShowTyping] = useState(false);
  const [uploadDone, setUploadDone] = useState(tier === 'lite');

  useEffect(() => {
    if (tier === 'lite') {
      setUploadDone(true);
      setShowTyping(false);
      return;
    }
    const t1 = window.setTimeout(() => setShowTyping(true), 450);
    const t2 = window.setTimeout(() => setShowTyping(false), 1100);
    const t3 = window.setTimeout(() => setUploadDone(true), 1200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [tier]);

  const handleCopy = () => {
    navigator.clipboard?.writeText('https://maps.link/dinner').catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1500);
  };

  return (
    <section
      id="comparison"
      data-testid="comparison-section"
      className="bg-[#FAF9F7] dark:bg-[#111216] py-20 sm:py-24 border-b border-[#E8E6DF] dark:border-white/10"
    >
      <div className="max-w-[1320px] w-[92vw] mx-auto">
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-14">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.1rem] sm:text-[3.1rem] font-extrabold leading-[1.08] tracking-[-0.02em] text-[#111214] dark:text-[#F5F4F0] m-0 mb-3"
          >
            Stop texting yourself blurry videos.
          </EditorialHeading>
          <p className="text-[16px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0 max-w-2xl mx-auto">
            Most apps either crush your quality, lock big files behind a paywall, or force you to log in just to send a link to your own laptop.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-stretch">
          {/* Left Card: The usual way */}
          <motion.div
            data-testid="comparison-usual-card"
            initial={tier === 'full' ? { opacity: 0, y: 18 } : { opacity: 1 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 'some' }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="bg-[#F3F2EE]/80 dark:bg-[#16171C]/90 border border-[#E6E4DD] dark:border-white/10 rounded-3xl p-6 sm:p-8 flex flex-col justify-between opacity-90"
          >
            <div>
              <div className="flex items-center justify-between pb-4 mb-6 border-b border-[#E6E4DD] dark:border-white/10">
                <span className="text-[15px] font-bold text-[#52555C] dark:text-[#A1A3AA]">
                  The usual way 😩
                </span>
                <span className="font-mono-data text-[11px] font-medium text-[#52555C]/80 dark:text-[#A1A3AA]/70 bg-white/70 dark:bg-white/5 px-2.5 py-1 rounded-full">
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
                        className="my-1 self-center inline-flex items-center gap-2 rounded-full bg-[#FFE4E6] dark:bg-[#2F161D] border border-[#FECDD3] dark:border-[#FF5464]/30 px-4 py-1.5 text-[12px] font-semibold text-[#BE123C] dark:text-[#FDA4AF]"
                      >
                        {msg.text}
                      </motion.div>
                    );
                  }

                  const isRight = msg.side === 'right';
                  return (
                    <motion.div
                      key={msg.id}
                      initial={tier === 'full' ? { opacity: 0, y: 10 } : { opacity: 1 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 'some' }}
                      transition={{ duration: 0.32, delay: tier === 'full' ? idx * 0.08 : 0 }}
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[14px] leading-snug ${
                        isRight
                          ? 'self-end rounded-br-sm bg-[#E2E1DC] dark:bg-[#252730] text-[#3F4248] dark:text-[#D1D5DB]'
                          : 'self-start rounded-bl-sm bg-white dark:bg-[#1E2028] border border-[#E6E4DD] dark:border-white/10 text-[#3F4248] dark:text-[#D1D5DB]'
                      }`}
                    >
                      {msg.text}
                    </motion.div>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-[#E6E4DD] dark:border-white/10 text-[12.5px] text-[#52555C]/80 dark:text-[#A1A3AA]/80">
              Slow uploads, downgraded videos, and accounts just to share across one desk.
            </div>
          </motion.div>

          {/* Right Card: In a PinnPointt room */}
          <SpotlightCard
            tier={tier}
            className="bg-white dark:bg-[#181A22] border border-[#E0DDD4] dark:border-white/12 rounded-3xl p-6 sm:p-8 shadow-[0_24px_60px_-20px_rgba(17,18,20,0.1)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.55)]"
          >
            <div data-testid="comparison-pinnpointt-card" className="flex flex-col justify-between h-full">
              <div>
                <div className="flex items-center justify-between gap-2 pb-4 mb-6 border-b border-[#E8E6DF] dark:border-white/10">
                  <span className="text-[14.5px] sm:text-[15.5px] font-bold text-[#111214] dark:text-[#F5F4F0] whitespace-nowrap">
                    In a PinnPointt room ⚡
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono-data text-[11px] sm:text-[11.5px] font-semibold text-[#059669] dark:text-[#34D399] bg-[#ECFDF5] dark:bg-[#10B981]/15 border border-[#A7F3D0] dark:border-[#10B981]/30 px-2.5 sm:px-3 py-1 rounded-full whitespace-nowrap shrink-0">
                    <Wifi size={12} aria-hidden="true" />
                    <span>Live room · 89X-402</span>
                  </span>
                </div>

                <div className="flex flex-col gap-3">
                  {/* 1. Outgoing Warm Butter */}
                  <motion.div
                    initial={tier === 'full' ? { opacity: 0, y: 12, scale: 0.96 } : { opacity: 1 }}
                    whileInView={{ opacity: 1, y: 0, scale: 1 }}
                    viewport={{ once: true, amount: 'some' }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.05 }}
                    className="self-end max-w-[85%] bg-[#FFE66D] rounded-2xl rounded-br-sm px-4 py-2.5 text-[14px] font-semibold text-[#111214]"
                  >
                    Opened PinnPointt, scan this code real quick 👀
                  </motion.div>

                  {/* 2. File transfer bubble with Klein Cobalt bar */}
                  <motion.div
                    initial={tier === 'full' ? { opacity: 0, y: 12, scale: 0.96 } : { opacity: 1 }}
                    whileInView={{ opacity: 1, y: 0, scale: 1 }}
                    viewport={{ once: true, amount: 'some' }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.14 }}
                    className="self-end w-full max-w-[92%] bg-[#F0F4FF] dark:bg-[#1E2438] border border-[#D8E1F8] dark:border-[#4B6BFF]/30 rounded-2xl p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px] font-bold text-[#111214] dark:text-[#F5F4F0] mb-2">
                      <span className="truncate font-mono-data">
                        Trip_4K_Raw.mp4 · 4.8 GB · Full quality · Done ✨
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white dark:bg-[#111214] overflow-hidden">
                      <motion.div
                        className="h-full rounded-full bg-[#2546FF] dark:bg-[#4B6BFF]"
                        initial={{ width: tier === 'full' ? '18%' : '100%' }}
                        whileInView={{ width: '100%' }}
                        viewport={{ once: true, amount: 'some' }}
                        transition={{ duration: tier === 'full' ? 0.9 : 0, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
                      />
                    </div>
                  </motion.div>

                  {/* Animated Typing Dots before friend's reply */}
                  {showTyping && (
                    <div className="self-start inline-flex items-center gap-1 bg-[#F1F5F9] dark:bg-[#23262F] rounded-full px-3.5 py-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#52555C] dark:bg-[#A1A3AA] animate-bounce" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#52555C] dark:bg-[#A1A3AA] animate-bounce [animation-delay:120ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#52555C] dark:bg-[#A1A3AA] animate-bounce [animation-delay:240ms]" />
                    </div>
                  )}

                  {/* 3. Incoming Friend Reply */}
                  <motion.div
                    initial={tier === 'full' ? { opacity: 0, y: 12, scale: 0.96 } : { opacity: 1 }}
                    whileInView={{ opacity: 1, y: 0, scale: 1 }}
                    viewport={{ once: true, amount: 'some' }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.24 }}
                    className="self-start max-w-[85%] bg-[#F1F5F9] dark:bg-[#23262F] rounded-2xl rounded-bl-sm px-4 py-2.5 text-[14px] font-medium text-[#111214] dark:text-[#F5F4F0]"
                  >
                    Wait it actually sent in full 4K with zero login?? 🔥
                  </motion.div>

                  {/* 4. Outgoing Warm Butter + Clickable Link Chip */}
                  <motion.div
                    initial={tier === 'full' ? { opacity: 0, y: 12, scale: 0.96 } : { opacity: 1 }}
                    whileInView={{ opacity: 1, y: 0, scale: 1 }}
                    viewport={{ once: true, amount: 'some' }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.34 }}
                    className="self-end flex flex-col items-end gap-2 max-w-[90%]"
                  >
                    <div className="bg-[#FFE66D] rounded-2xl rounded-br-sm px-4 py-2.5 text-[14px] font-semibold text-[#111214]">
                      Yep! Dropped the dinner link here too 👇
                    </div>
                    <button
                      type="button"
                      data-testid="comparison-copy-link"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-2 rounded-full bg-[#F3EFE6] dark:bg-[#222530] hover:bg-[#EAE4D7] dark:hover:bg-[#2B2F3D] border border-[#E8E6DF] dark:border-white/12 px-3.5 py-1.5 font-mono-data text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer transition-colors"
                    >
                      <Link2 size={12} className="text-[#2546FF] dark:text-[#4B6BFF]" aria-hidden="true" />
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
                {uploadDone && <Sparkles size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0" aria-hidden="true" />}
              </div>
            </div>
          </SpotlightCard>
        </div>
      </div>
    </section>
  );
};
