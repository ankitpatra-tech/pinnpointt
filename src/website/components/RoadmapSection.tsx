import React from 'react';
import { motion } from 'framer-motion';
import { Check, FolderTree, GitBranch, HardDriveUpload, LockOpen, MessageSquare, QrCode, RefreshCw, ServerOff, ShieldCheck, Wifi } from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';
import { SpotlightCard } from './SpotlightCard';

interface RoadmapSectionProps {
  tier: PerformanceTier;
}

interface MilestoneCard {
  id: string;
  label: string;
  active: boolean;
  items: { text: string; icon: React.ReactNode }[];
}

const BadgeDeviceLink: React.FC = () => (
  <div className="w-11 h-11 rounded-2xl bg-[#EEF2FF] dark:bg-[#232942] border border-[#D8E1F8] dark:border-white/10 flex items-center justify-center relative shrink-0" aria-hidden="true">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <rect x="2.5" y="6" width="6" height="12" rx="1.5" stroke="#2546FF" strokeWidth="1.7" />
      <rect x="14.5" y="7" width="7" height="10" rx="1.5" stroke="#2546FF" strokeWidth="1.7" />
      <path d="M8.5 12H14.5" stroke="#10B981" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="2 2" />
    </svg>
    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#10B981] border-2 border-white dark:border-[#181C2B]" />
  </div>
);

const BadgeFolderWifi: React.FC = () => (
  <div className="w-11 h-11 rounded-2xl bg-[#EEF2FF] dark:bg-[#232942] border border-[#D8E1F8] dark:border-white/10 flex items-center justify-center shrink-0" aria-hidden="true">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <path d="M3 8.5C3 7.39543 3.89543 6.5 5 6.5H9.2L11 8.5H19C20.1046 8.5 21 9.39543 21 10.5V16.5C21 17.6046 20.1046 18.5 19 18.5H5C3.89543 18.5 3 17.6046 3 16.5V8.5Z" stroke="#2546FF" strokeWidth="1.65" strokeLinejoin="round" />
      <path d="M9.5 13.8C10.9 12.5 13.1 12.5 14.5 13.8" stroke="#111214" className="dark:stroke-[#F5F4F0]" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="12" cy="15.8" r="1" fill="#2546FF" />
    </svg>
  </div>
);

const BadgeOpenSource: React.FC = () => (
  <div className="w-11 h-11 rounded-2xl bg-[#EEF2FF] dark:bg-[#232942] border border-[#D8E1F8] dark:border-white/10 flex items-center justify-center shrink-0" aria-hidden="true">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <path d="M8 9L4.5 12L8 15" stroke="#2546FF" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16 9L19.5 12L16 15" stroke="#2546FF" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="2.2" fill="#FF4757" />
    </svg>
  </div>
);

