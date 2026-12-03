import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import type { DocTab } from '../../ui/legalModal';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';
import { MagneticButton } from './MagneticButton';

interface FaqFounderFooterProps {
  tier: PerformanceTier;
  onStartSharing: (e: React.MouseEvent<HTMLElement>) => void;
  onOpenModal: (tab: DocTab) => void;
}

const FAQS = [
  {
    q: 'Is PinnPointt really free?',
    a: 'Yes, 100% free with no account, no file caps, and no paid tiers. Because files and chats flow straight between your own devices instead of sitting on cloud storage servers, there is no server bill to pass on.',
  },
  {
    q: 'Can I just use it to chat or send links between my devices?',
    a: 'Yes. Every room includes an instant live chat space. Pair your phone and laptop in seconds to pass links, quick notes, or messages back and forth without logging into any messaging app.',
  },
  {
    q: 'How big can a file be?',
    a: 'There is no file size cap. Full resolution photos, 4K videos, and large archives stream piece by piece directly to your device disk so your browser stays fast and responsive.',
  },
  {
    q: 'Are my chats or files saved anywhere?',
    a: 'Never. Once two browsers connect, files and messages travel straight from device to device. Close the tab and your room disappears completely with nothing saved online.',
  },
  {
    q: 'Does it work between iPhone, Android, Mac, and Windows?',
    a: 'Yes. PinnPointt runs directly in Chrome, Safari, Edge, and Firefox across phones, tablets, and desktops with zero downloads or installs required.',
  },
];

export const FaqFounderFooter: React.FC<FaqFounderFooterProps> = ({
  tier,
  onStartSharing,
  onOpenModal,
}) => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <>
      {/* Bold 2-Column Common Questions (max-w-[1400px]) */}
      <section
        id="faq"
        className="bg-white dark:bg-[#0E0F12] py-20 sm:py-24 border-b border-[#E8E6DF] dark:border-white/10"
      >
        <div className="max-w-[1400px] w-[92vw] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
          <div className="lg:col-span-4">
            <EditorialHeading
              as="h2"
              tier={tier}
              className="section-title text-[2.1rem] sm:text-[2.75rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 mb-3 tracking-[-0.025em] leading-[1.08]"
            >
              Common questions
            </EditorialHeading>
            <p className="text-[15.5px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0">
              Plain answers before you open your first room.
            </p>
          </div>

          <div className="lg:col-span-8 flex flex-col border-t border-[#E8E6DF] dark:border-white/10">
            {FAQS.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div key={item.q} className="border-b border-[#E8E6DF] dark:border-white/10">
                  <button
                    type="button"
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
                  </button>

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

      {/* Full-Width 2-Column Editorial Founder Banner (max-w-[1320px]) */}
      <section id="developer-note" className="bg-white dark:bg-[#0E0F12] py-16 sm:py-24">
        <div className="max-w-[1320px] w-[92vw] mx-auto">
          <div
            data-testid="founder-stationery-card"
            className="bg-[#FAF6EC] dark:bg-[#191815] border border-[#EBE4D1] dark:border-[#2B2923] rounded-3xl p-8 sm:p-10 lg:p-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-start shadow-[0_20px_50px_-18px_rgba(17,18,20,0.08)] dark:shadow-none"
          >
            {/* Left Column: Signature Serif Moment + Start Sharing CTA */}
            <div className="lg:col-span-5 flex flex-col items-start gap-6">
              <h2 className="text-[2rem] sm:text-[2.6rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.03em] leading-[1.08]">
                Why I built <span className="font-editorial-serif font-normal">PinnPointt</span>
              </h2>
              <MagneticButton href="/app" onClick={onStartSharing} tier={tier} size="lg">
                Start Sharing
              </MagneticButton>
            </div>

            {/* Right Column: 3 Warm Dash-Free Paragraphs */}
            <div className="lg:col-span-7 flex flex-col gap-4 text-[16px] leading-[1.7] text-[#52555C] dark:text-[#A1A3AA]">
              <p className="m-0">
                Sending a video from your phone to your laptop, or sharing links and chatting with someone across the table, should not require cloud accounts, app downloads, or 2 GB limits.
              </p>
              <p className="m-0">
                I built PinnPointt so any two screens with a web browser can open a private room in seconds, chat naturally, and transfer full quality files straight across without leaving anything online.
              </p>
              <p className="m-0">
                PinnPointt is completely free today and moving toward an open source v1.0 launch so anyone can inspect, trust, and host it.
              </p>
              <div className="wc-founder-signoff mt-4 pt-5 border-t border-[#E6DFCB] dark:border-[#2B2923] text-[14.5px] font-bold text-[#111214] dark:text-[#F5F4F0]">
                Ankit Patra, Creator of PinnPointt
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer className="border-t border-[#E8E6DF] dark:border-white/10 bg-white dark:bg-[#0E0F12] py-8">
        <div className="max-w-[1400px] w-[92vw] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-[#52555C] dark:text-[#A1A3AA]">
            <span className="font-semibold text-[#111214] dark:text-[#F5F4F0]">PinnPointt · Free and Direct</span>
            <span aria-hidden="true">·</span>
            <span>Built by Ankit Patra</span>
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
