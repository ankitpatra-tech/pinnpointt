import React from 'react';
import { motion } from 'framer-motion';
import { Code2, FolderArchive, Globe, Lock, MessageCircle, Radio, ShieldCheck, Sparkles, Wifi, Zap } from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';

interface RoadmapSectionProps {
  tier: PerformanceTier;
}

const RELEASE_POSTERS = [
  {
    version: '0.6',
    eyebrow: 'SHIPPING NOW ⚡',
    title: 'Direct sharing and live chat',
    icon: Radio,
    glowClass: 'bg-[#4E6BBE]/18 dark:bg-[#5E7CE2]/22',
    cardClass:
      'bg-[#4E6BBE]/[0.11] dark:bg-[#5E7CE2]/[0.15] text-[#111214] dark:text-[#F5F4F0] border-[#4E6BBE]/22 dark:border-[#7B95EE]/28',
    eyebrowClass: 'text-[#3954A3] dark:text-[#96AEFA]',
    versionClass: 'text-[#3954A3]/80 dark:text-[#96AEFA]/85',
    iconBoxClass: 'bg-white/60 dark:bg-white/10 border-[#4E6BBE]/20 dark:border-white/15 text-[#3954A3] dark:text-[#96AEFA]',
    dividerClass: 'border-[#111214]/10 dark:border-white/12',
    itemClass: 'text-[#2C2F36] dark:text-[#E2E4EA]',
    points: [
      { icon: Zap, text: '🔑 4 digit room code, QR scan, and zero accounts' },
      { icon: MessageCircle, text: '💬 Live peer to peer chat with file previews' },
      { icon: Wifi, text: '🎬 Direct streaming to disk for huge 4K videos' },
      { icon: ShieldCheck, text: '🛡️ Local browser check before opening unfamiliar files' },
    ],
  },
  {
    version: '0.8',
    eyebrow: 'IN PROGRESS 📦',
    title: 'Folders and smarter Wi-Fi',
    icon: FolderArchive,
    glowClass: 'bg-[#C95A7D]/18 dark:bg-[#DC6D90]/22',
    cardClass:
      'bg-[#C95A7D]/[0.11] dark:bg-[#DC6D90]/[0.15] text-[#111214] dark:text-[#F5F4F0] border-[#C95A7D]/22 dark:border-[#EB8CA9]/28',
    eyebrowClass: 'text-[#A63D5E] dark:text-[#F29BB6]',
    versionClass: 'text-[#A63D5E]/80 dark:text-[#F29BB6]/85',
    iconBoxClass: 'bg-white/60 dark:bg-white/10 border-[#C95A7D]/20 dark:border-white/15 text-[#A63D5E] dark:text-[#F29BB6]',
    dividerClass: 'border-[#111214]/10 dark:border-white/12',
    itemClass: 'text-[#2C2F36] dark:text-[#E2E4EA]',
    points: [
      { icon: FolderArchive, text: '🗂️ Full folder sharing streamed live as a ZIP' },
      { icon: Wifi, text: '📶 Auto pause and clean resume when switching Wi-Fi' },
      { icon: Sparkles, text: '⚡ Faster chunk syncing for giant photo libraries' },
    ],
  },
  {
    version: '1.0',
    eyebrow: 'OPEN SOURCE 🌍',
    title: 'Public code, owned by everyone',
    icon: Code2,
    glowClass: 'bg-[#C9A63B]/20 dark:bg-[#DFBE58]/18',
    cardClass:
      'bg-[#C9A63B]/[0.12] dark:bg-[#DFBE58]/[0.14] text-[#111214] dark:text-[#F5F4F0] border-[#C9A63B]/25 dark:border-[#DFBE58]/26',
    eyebrowClass: 'text-[#8B6F19] dark:text-[#E8CC75]',
    versionClass: 'text-[#8B6F19]/80 dark:text-[#E8CC75]/85',
    iconBoxClass: 'bg-white/60 dark:bg-white/10 border-[#C9A63B]/22 dark:border-white/15 text-[#8B6F19] dark:text-[#E8CC75]',
    dividerClass: 'border-[#111214]/10 dark:border-white/12',
    itemClass: 'text-[#2C2F36] dark:text-[#E2E4EA]',
    points: [
      { icon: Code2, text: '📖 Full client and relay code released under MIT' },
      { icon: Lock, text: '🔍 Verify encryption yourself or host a private mirror' },
      { icon: Globe, text: '💛 Built to stay 100% free forever with zero ads' },
    ],
  },
];

