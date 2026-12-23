import React from 'react';
import { motion } from 'framer-motion';
import { Code2, EyeOff, Globe, HardDrive, Lock, MessageCircle, QrCode, Radio, Server, ShieldCheck, Wifi } from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';

interface RoadmapSectionProps {
  tier: PerformanceTier;
}

const RELEASE_POSTERS = [
  {
    version: '01',
    eyebrow: 'DIRECT P2P',
    title: 'Direct streaming and live chat',
    icon: Radio,
    cardClass:
      'bg-[#4E6BBE]/[0.09] dark:bg-[#5E7CE2]/[0.13] text-[#111214] dark:text-[#F5F4F0] border-[#4E6BBE]/22 dark:border-[#7B95EE]/28',
    eyebrowClass: 'text-[#3954A3] dark:text-[#96AEFA]',
    versionClass: 'text-[#3954A3]/80 dark:text-[#96AEFA]/85',
    iconBoxClass: 'bg-white/75 dark:bg-white/10 border-[#4E6BBE]/20 dark:border-white/15 text-[#3954A3] dark:text-[#96AEFA]',
    dividerClass: 'border-[#111214]/10 dark:border-white/12',
    itemClass: 'text-[#2C2F36] dark:text-[#E2E4EA]',
    points: [
      { icon: QrCode, text: '6-character room code, QR scan, and zero accounts' },
      { icon: MessageCircle, text: 'Live peer-to-peer chat and instant clipboard sync' },
      { icon: HardDrive, text: 'OPFS streaming to disk for multi-gigabyte 4K files' },
      { icon: ShieldCheck, text: 'Local file extension and signature safety checks' },
    ],
  },
  {
    version: '02',
    eyebrow: 'RELAY FALLBACK',
    title: 'Encrypted bridge anywhere',
    icon: Wifi,
    cardClass:
      'bg-[#C95A7D]/[0.09] dark:bg-[#DC6D90]/[0.13] text-[#111214] dark:text-[#F5F4F0] border-[#C95A7D]/22 dark:border-[#EB8CA9]/28',
    eyebrowClass: 'text-[#A63D5E] dark:text-[#F29BB6]',
    versionClass: 'text-[#A63D5E]/80 dark:text-[#F29BB6]/85',
    iconBoxClass: 'bg-white/75 dark:bg-white/10 border-[#C95A7D]/20 dark:border-white/15 text-[#A63D5E] dark:text-[#F29BB6]',
    dividerClass: 'border-[#111214]/10 dark:border-white/12',
    itemClass: 'text-[#2C2F36] dark:text-[#E2E4EA]',
    points: [
      { icon: Lock, text: 'End-to-end encrypted WebSocket relay up to 3 MB on strict NAT' },
      { icon: Server, text: 'Bring-Your-Own-Relay settings (Metered 20 GB or custom TURN)' },
      { icon: EyeOff, text: 'In-memory image preview engine built in (toggle coming soon)' },
    ],
  },
  {
    version: '03',
    eyebrow: 'OPEN SOURCE',
    title: 'Open source for everyone',
    icon: Code2,
    cardClass:
      'bg-[#C9A63B]/[0.10] dark:bg-[#DFBE58]/[0.12] text-[#111214] dark:text-[#F5F4F0] border-[#C9A63B]/25 dark:border-[#DFBE58]/26',
    eyebrowClass: 'text-[#8B6F19] dark:text-[#E8CC75]',
    versionClass: 'text-[#8B6F19]/80 dark:text-[#E8CC75]/85',
    iconBoxClass: 'bg-white/75 dark:bg-white/10 border-[#C9A63B]/22 dark:border-white/15 text-[#8B6F19] dark:text-[#E8CC75]',
    dividerClass: 'border-[#111214]/10 dark:border-white/12',
    itemClass: 'text-[#2C2F36] dark:text-[#E2E4EA]',
    points: [
      { icon: Code2, text: 'Full client and signaling server released under MIT License' },
      { icon: Server, text: 'Self-host your own private instance with one Docker image' },
      { icon: Globe, text: 'Built to stay free forever with zero ads or trackers' },
    ],
  },
];

export const RoadmapSection: React.FC<RoadmapSectionProps> = ({ tier }) => {
  return (
    <section
      id="roadmap"
      className="relative overflow-hidden bg-[#FAF9F5] dark:bg-[#13151B] py-20 sm:py-28 border-t border-b border-[#E8E6DF] dark:border-white/10"
    >
      <div className="relative z-10 max-w-[1520px] w-[94vw] mx-auto">
        <div className="max-w-3xl">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.2rem] sm:text-[3.4rem] font-black text-[#111214] dark:text-[#F5F4F0] m-0 mb-3 tracking-[-0.02em] leading-[1.08]"
          >
            What ships in PinnPointt v1.2.0.
          </EditorialHeading>
          <p className="text-[16px] sm:text-[17px] leading-[1.65] text-[#52555C] dark:text-[#A1A3AA] m-0 max-w-2xl">
            PinnPointt v1.2.0 is free and open source under the MIT License.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 mt-12">
          {RELEASE_POSTERS.map((poster, index) => {
            const HeaderIcon = poster.icon;
            return (
              <motion.article
                key={`${poster.eyebrow}-${index}`}
                initial={tier === 'full' ? { opacity: 0, y: 18 } : undefined}
                whileInView={tier === 'full' ? { opacity: 1, y: 0 } : undefined}
                viewport={{ once: true, amount: 0.15 }}
                transition={
                  tier === 'full'
                    ? { duration: 0.42, delay: index * 0.06, ease: [0.22, 1, 0.36, 1] }
                    : undefined
                }
                whileHover={tier === 'full' ? { y: -4 } : undefined}
                className={`wc-roadmap-col relative overflow-hidden rounded-[1.5rem] border backdrop-blur-md p-8 lg:p-10 flex flex-col justify-between shadow-sm ${poster.cardClass}`}
              >
                <div className="relative z-10">
                  <div className="flex items-start justify-between gap-4 mb-6">
                    <div className="flex items-center gap-2.5 pt-1">
                      <div
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${poster.iconBoxClass}`}
                        aria-hidden="true"
                      >
                        <HeaderIcon size={17} strokeWidth={2.1} />
                      </div>
                      <span className={`font-mono-data text-[11px] font-bold uppercase tracking-[0.12em] ${poster.eyebrowClass}`}>
                        {poster.eyebrow}
                      </span>
                    </div>
                    <span className={`text-[3.2rem] sm:text-[3.8rem] font-black tracking-[-0.04em] leading-none select-none ${poster.versionClass}`}>
                      {poster.version}
                    </span>
                  </div>

                  <h3 className="text-[1.45rem] sm:text-[1.6rem] font-extrabold tracking-[-0.015em] leading-[1.2] m-0 mb-6">
                    {poster.title}
                  </h3>
                </div>

                <ul className={`relative z-10 list-none m-0 p-0 border-t ${poster.dividerClass}`}>
                  {poster.points.map((point) => {
                    const PointIcon = point.icon;
                    return (
                      <li
                        key={point.text}
                        className={`py-3.5 border-b ${poster.dividerClass} flex items-start gap-2.5 text-[14.5px] sm:text-[15px] font-medium leading-[1.5] ${poster.itemClass}`}
                      >
                        <PointIcon size={15} className={`mt-0.5 shrink-0 opacity-75 ${poster.eyebrowClass}`} aria-hidden="true" />
                        <span>{point.text}</span>
                      </li>
                    );
                  })}
                </ul>
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
};
