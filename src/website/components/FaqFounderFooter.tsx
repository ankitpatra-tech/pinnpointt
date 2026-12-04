import React, { useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll, useTransform } from 'framer-motion';
import { Globe, HelpCircle, HeartHandshake, MessageCircle, Plus, Sparkles, Zap } from 'lucide-react';
import type { DocTab } from '../../ui/legalModal';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';
import { MagneticButton } from './MagneticButton';
import { SpotlightCard } from './SpotlightCard';

interface FaqFounderFooterProps {
  tier: PerformanceTier;
  onStartSharing: (e: React.MouseEvent<HTMLElement>) => void;
  onOpenModal: (tab: DocTab) => void;
}

const FAQS = [
  {
    q: 'Is PinnPointt really free?',
    a: 'Yes, 100% free with no account, no file caps, and no paid tiers. Because your files and messages stream straight between your own devices instead of sitting on cloud storage servers, there is no server storage bill to pass on.',
  },
  {
    q: 'Can I just use it to chat or send links between my devices?',
    a: 'Yes. Every room includes a live chat and link box right beside the file drop zone. Pair your phone and laptop in seconds to move URLs, quick notes, or snippets back and forth without logging into another chat app.',
  },
  {
    q: 'How big can a file be?',
    a: 'There is no artificial file size cap. Full-resolution photos, multi-gigabyte 4K videos, and large archives stream piece by piece directly to your device storage so browser memory stays smooth.',
  },
  {
    q: 'Are my chats or files saved anywhere?',
    a: 'Never. Once two browsers connect, files and messages travel straight from device to device over encrypted browser-to-browser connections. Close the tab and your room disappears completely with nothing saved online.',
  },
  {
    q: 'Does it work between iPhone, Android, Mac, and Windows?',
    a: 'Yes. PinnPointt runs directly in Chrome, Safari, Edge, and Firefox across phones, tablets, and desktops with zero downloads or app installs required.',
  },
];