export const RoadmapSection: React.FC<RoadmapSectionProps> = ({ tier }) => {
  return (
    <section
      id="roadmap"
      className="relative overflow-hidden bg-[#FAF9F5] dark:bg-[#13151B] py-20 sm:py-28 border-t border-b border-[#E8E6DF] dark:border-white/10"
    >
      {/* Muted ambient backlight orbs that refract softly through the glass cards */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute left-[8%] top-[28%] w-[360px] h-[360px] rounded-full bg-[#4E6BBE]/12 dark:bg-[#5E7CE2]/14 blur-[90px]" />
        <div className="absolute left-[38%] top-[24%] w-[360px] h-[360px] rounded-full bg-[#C95A7D]/12 dark:bg-[#DC6D90]/14 blur-[90px]" />
        <div className="absolute right-[8%] top-[30%] w-[360px] h-[360px] rounded-full bg-[#C9A63B]/14 dark:bg-[#DFBE58]/12 blur-[90px]" />
      </div>

      <div className="relative z-10 max-w-[1520px] w-[94vw] mx-auto">
        <div className="max-w-3xl">
          <EditorialHeading
            as="h2"
            tier={tier}
            className="section-title text-[2.2rem] sm:text-[3.4rem] font-black text-[#111214] dark:text-[#F5F4F0] m-0 mb-3 tracking-[-0.02em] leading-[1.08]"
          >
            What we are building next. 🚀
          </EditorialHeading>
          <p className="text-[16px] sm:text-[17px] leading-[1.65] text-[#52555C] dark:text-[#A1A3AA] m-0 max-w-2xl">
            PinnPointt is free today in beta as we build toward a public, community owned open source v1.0. ✨
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 mt-12">
          {RELEASE_POSTERS.map((poster, index) => {
            const HeaderIcon = poster.icon;
            return (
              <motion.article
                key={poster.version}
                initial={tier === 'full' ? { opacity: 0, y: 24, scale: 0.98 } : undefined}
                whileInView={tier === 'full' ? { opacity: 1, y: 0, scale: 1 } : undefined}
                viewport={{ once: true, amount: 0.2 }}
                transition={
                  tier === 'full'
                    ? { duration: 0.5, delay: index * 0.08, ease: [0.22, 1, 0.36, 1] }
                    : undefined
                }
                whileHover={tier === 'full' ? { y: -6, scale: 1.01 } : undefined}
                className={`wc-roadmap-col relative overflow-hidden rounded-[2rem] border backdrop-blur-2xl p-8 lg:p-10 flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_20px_48px_-24px_rgba(17,18,20,0.16)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_20px_48px_-24px_rgba(0,0,0,0.45)] ${poster.cardClass}`}
              >
                {/* Soft inner frosted refraction wash */}
                <div
                  className={`pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full blur-2xl opacity-75 ${poster.glowClass}`}
                  aria-hidden="true"
                />

                <div className="relative z-10">
                  <div className="flex items-start justify-between gap-4 mb-6">
                    <div className="flex items-center gap-2.5 pt-1">
                      <motion.div
                        animate={tier === 'full' ? { rotate: [0, 6, -6, 0] } : undefined}
                        transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut', delay: index * 0.6 }}
                        className={`w-9 h-9 rounded-xl border backdrop-blur-md flex items-center justify-center shrink-0 ${poster.iconBoxClass}`}
                        aria-hidden="true"
                      >
                        <HeaderIcon size={17} strokeWidth={2.2} />
                      </motion.div>
                      <span className={`font-mono-data text-[11px] font-bold uppercase tracking-[0.12em] ${poster.eyebrowClass}`}>
                        {poster.eyebrow}
                      </span>
                    </div>
                    <span className={`text-[3.2rem] sm:text-[3.8rem] font-black tracking-[-0.04em] leading-none select-none ${poster.versionClass}`}>
                      {poster.version}
                    </span>
                  </div>

                  <h3 className="text-[1.45rem] sm:text-[1.65rem] font-extrabold tracking-[-0.02em] leading-[1.16] m-0 mb-6">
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
