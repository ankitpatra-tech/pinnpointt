import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import type { DocTab } from '../../ui/legalModal';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';

interface FaqFounderFooterProps {
  tier: PerformanceTier;
  onOpenModal: (tab: DocTab) => void;
}

const FAQS = [
  {
    q: 'Is PinnPointt really free?',
    a: 'Yes—100% free with no account, no file caps, and no paid tiers. Because files and chats flow straight between your own devices instead of sitting on cloud storage servers, there is no server bill to pass on.',
  },
  {
    q: 'Can I just use it to chat or send links between my devices?',
    a: 'Yes. Every room includes an instant live chat space. Pair your phone and laptop in seconds to pass links, quick notes, or messages back and forth without logging into any messaging app.',
  },
  {
    q: 'How big can a file be?',
    a: 'There is no file size cap. Full-resolution photos, 4K videos, and large archives stream piece by piece directly to your device disk so your browser stays fast and responsive.',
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

export const FaqFounderFooter: React.FC<FaqFounderFooterProps> = ({ tier, onOpenModal }) => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <>
      {/* Unboxed 2-Column Common Questions (Crisp Natural Plus Jakarta Sans Spacing) */}
      <section id="faq" className="bg-white py-20 sm:py-24 border-b border-[#E8E6DF]">
        <div className="max-w-7xl mx-auto px-6 lg:px-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
          <div className="lg:col-span-4">
            <EditorialHeading
              as="h2"
              tier={tier}
              className="section-title text-[2rem] sm:text-[2.6rem] font-extrabold text-[#111214] m-0 mb-3 tracking-[-0.02em] leading-[1.1]"
            >
              Common questions
            </EditorialHeading>
            <p className="text-[15.5px] leading-[1.6] text-[#565961] m-0">
              Plain answers before you open your first room.
            </p>
          </div>

          <div className="lg:col-span-8 flex flex-col border-t border-[#E8E6DF]">
            {FAQS.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div key={item.q} className="border-b border-[#E8E6DF]">
                  <button
                    type="button"
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full py-5 sm:py-6 flex items-center justify-between gap-4 text-left bg-transparent border-0 cursor-pointer text-[16px] sm:text-[17px] font-semibold text-[#111214]"
                  >
                    <span>{item.q}</span>
                    <motion.span
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      transition={
                        tier === 'full'
                          ? { type: 'spring', stiffness: 360, damping: 24 }
                          : { duration: 0.16 }
                      }
                      className="text-[#565961] shrink-0"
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
                        <p className="m-0 pb-6 text-[15px] leading-[1.6] text-[#565961] max-w-[68ch]">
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

      {/* Warm Cream Stationery Founder Note */}
      <section id="developer-note" className="bg-white py-16 sm:py-24">
        <div className="max-w-7xl mx-auto px-6 lg:px-12">
          <motion.div
            data-testid="founder-stationery-card"
            initial={tier === 'full' ? { rotate: -1 } : undefined}
            whileHover={tier === 'full' ? { rotate: 0, y: -4 } : undefined}
            transition={{ type: 'spring', stiffness: 260, damping: 22 }}
            className="max-w-2xl mx-auto bg-[#FAF6EC] border border-[#EBE4D1] rounded-[24px] p-8 sm:p-10 shadow-[0_20px_50px_-18px_rgba(17,18,20,0.1)]"
          >
            <h2 className="text-[1.7rem] sm:text-[2rem] font-extrabold text-[#111214] m-0 mb-5 tracking-[-0.025em]">
              Why I built <span className="font-editorial-serif font-normal">PinnPointt</span>
            </h2>
            <div className="flex flex-col gap-4 text-[15.5px] sm:text-[16px] leading-[1.65] text-[#565961]">
              <p className="m-0">
                Sending a video from your phone to your laptop—or sharing links and chatting with someone across the table—shouldn&apos;t require cloud accounts, app downloads, or 2 GB limits.
              </p>
              <p className="m-0">
                I built PinnPointt so any two screens with a web browser can open a private room in seconds, chat naturally, and transfer full-quality files straight across without leaving anything online.
              </p>
              <p className="m-0">
                PinnPointt is completely free today and moving toward an open-source v1.0 launch so anyone can inspect, trust, and host it.
              </p>
            </div>
            <div className="wc-founder-signoff mt-7 pt-5 border-t border-[#E6DFCB] text-[14px] font-bold text-[#111214]">
              Ankit Patra — Creator of PinnPointt
            </div>
          </motion.div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer className="border-t border-[#E8E6DF] bg-white py-8">
        <div className="max-w-7xl mx-auto px-6 lg:px-12 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-[#565961]">
            <span className="font-semibold text-[#111214]">PinnPointt · Free &amp; Direct</span>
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
                className="bg-transparent border-0 p-0 text-[13.5px] font-medium text-[#565961] hover:text-[#111214] cursor-pointer transition-colors"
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
