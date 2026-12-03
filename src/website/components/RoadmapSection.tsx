import React from 'react';
import { motion } from 'framer-motion';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';

interface RoadmapSectionProps {
  tier: PerformanceTier;
}

const HORIZON = [
  {
    label: 'Now · Beta v0.6',
    active: true,
    items: [
      'Direct file sharing (any size)',
      'Live browser chat & link sharing',
      'QR & code pairing',
      'Local file safety checks',
    ],
  },
  {
    label: 'Next · v0.8–v0.9',
    active: false,
    items: [
      'Full folder sharing with subfolders',
      'Instant same-Wi-Fi discovery',
      'Pause & resume if Wi-Fi drops',
    ],
  },
  {
    label: 'v1.0 · Open Source',
    active: false,
    items: [
      'Free MIT open-source release on GitHub',
      'Easy 1-command self-hosting',
      'Zero-server local discovery',
    ],
  },
];

export const RoadmapSection: React.FC<RoadmapSectionProps> = ({ tier }) => {
  return (
    <section id="roadmap" className="bg-[#F0F4FF] py-20 sm:py-28 border-b border-[#DCE3F4]">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <div className="max-w-2xl mb-12 sm:mb-14">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.1rem] sm:text-[3.1rem] font-extrabold text-[#111214] m-0 mb-3 tracking-[-0.025em] leading-[1.08]"
          >
            What we&apos;re building next
          </EditorialHeading>
          <p className="text-[16px] leading-[1.6] text-[#565961] m-0">
            Free today in beta and moving steadily toward an open, community-owned v1.0 release.
          </p>
        </div>

        {/* Scroll-Drawn Klein Cobalt Progress Rail */}
        <div className="relative">
          <div className="hidden md:block h-[2px] w-full bg-[#D8E1F8] overflow-hidden" aria-hidden="true">
            <motion.div
              className="h-full bg-[#2546FF] origin-left"
              initial={{ scaleX: tier === 'full' ? 0 : 1 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true, amount: 'some' }}
              transition={{ duration: tier === 'full' ? 0.75 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 md:divide-x divide-[#D8E1F8]">
            {HORIZON.map((col, idx) => (
              <motion.div
                key={col.label}
                whileHover={tier === 'full' ? { y: -2 } : undefined}
                transition={{ duration: 0.18 }}
                className={`wc-roadmap-col pt-7 pb-6 md:pb-2 ${
                  idx === 0
                    ? 'md:pr-10 border-t md:border-t-0 border-[#D8E1F8]'
                    : idx === 1
                      ? 'md:px-10 border-t md:border-t-0 border-[#D8E1F8]'
                      : 'md:pl-10 border-t md:border-t-0 border-[#D8E1F8]'
                }`}
              >
                <div className="flex items-center gap-2.5 mb-5">
                  {col.active ? (
                    <span className="w-2.5 h-2.5 rounded-full bg-[#2546FF] shrink-0" aria-hidden="true" />
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-[#B9C6EB] shrink-0" aria-hidden="true" />
                  )}
                  <h3 className="text-[15.5px] font-bold text-[#111214] m-0 tracking-[-0.015em]">
                    {col.label}
                  </h3>
                </div>

                <ul className="list-none m-0 p-0 flex flex-col gap-3 text-[15px] leading-[1.55] text-[#565961]">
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