const MILESTONES: MilestoneCard[] = [
  {
    id: 'now',
    label: 'Live today in beta (v0.8) 🚀',
    active: true,
    items: [
      { text: 'Direct file sharing with no file size limits', icon: <HardDriveUpload size={14} className="text-[#10B981] shrink-0 mt-0.5" /> },
      { text: 'Live browser-to-browser chat and link sharing', icon: <MessageSquare size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0 mt-0.5" /> },
      { text: 'Instant QR code and short room-code pairing', icon: <QrCode size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0 mt-0.5" /> },
      { text: 'Automatic local safety checks on incoming files', icon: <ShieldCheck size={14} className="text-[#10B981] shrink-0 mt-0.5" /> },
    ],
  },
  {
    id: 'next',
    label: 'What we are adding next (v0.8 to v0.9) 🛠️',
    active: false,
    items: [
      { text: 'Full folder sharing keeping your subfolder structure intact', icon: <FolderTree size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0 mt-0.5" /> },
      { text: 'Instant discovery of devices on the same Wi-Fi', icon: <Wifi size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0 mt-0.5" /> },
      { text: 'Automatic pause and resume if your Wi-Fi blinks', icon: <RefreshCw size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0 mt-0.5" /> },
    ],
  },
  {
    id: 'oss',
    label: 'What open source v1.0 looks like 🌍',
    active: false,
    items: [
      { text: '100% free and MIT open-source code on GitHub', icon: <GitBranch size={14} className="text-[#FF4757] dark:text-[#FF5464] shrink-0 mt-0.5" /> },
      { text: 'Simple one-command Docker setup to host your own instance', icon: <LockOpen size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0 mt-0.5" /> },
      { text: 'Fully local discovery with zero server dependence', icon: <ServerOff size={14} className="text-[#2546FF] dark:text-[#4B6BFF] shrink-0 mt-0.5" /> },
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
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12 sm:mb-14">
          <div className="max-w-2xl">
            <EditorialHeading
              as="h2"
              tier={tier}
              className="section-title text-[2.1rem] sm:text-[3.1rem] font-extrabold text-[#111214] dark:text-[#F5F4F0] m-0 mb-3 tracking-[-0.02em] leading-[1.08]"
            >
              What we are building next for you.
            </EditorialHeading>
            <p className="text-[16px] leading-[1.65] text-[#52555C] dark:text-[#A1A3AA] m-0">
              PinnPointt is a free, independent project. Here is what works today in beta and what is coming next before our full codebase is open sourced on GitHub.
            </p>
          </div>

          <div className="hidden lg:flex items-center gap-3 bg-white/85 dark:bg-[#181C2B] border border-[#DCE3F4] dark:border-white/10 rounded-2xl px-4 py-2.5 text-[13px] font-semibold text-[#111214] dark:text-[#F5F4F0] shrink-0">
            <span>🚧 Beta v0.8 Live</span>
            <span className="text-[#2546FF] dark:text-[#4B6BFF]">→</span>
            <span>🌍 Open Source v1.0</span>
          </div>
        </div>

        <div className="relative">
          <div className="hidden md:block h-[2px] w-full bg-[#D8E1F8] dark:bg-white/12 mb-8 overflow-hidden" aria-hidden="true">
            <motion.div
              className="h-full bg-[#2546FF] dark:bg-[#4B6BFF] origin-left"
              initial={{ scaleX: tier === 'full' ? 0 : 1 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true, amount: 'some' }}
              transition={{ duration: tier === 'full' ? 0.75 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {MILESTONES.map((col, idx) => (
              <SpotlightCard
                key={col.id}
                tier={tier}
                className="wc-roadmap-col bg-white/90 dark:bg-[#181C2B] border border-[#DCE3F4] dark:border-white/10 rounded-3xl p-7 shadow-[0_14px_40px_-18px_rgba(37,70,255,0.12)] dark:shadow-none"
              >
                <div className="flex items-start justify-between gap-4 mb-6">
                  {idx === 0 && <BadgeDeviceLink />}
                  {idx === 1 && <BadgeFolderWifi />}
                  {idx === 2 && <BadgeOpenSource />}

                  {col.active ? (
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-[#059669] dark:text-[#34D399] bg-[#ECFDF5] dark:bg-[#10B981]/15 border border-[#A7F3D0] dark:border-[#10B981]/30 rounded-full px-2.5 py-0.5">
                      <Check size={11} strokeWidth={2.5} aria-hidden="true" />
                      <span>Active</span>
                    </span>
                  ) : (
                    <span className="font-mono-data text-[11px] font-semibold text-[#52555C] dark:text-[#A1A3AA] bg-[#F3EFE6] dark:bg-white/5 border border-[#E8E6DF] dark:border-white/10 rounded-full px-2.5 py-0.5">
                      {idx === 1 ? 'Next' : 'MIT OSS'}
                    </span>
                  )}
                </div>

                <h3 className="text-[17px] font-bold text-[#111214] dark:text-[#F5F4F0] m-0 mb-5 tracking-[-0.015em]">
                  {col.label}
                </h3>

                <ul className="list-none m-0 p-0 flex flex-col gap-3.5 text-[14.5px] leading-[1.55] text-[#52555C] dark:text-[#A1A3AA]">
                  {col.items.map((item) => (
                    <li key={item.text} className="flex items-start gap-2.5">
                      {item.icon}
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>
              </SpotlightCard>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