export const FaqFounderFooter: React.FC<FaqFounderFooterProps> = ({
  tier,
  onStartSharing,
  onOpenModal,
}) => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const founderSectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress: founderProgress } = useScroll({
    target: founderSectionRef,
    offset: ['start end', 'center center'],
  });
  const founderTilt = useTransform(founderProgress, [0, 1], [-1.2, 0]);

  return (
    <>
      {/* Bold 2-Column FAQ + Balanced Contact Spotlight Card (max-w-[1400px]) */}
      <section
        id="faq"
        className="bg-white dark:bg-[#0E0F12] py-20 sm:py-24 border-b border-[#E8E6DF] dark:border-white/10"
      >
        <div className="max-w-[1520px] w-[94vw] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start">
          <div className="lg:col-span-5 flex flex-col gap-7">
            <div>
              <EditorialHeading
                as="h2"
                tier={tier}
                className="section-title text-[2.2rem] sm:text-[2.9rem] font-black text-[#111214] dark:text-[#F5F4F0] m-0 mb-3 tracking-[-0.015em] leading-[1.12]"
              >
                Questions people usually ask. 💡
              </EditorialHeading>
              <p className="text-[15.5px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0">
                Everything you need to know before opening your first room. ✨
              </p>
            </div>

            <SpotlightCard
              tier={tier}
              className="bg-[#DFC66A]/35 dark:bg-[#D4B74E]/[0.14] backdrop-blur-2xl text-[#111214] dark:text-[#F5F4F0] border border-[#C7AB44]/35 dark:border-[#DFBE58]/25 rounded-[2rem] p-7 sm:p-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_18px_40px_-24px_rgba(17,18,20,0.14)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
            >
              <div className="flex items-center gap-2.5 mb-2">
                <span className="w-8 h-8 rounded-xl bg-white/65 dark:bg-white/10 border border-black/10 dark:border-white/15 inline-flex items-center justify-center shrink-0" aria-hidden="true">
                  <HelpCircle size={16} className="text-[#8B6F19] dark:text-[#E8CC75]" />
                </span>
                <h3 className="text-[19px] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em]">
                  Still have a question? 💌
                </h3>
              </div>
              <p className="text-[14.5px] leading-[1.6] text-[#2C2F36] dark:text-[#D1D5DB] m-0 mb-5">
                Found a weird bug, have an idea to make this better, or just want to ask something? Send us a quick note directly. We read every message.
              </p>
              <div className="flex flex-col items-start gap-4">
                <motion.button
                  type="button"
                  whileHover={tier === 'full' ? { scale: 1.02 } : undefined}
                  whileTap={{ scale: 0.96 }}
                  data-testid="faq-send-note"
                  onClick={() => onOpenModal('contact')}
                  className="inline-flex items-center gap-2 rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] px-5 py-2.5 text-[13.5px] font-semibold border-0 cursor-pointer hover:opacity-90 transition-opacity"
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  <span>Send a note ✉️</span>
                </motion.button>
                <div className="flex flex-wrap items-center gap-3 pt-2.5 border-t border-black/10 dark:border-white/15 w-full text-[12px] font-semibold text-[#3C3F47] dark:text-[#D1D5DB]">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap size={12} className="text-[#D95C2B] dark:text-[#F07A48]" aria-hidden="true" />
                    ⚡ Direct team inbox
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Globe size={12} className="text-[#3954A3] dark:text-[#96AEFA]" aria-hidden="true" />
                    🌍 Works on every browser
                  </span>
                </div>
              </div>
            </SpotlightCard>
          </div>

          <div className="lg:col-span-7 flex flex-col border-t border-[#E8E6DF] dark:border-white/10">
            {FAQS.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div key={item.q} className="border-b border-[#E8E6DF] dark:border-white/10">
                  <motion.button
                    type="button"
                    whileHover={tier === 'full' ? { x: 4 } : undefined}
                    transition={{ duration: 0.16 }}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full py-5 sm:py-6 flex items-center justify-between gap-4 text-left bg-transparent border-0 cursor-pointer text-[16px] sm:text-[17px] font-semibold text-[#111214] dark:text-[#F5F4F0]"
                  >
                    <span>{item.q}</span>
                    <motion.span
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      transition={
                        tier === 'full'
                          ? { type: 'spring', stiffness: 360, damping: 24 }
                          : { duration: 0.16 }
                      }
                      className="text-[#52555C] dark:text-[#A1A3AA] shrink-0"
                    >
                      <Plus size={18} strokeWidth={2} aria-hidden="true" />
                    </motion.span>
                  </motion.button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={
                          tier === 'full'
                            ? { type: 'spring', stiffness: 280, damping: 28 }
                            : { duration: 0.18 }
                        }
                        className="overflow-hidden"
                      >
                        <p className="m-0 pb-6 text-[15px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] max-w-[70ch]">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Full-Width 2-Column Editorial Founder Banner (max-w-[1440px]) */}
      <section ref={founderSectionRef} id="developer-note" className="bg-white dark:bg-[#0E0F12] py-16 sm:py-24">
        <div className="max-w-[1440px] w-[94vw] mx-auto">
          <motion.div
            data-testid="founder-stationery-card"
            style={tier === 'full' ? { rotate: founderTilt } : undefined}
            whileHover={tier === 'full' ? { rotate: 0 } : undefined}
            transition={{ type: 'spring', stiffness: 220, damping: 24 }}
            className="relative overflow-hidden bg-[#D65A28]/90 dark:bg-[#B94A1E]/85 backdrop-blur-2xl text-white border border-white/25 rounded-[2rem] p-8 sm:p-10 lg:p-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-start shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_24px_56px_-24px_rgba(214,90,40,0.34)]"
          >
            {/* Subtle glass refraction glow inside Founder Banner */}
            <div
              className="pointer-events-none absolute -top-24 -left-16 w-72 h-72 rounded-full bg-[#FFE66D]/20 blur-3xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-24 -right-12 w-80 h-80 rounded-full bg-[#FF3B6B]/18 blur-3xl"
              aria-hidden="true"
            />

            {/* Left Column: Signal Motif + Serif Moment + Open a room CTA */}
            <div className="relative z-10 lg:col-span-5 flex flex-col items-start gap-6">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center" aria-hidden="true">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <motion.circle
                      cx="12"
                      cy="12"
                      r="8"
                      stroke="#FFE66D"
                      strokeWidth="1.6"
                      strokeDasharray="12 6"
                      animate={tier === 'full' ? { rotate: 360 } : undefined}
                      transition={{ duration: 8, repeat: Infinity, ease: 'linear' }}
                      style={{ originX: '12px', originY: '12px' }}
                    />
                    <motion.circle
                      cx="12"
                      cy="12"
                      r="3.2"
                      fill="#FFFFFF"
                      animate={tier === 'full' ? { scale: [1, 1.22, 1] } : undefined}
                      transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                      style={{ originX: '12px', originY: '12px' }}
                    />
                  </svg>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-3 py-1 text-[12px] font-semibold text-white/95 backdrop-blur-md">
                  <HeartHandshake size={13} aria-hidden="true" />
                  <span>Built with ❤️ for everyone</span>
                </span>
              </div>
              <h2 className="text-[2rem] sm:text-[2.75rem] font-black text-white m-0 tracking-[-0.02em] leading-[1.1]">
                Why we built{' '}
                <span className="font-editorial-serif font-normal inline-block px-0.5">PinnPointt</span>{' '}
                to stay free 💛
              </h2>
              <MagneticButton
                href="/app"
                onClick={onStartSharing}
                tier={tier}
                size="lg"
                className="!bg-[#111214] !text-white !border-[#111214] hover:!bg-[#23252A]"
              >
                Open a room 🚀
              </MagneticButton>
            </div>

            {/* Right Column: 3 Honest Team Paragraphs */}
            <div className="relative z-10 lg:col-span-7 flex flex-col gap-4 text-[16px] leading-[1.7] text-white/95">
              <p className="m-0">
                We built PinnPointt because moving a simple video, photo album, or text note between our own phones and laptops was driving us crazy. You shouldn't have to email files to yourself, watch messaging apps crush 4K videos into low resolution, or pay a subscription just to move a file across your own desk. 📱
              </p>
              <p className="m-0">
                PinnPointt connects your browsers directly. Your data travels straight from device to device at full local speed, completely skipping the cloud. There are no tracking scripts, no ads, and no hidden catches. 🔒
              </p>
              <p className="m-0">
                We are keeping PinnPointt completely free, and when version 1.0 is ready, the entire project will be released as open source software so the community owns it forever. Thank you for testing it out and helping us make it better. 🌍
              </p>
              <div className="wc-founder-signoff mt-4 pt-5 border-t border-white/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[14.5px] font-bold text-white">
                <span className="inline-flex items-center gap-2">
                  <Sparkles size={15} className="text-[#FFE66D]" aria-hidden="true" />
                  <span>Ankit Patra, Founder of PinnPointt</span>
                </span>
                <span className="text-[12.5px] font-medium text-white/85">
                  Built by the PinnPointt Team ✨
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer className="border-t border-[#E8E6DF] dark:border-white/10 bg-white dark:bg-[#0E0F12] py-8">
        <div className="max-w-[1520px] w-[94vw] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-[#52555C] dark:text-[#A1A3AA]">
            <span className="font-semibold text-[#111214] dark:text-[#F5F4F0]">PinnPointt · Free and Direct</span>
            <span aria-hidden="true">·</span>
            <span>Founded by Ankit Patra · PinnPointt Team</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            {(
              [
                ['privacy', 'Privacy'],
                ['fair-usage', 'Fair Usage'],
                ['disclaimer', 'Disclaimer'],
                ['changelog', 'Changelog'],
                ['contact', 'Contact'],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                data-open-modal={tab}
                onClick={() => onOpenModal(tab)}
                className="bg-transparent border-0 p-0 text-[13.5px] font-medium text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] cursor-pointer transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </footer>
    </>
  );
};
