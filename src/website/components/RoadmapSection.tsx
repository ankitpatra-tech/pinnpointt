import React from 'react';
import { motion } from 'framer-motion';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';

interface RoadmapSectionProps {
  tier: PerformanceTier;
}

const HORIZON = [
  {
    label: 'Live now · Beta v0.6',
    active: true,
    items: [
      'Direct file sharing of any size',
      'Live browser chat and link sharing',
      'QR and code pairing',
      'Local file safety checks',
    ],
  },
  {
    label: 'Up next · v0.8 to v0.9',
    active: false,
    items: [
      'Full folder sharing with subfolders',
      'Instant same WiFi discovery',
      'Pause and resume if WiFi drops',
    ],
  },
  {
    label: 'Open source · v1.0',
    active: false,
    items: [
      'Free MIT open source release on GitHub',
      'Easy one command self hosting',
      'Zero server local discovery',
    ],
  },
];

export const RoadmapSection: React.FC<RoadmapSectionProps> = ({ tier }) => {
  return (
    <section
      id="roadmap"
      className="bg-[#F0F4FF] dark:bg-[#121520] py-20 sm:py-28 border-b border-[#DCE3F4] dark:border-white/10"
    >
      <div className="max-w-[1400px] w-[92vw] mx-auto">
        <div className="max-w-2xl mb-12 sm:mb-14">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.1rem] sm:text-[3.2rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 mb-3 tracking-[-0.03em] leading-[1.08]"
          >
            What we are building next
          </EditorialHeading>
          <p className="text-[16px] leading-[1.6] text-[#52555C] dark:text-[#A1A3AA] m-0">
            Free today in beta and moving steadily toward an open, community owned v1.0 release.
          </p>
        </div>

        <div className="relative">
          <div className="hidden md:block h-[2px] w-full bg-[#D8E1F8] dark:bg-white/12 overflow-hidden" aria-hidden="true">
            <motion.div
              className="h-full bg-[#2546FF] dark:bg-[#4B6BFF] origin-left"
              initial={{ scaleX: tier === 'full' ? 0 : 1 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true, amount: 'some' }}
              transition={{ duration: tier === 'full' ? 0.75 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 md:divide-x divide-[#D8E1F8] dark:divide-white/10">
            {HORIZON.map((col, idx) => (
              <motion.div
                key={col.label}
                whileHover={tier === 'full' ? { y: -2 } : undefined}
                transition={{ duration: 0.18 }}
                className={`wc-roadmap-col pt-7 pb-6 md:pb-2 ${
                  idx === 0
                    ? 'md:pr-10 border-t md:border-t-0 border-[#D8E1F8] dark:border-white/10'
                    : idx === 1
                      ? 'md:px-10 border-t md:border-t-0 border-[#D8E1F8] dark:border-white/10'
                      : 'md:pl-10 border-t md:border-t-0 border-[#D8E1F8] dark:border-white/10'
                }`}
              >
                <div className="flex items-center gap-2.5 mb-5">
                  {col.active ? (
                    <span className="w-2.5 h-2.5 rounded-full bg-[#2546FF] dark:bg-[#4B6BFF] shrink-0" aria-hidden="true" />
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-[#B9C6EB] dark:bg-white/25 shrink-0" aria-hidden="true" />
                  )}
                  <h3 className="text-[15.5px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 tracking-[-0.015em]">
                    {col.label}
                  </h3>
                </div>

                <ul className="list-none m-0 p-0 flex flex-col gap-3 text-[15px] leading-[1.55] text-[#52555C] dark:text-[#A1A3AA]">
                  {col.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
