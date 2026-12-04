import React from 'react';
import { motion } from 'framer-motion';
import { Lock, MessageSquare, ShieldCheck, Sparkles, Wifi, Zap } from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';

interface MarqueeRibbonProps {
  tier: PerformanceTier;
}

const MARQUEE_ITEMS = [
  { text: '💬 LIVE BROWSER CHAT', icon: MessageSquare, dot: '#E2C35A' },
  { text: '🎬 4K RAW VIDEOS', icon: Sparkles, dot: '#E07A96' },
  { text: '🚫 ZERO 2GB PAYWALLS', icon: ShieldCheck, dot: '#E88B63' },
  { text: '⚡ NO SIGN UP', icon: Zap, dot: '#E2C35A' },
  { text: '🔗 DIRECT DEVICE TO DEVICE', icon: Wifi, dot: '#E07A96' },
  { text: '💖 FREE FOREVER', icon: Lock, dot: '#E88B63' },
  { text: '🫧 VANISHES ON TAB CLOSE', icon: Sparkles, dot: '#E2C35A' },
] as const;

export const MarqueeRibbon: React.FC<MarqueeRibbonProps> = ({ tier }) => {
  const renderItems = (keyPrefix: string) =>
    MARQUEE_ITEMS.map((item) => {
      const Icon = item.icon;
      return (
        <span
          key={`${keyPrefix}-${item.text}`}
          className="inline-flex items-center gap-3 px-4 text-[12.5px] sm:text-[13.5px] font-bold tracking-[0.06em] uppercase text-white/95 whitespace-nowrap"
        >
          <Icon size={13} className="text-white/75 shrink-0" aria-hidden="true" />
          <span>{item.text}</span>
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0 opacity-85"
            style={{ backgroundColor: item.dot }}
            aria-hidden="true"
          />
        </span>
      );
    });

  return (
    <motion.div
      data-testid="marquee-ribbon"
      initial={tier === 'full' ? { opacity: 0, y: 14 } : undefined}
      whileInView={tier === 'full' ? { opacity: 1, y: 0 } : undefined}
      viewport={{ once: true, amount: 0.4 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="relative w-full overflow-hidden py-4 bg-[#FAF9F5] dark:bg-[#111216]"
      aria-hidden="true"
    >
      <div
        className={`pp-marquee-ribbon w-[104vw] -ml-[2vw] bg-[#2D3B68]/92 dark:bg-[#222B4A]/88 backdrop-blur-xl border-y border-white/20 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_12px_28px_-16px_rgba(32,45,88,0.35)] ${
          tier === 'full' ? 'md:-rotate-1' : ''
        }`}
      >
        <div className="pp-marquee-track">
          <div className="flex items-center">{renderItems('a')}</div>
          <div className="flex items-center">{renderItems('b')}</div>
        </div>
      </div>
    </motion.div>
  );
};
