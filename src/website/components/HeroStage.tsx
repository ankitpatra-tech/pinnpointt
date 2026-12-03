import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  ArrowDown,
  Check,
  CheckCircle2,
  Copy,
  Film,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Wifi,
} from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';
import { EditorialHeading } from './EditorialHeading';
import { MagneticButton } from './MagneticButton';

interface HeroStageProps {
  tier: PerformanceTier;
  onStartSharing: (e: React.MouseEvent<HTMLElement>) => void;
}

type PacketKind = 'message' | 'video' | null;

const CHAT_QUIPS = [
  'Got them, dropping the link too',
  'Drop the Goa clips! 🎬',
  'Pasted the Wi-Fi link here 🔗',
  'Zero login is actually wild ⚡',
];

const SunsetThumb: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'md' }) => (
  <div
    className={`relative overflow-hidden rounded-xl shrink-0 bg-gradient-to-br from-[#FF4757] via-[#FB923C] to-[#FFE66D] ${
      size === 'sm' ? 'w-9 h-9' : 'w-12 h-12'
    }`}
    aria-hidden="true"
  >
    <div className="absolute -bottom-2 -right-2 w-7 h-7 rounded-full bg-white/50 blur-[1px]" />
    <div className="absolute inset-0 flex items-center justify-center text-white">
      <Film size={size === 'sm' ? 14 : 18} strokeWidth={2.2} />
    </div>
  </div>
);

const OceanThumb: React.FC = () => (
  <div
    className="relative overflow-hidden w-9 h-9 rounded-xl shrink-0 bg-gradient-to-br from-[#2546FF] via-[#0EA5E9] to-[#2DD4BF]"
    aria-hidden="true"
  >
    <svg viewBox="0 0 36 36" className="w-full h-full opacity-45" fill="none">
      <circle cx="27" cy="9" r="6" fill="#FFFFFF" />
      <path d="M0 26 Q12 18 22 25 T36 22 V36 H0 Z" fill="#1E3A8A" />
    </svg>
  </div>
);

export const HeroStage: React.FC<HeroStageProps> = ({ tier, onStartSharing }) => {
  const heroRootRef = useRef<HTMLElement>(null);
  const [packetInFlight, setPacketInFlight] = useState<PacketKind>(null);
  const [typingInFlight, setTypingInFlight] = useState(false);
  const [messageCount, setMessageCount] = useState(0);
  const [reactionRunId, setReactionRunId] = useState(0);
  const [showReactionBurst, setShowReactionBurst] = useState(false);
  const [videoProgress, setVideoProgress] = useState(100);
  const [videoRunCount, setVideoRunCount] = useState(1);
  const [copiedLink, setCopiedLink] = useState(false);

  // Apple-style scroll scale + gentle copy lift on desktop ('full' tier only)
  const { scrollYProgress } = useScroll({
    target: heroRootRef,
    offset: ['start start', 'end start'],
  });
  const heroCopyY = useTransform(scrollYProgress, [0, 0.55], [0, -28]);
  const heroCopyOpacity = useTransform(scrollYProgress, [0, 0.65], [1, 0.25]);
  const stageScale = useTransform(scrollYProgress, [0, 0.5], [1, 1.04]);
  const phoneConvergeX = useTransform(scrollYProgress, [0, 0.6], [0, 18]);
  const laptopConvergeX = useTransform(scrollYProgress, [0, 0.6], [0, -18]);

  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const smoothX = useSpring(mouseX, { stiffness: 160, damping: 24 });
  const smoothY = useSpring(mouseY, { stiffness: 160, damping: 24 });
  const pointerRotateY = useTransform(smoothX, [-0.5, 0.5], [-4.5, 4.5]);
  const pointerRotateX = useTransform(smoothY, [-0.5, 0.5], [3.5, -3.5]);

  const triggerMessageDemo = () => {
    setTypingInFlight(true);
    window.setTimeout(() => {
      setTypingInFlight(false);
      setPacketInFlight('message');
      window.setTimeout(() => {
        setMessageCount((c) => c + 1);
        setPacketInFlight((curr) => (curr === 'message' ? null : curr));
      }, 360);
    }, 300);
  };

  const triggerVideoDemo = () => {
    setPacketInFlight('video');
    setVideoProgress(22);
    setVideoRunCount((c) => c + 1);
    window.setTimeout(() => setVideoProgress(64), 220);
    window.setTimeout(() => {
      setVideoProgress(100);
      setPacketInFlight((curr) => (curr === 'video' ? null : curr));
    }, 620);
  };

  const triggerReactionDemo = () => {
    setReactionRunId((n) => n + 1);
    setShowReactionBurst(true);
    window.setTimeout(() => setShowReactionBurst(false), 1100);
  };

  const activeChatQuip = CHAT_QUIPS[messageCount % CHAT_QUIPS.length];

  useEffect(() => {
    if (tier !== 'full') return;
    const t1 = window.setTimeout(() => triggerMessageDemo(), 850);
    const t2 = window.setTimeout(() => triggerVideoDemo(), 2000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [tier]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tier !== 'full') return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleMouseLeave = () => {
    mouseX.set(0);
    mouseY.set(0);
  };

  const handleCopyUrl = () => {
    navigator.clipboard?.writeText('https://stay.example.com/checkin').catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1400);
  };

  return (
    <section
      ref={heroRootRef}
      className="relative overflow-hidden bg-white dark:bg-[#0E0F12] pt-10 pb-20 sm:pt-16 sm:pb-28 border-b border-[#E8E6DF] dark:border-white/10"
    >
      {/* Diffused Optical Ambient Wash Behind Devices (Zero Neon Glows) */}
      <div
        className="pointer-events-none absolute inset-x-0 top-[34%] flex justify-center overflow-hidden"
        aria-hidden="true"
      >
        <div className="relative w-full max-w-[1180px] h-[420px]">
          <div className="absolute left-[4%] top-[8%] w-[380px] h-[300px] rounded-full bg-[#FFE66D]/[0.12] dark:bg-transparent blur-[115px]" />
          <div className="absolute left-[26%] top-[4%] w-[420px] h-[340px] rounded-full bg-[#FF4757]/[0.07] dark:bg-[#FF4757]/[0.08] blur-[115px]" />
          <div className="absolute right-[6%] top-[10%] w-[440px] h-[340px] rounded-full bg-[#2546FF]/[0.07] dark:bg-[#2546FF]/[0.12] blur-[115px]" />
        </div>
      </div>

      <div className="relative z-10 max-w-[1320px] w-[92vw] mx-auto">
        {/* Centered Bold Display Hero */}
        <motion.div
          style={tier === 'full' ? { y: heroCopyY, opacity: heroCopyOpacity } : undefined}
          className="text-center max-w-5xl mx-auto"
        >
          <p className="inline-flex items-center justify-center gap-2 text-[13px] font-medium text-[#52555C] dark:text-[#A1A3AA] m-0 mb-5">
            <span
              className={`w-2 h-2 rounded-full bg-[#10B981] shrink-0 ${
                tier === 'full' ? 'animate-pulse' : ''
              }`}
              aria-hidden="true"
            />
            <span>Free forever · Live browser chat + unlimited files · No sign-up</span>
          </p>

          <EditorialHeading
            as="h1"
            tier={tier}
            className="hero-title text-[2.65rem] sm:text-[3.8rem] lg:text-[clamp(2.9rem,5vw,4.55rem)] font-black leading-[1.06] tracking-[-0.02em] text-[#111214] dark:text-[#F5F4F0] m-0 mb-5 max-w-[20ch] mx-auto"
          >
            Send files and chat{' '}
            <span className="font-editorial-serif font-normal inline-block px-0.5">directly.</span>{' '}
            Just open the page on both screens.
          </EditorialHeading>

          <motion.p
            initial={tier === 'full' ? { opacity: 0, y: 12 } : { opacity: 1 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08 }}
            className="text-[16px] sm:text-[18px] leading-[1.65] text-[#52555C] dark:text-[#A1A3AA] max-w-2xl mx-auto m-0 mb-8"
          >
            No accounts to create, no cloud drives to log into, and no random 2 GB paywalls. Just open PinnPointt on your phone and computer, connect in a second, and chat live while moving photos, links, and huge videos straight between them. When you close the tab, everything is gone.
          </motion.p>

          <div className="flex flex-wrap items-center justify-center gap-4 mb-6 sm:mb-7">
            <MagneticButton
              href="/app"
              onClick={onStartSharing}
              tier={tier}
              size="lg"
              dataTestId="hero-start-sharing"
            >
              Open a room 🚀
            </MagneticButton>
            <motion.a
              href="#how-it-works"
              whileHover={tier === 'full' ? { y: -1 } : undefined}
              whileTap={{ scale: 0.96 }}
              className="inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] no-underline px-3 py-2 rounded-full hover:bg-[#F3EFE6]/70 dark:hover:bg-white/5 transition-colors"
            >
              <span>How it works</span>
              <ArrowDown size={15} strokeWidth={2.2} aria-hidden="true" />
            </motion.a>
          </div>

          {/* Desktop Highlight Strip: Fills Space Above 3D Stage With Real Value */}
          <motion.div
            initial={tier === 'full' ? { opacity: 0, y: 10 } : { opacity: 1 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.16 }}
            className="hidden sm:flex flex-wrap items-center justify-center gap-2.5 mb-10 sm:mb-12"
          >
            {[
              '⚡ Instant direct speed',
              '🔒 Private by default',
              '💬 Live chat + links',
              '📦 Any file size',
            ].map((item) => (
              <motion.span
                key={item}
                whileHover={tier === 'full' ? { y: -2, scale: 1.03 } : undefined}
                transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                className="inline-flex items-center gap-1.5 bg-[#FAF9F6] dark:bg-[#16181F] border border-[#E8E6DF] dark:border-white/10 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold text-[#52555C] dark:text-[#A1A3AA] cursor-default"
              >
                {item}
              </motion.span>
            ))}
          </motion.div>
        </motion.div>

        {/* Wide Unboxed 3D Hardware Stage */}
        <div
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          style={tier === 'full' ? { perspective: 1500 } : undefined}
          className="relative w-full"
        >
          <motion.div
            style={
              tier === 'full'
                ? {
                    scale: stageScale,
                    rotateX: pointerRotateX,
                    rotateY: pointerRotateY,
                    transformStyle: 'preserve-3d',
                  }
                : undefined
            }
            className="hidden lg:grid lg:grid-cols-[268px_minmax(170px,1fr)_640px] xl:grid-cols-[284px_minmax(200px,1fr)_700px] items-center gap-2 py-8"
          >
            {/* Tall Modern Smartphone */}
            <motion.div
              style={tier === 'full' ? { x: phoneConvergeX } : undefined}
              className="relative"
            >
              {/* Friendly Pop-Up 1: Warm Butter Photo Note Near Phone */}
              {tier === 'full' && (
                <motion.div
                  data-testid="hero-floating-popup"
                  initial={{ opacity: 0, y: 14, scale: 0.94 }}
                  animate={{ opacity: 1, y: [0, -6, 0], scale: 1 }}
                  whileHover={{ scale: 1.05, rotate: -1.5, y: -4 }}
                  transition={{
                    opacity: { duration: 0.45, delay: 0.35 },
                    scale: { duration: 0.45, delay: 0.35 },
                    y: { duration: 5.2, repeat: Infinity, ease: 'easeInOut', delay: 0.35 },
                  }}
                  className="hidden min-[1180px]:inline-flex items-center gap-2 absolute -left-8 -top-5 z-30 bg-[#FFE66D] text-[#111214] border border-[#F2D54B] rounded-2xl px-3.5 py-2 text-[12.5px] font-semibold shadow-[0_14px_34px_-12px_rgba(17,18,20,0.22)] whitespace-nowrap cursor-default"
                >
                  <span>Sending 42 raw photos 📸</span>
                </motion.div>
              )}

              {/* Friendly Pop-Up 2: Frosted Connection Pill Near Phone */}
              {tier === 'full' && (
                <motion.div
                  data-testid="hero-floating-popup"
                  initial={{ opacity: 0, y: 14, scale: 0.94 }}
                  animate={{ opacity: 1, y: [0, -6, 0], scale: 1 }}
                  whileHover={{ scale: 1.05, rotate: 1.2, y: -4 }}
                  transition={{
                    opacity: { duration: 0.45, delay: 0.55 },
                    scale: { duration: 0.45, delay: 0.55 },
                    y: { duration: 5.8, repeat: Infinity, ease: 'easeInOut', delay: 1.1 },
                  }}
                  className="hidden min-[1180px]:inline-flex items-center gap-2 absolute -left-6 -bottom-4 z-30 bg-white/95 dark:bg-[#191A20]/95 backdrop-blur-md text-[#111214] dark:text-[#F5F4F0] border border-[#E8E6DF] dark:border-white/12 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold shadow-[0_14px_34px_-12px_rgba(17,18,20,0.18)] whitespace-nowrap cursor-default"
                >
                  <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse shrink-0" aria-hidden="true" />
                  <span>Linked in 1 second ⚡</span>
                </motion.div>
              )}

              <div className="aspect-[9/17] w-full bg-[#111214] dark:bg-[#191B20] rounded-[42px] p-[9px] shadow-[0_34px_75px_-18px_rgba(17,18,20,0.28)] dark:shadow-[0_34px_75px_-18px_rgba(0,0,0,0.65)] border border-[#2B2E36] flex flex-col">
              <div className="mx-auto w-14 h-1 rounded-full bg-[#2B2E36] my-2 shrink-0" aria-hidden="true" />

              <div className="flex-1 bg-white dark:bg-[#141519] rounded-[31px] p-4 flex flex-col justify-between overflow-hidden">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#52555C] dark:text-[#A1A3AA] pb-3 mb-3 border-b border-[#E8E6DF] dark:border-white/10">
                    <span className="text-[#111214] dark:text-[#F5F4F0] font-bold">Phone</span>
                    <span className="inline-flex items-center gap-1.5 text-[#111214] dark:text-[#F5F4F0]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                      Paired
                    </span>
                  </div>

                  <div className="bg-[#F3EFE6] dark:bg-[#1D1F26] border border-[#E8E6DF] dark:border-white/10 rounded-2xl p-2.5 flex items-center gap-2.5 mb-2.5">
                    <OceanThumb />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate">Trip_Photos.zip</div>
                      <div className="font-mono-data text-[10.5px] text-[#52555C] dark:text-[#A1A3AA]">420 MB • Raw</div>
                    </div>
                    <CheckCircle2 size={15} className="text-[#10B981] shrink-0" />
                  </div>

                  <div className="bg-white dark:bg-[#1B1D24] border border-[#E8E6DF] dark:border-white/10 rounded-2xl p-2.5 flex items-center gap-2.5 shadow-xs mb-3">
                    <SunsetThumb size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate">Sunset_4K.mp4</div>
                      <div className="font-mono-data text-[10.5px] text-[#FF4757] dark:text-[#FF5464] font-semibold">
                        1.8 GB • 68 MB/s
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="self-start bg-[#F1F5F9] dark:bg-[#23262F] rounded-2xl rounded-bl-sm px-3 py-2 text-[11.5px] text-[#111214] dark:text-[#F5F4F0] leading-snug">
                    Ready whenever you are
                  </div>
                  <div className="self-end bg-[#FFE66D] rounded-2xl rounded-br-sm px-3 py-2 text-[11.5px] font-semibold text-[#111214] leading-snug">
                    Sending the raw clips!
                  </div>
                </div>
              </div>
              </div>
            </motion.div>

            {/* Open-Space Floating Arc + Tactile Switches */}
            <div className="relative flex flex-col items-center justify-center">
              <div className="z-10 inline-flex items-center gap-2 bg-white dark:bg-[#191A20] border border-[#E8E6DF] dark:border-white/12 rounded-full px-3.5 py-1.5 shadow-[0_10px_28px_-10px_rgba(17,18,20,0.14)] mb-3 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-[#FF4757] dark:bg-[#FF5464]" aria-hidden="true" />
                <span className="font-mono-data text-[11.5px] font-semibold text-[#111214] dark:text-[#F5F4F0]">
                  Room 89X-402 • Direct
                </span>
              </div>

              <svg viewBox="0 0 240 64" className="w-full h-16 overflow-visible" fill="none" aria-hidden="true">
                <path
                  d="M6 46 Q120 2 234 46"
                  className="stroke-[#E8E6DF] dark:stroke-white/15"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                />
                <motion.path
                  d="M6 46 Q120 2 234 46"
                  stroke="#FF4757"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  initial={{ pathLength: 0.28, pathOffset: 0 }}
                  animate={tier === 'full' ? { pathOffset: [0, 1] } : undefined}
                  transition={{ duration: 2.2, repeat: Infinity, ease: 'linear' }}
                />
              </svg>

              <AnimatePresence>
                {packetInFlight === 'message' && (
                  <motion.div
                    key={`fly-msg-${messageCount}`}
                    initial={{ x: -85, y: 12, scale: 0.78, opacity: 0 }}
                    animate={{ x: 85, y: 4, scale: 1, opacity: 1 }}
                    exit={{ opacity: 0, scale: 0.75 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                    className="absolute top-[42%] z-20 inline-flex items-center gap-1.5 bg-[#FFE66D] text-[#111214] border border-[#F5D645] rounded-full px-3 py-1 text-[11.5px] font-semibold shadow-md whitespace-nowrap"
                    aria-hidden="true"
                  >
                    <MessageSquare size={11} />
                    <span>Message</span>
                  </motion.div>
                )}
                {packetInFlight === 'video' && (
                  <motion.div
                    key={`fly-vid-${videoRunCount}`}
                    initial={{ x: -85, y: 12, scale: 0.78, opacity: 0 }}
                    animate={{ x: 85, y: 4, scale: 1, opacity: 1 }}
                    exit={{ opacity: 0, scale: 0.75 }}
                    transition={{ type: 'spring', stiffness: 240, damping: 19 }}
                    className="absolute top-[42%] z-20 inline-flex items-center gap-1.5 bg-[#FF4757] text-white rounded-full px-3 py-1 text-[11.5px] font-semibold shadow-md whitespace-nowrap"
                    aria-hidden="true"
                  >
                    <Film size={11} />
                    <span>Trip_4K_Raw.mp4</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="mt-5 flex flex-col items-center gap-2">
                <motion.button
                  type="button"
                  onClick={triggerMessageDemo}
                  whileTap={{ scale: 0.96 }}
                  data-testid="demo-send-message"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F3EFE6] dark:bg-[#191A20] hover:bg-[#EAE4D7] dark:hover:bg-[#23252D] border border-[#E8E6DF] dark:border-white/10 px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer shadow-[0_2px_0_#E8E6DF] dark:shadow-[0_2px_0_rgba(255,255,255,0.08)] active:translate-y-[1px] active:shadow-none transition whitespace-nowrap"
                >
                  <span>Send a chat 💬</span>
                </motion.button>

                <motion.button
                  type="button"
                  onClick={triggerVideoDemo}
                  whileTap={{ scale: 0.96 }}
                  data-testid="demo-send-video"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F3EFE6] dark:bg-[#191A20] hover:bg-[#EAE4D7] dark:hover:bg-[#23252D] border border-[#E8E6DF] dark:border-white/10 px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer shadow-[0_2px_0_#E8E6DF] dark:shadow-[0_2px_0_rgba(255,255,255,0.08)] active:translate-y-[1px] active:shadow-none transition whitespace-nowrap"
                >
                  <span>Drop a 4K video 🎥</span>
                </motion.button>

                <motion.button
                  type="button"
                  onClick={triggerReactionDemo}
                  whileTap={{ scale: 0.96 }}
                  data-testid="demo-react-burst"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFFBEB] dark:bg-[#231F16] hover:bg-[#FEF3C7] dark:hover:bg-[#2E281B] border border-[#FDE68A] dark:border-[#FFE66D]/25 px-3.5 py-1.5 text-[12.5px] font-semibold text-[#111214] dark:text-[#FFE66D] cursor-pointer shadow-[0_2px_0_#FDE68A] dark:shadow-none active:translate-y-[1px] transition whitespace-nowrap"
                >
                  <span>React 🔥</span>
                </motion.button>
              </div>
            </div>

            {/* Wide 16:10 Laptop Display */}
            <motion.div
              style={tier === 'full' ? { x: laptopConvergeX } : undefined}
              className="relative w-full"
            >
              {/* Friendly Pop-Up 3: Cobalt-Accented Transfer Pill Near Laptop */}
              {tier === 'full' && (
                <motion.div
                  data-testid="hero-floating-popup"
                  initial={{ opacity: 0, y: 14, scale: 0.94 }}
                  animate={{ opacity: 1, y: [0, -6, 0], scale: 1 }}
                  whileHover={{ scale: 1.05, rotate: 1.2, y: -4 }}
                  transition={{
                    opacity: { duration: 0.45, delay: 0.45 },
                    scale: { duration: 0.45, delay: 0.45 },
                    y: { duration: 5.5, repeat: Infinity, ease: 'easeInOut', delay: 0.7 },
                  }}
                  className="hidden min-[1180px]:inline-flex items-center gap-2 absolute -right-4 -top-6 z-30 bg-white/95 dark:bg-[#191A20]/95 backdrop-blur-md text-[#111214] dark:text-[#F5F4F0] border border-[#DCE3F4] dark:border-[#4B6BFF]/35 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold shadow-[0_14px_34px_-12px_rgba(37,70,255,0.22)] whitespace-nowrap cursor-default"
                >
                  <span className="w-2 h-2 rounded-full bg-[#2546FF] dark:bg-[#4B6BFF] shrink-0" aria-hidden="true" />
                  <span className="font-mono-data text-[12px]">Goa_Reel_4K.mp4 · 4.8 GB done ✨</span>
                </motion.div>
              )}

              {/* Friendly Pop-Up 4: Soft Coral Bubble Near Laptop */}
              {tier === 'full' && (
                <motion.div
                  data-testid="hero-floating-popup"
                  initial={{ opacity: 0, y: 14, scale: 0.94 }}
                  animate={{ opacity: 1, y: [0, -6, 0], scale: 1 }}
                  whileHover={{ scale: 1.05, rotate: -1.4, y: -4 }}
                  transition={{
                    opacity: { duration: 0.45, delay: 0.65 },
                    scale: { duration: 0.45, delay: 0.65 },
                    y: { duration: 6.0, repeat: Infinity, ease: 'easeInOut', delay: 1.4 },
                  }}
                  className="hidden min-[1180px]:inline-flex items-center gap-2 absolute -right-5 -bottom-3 z-30 bg-[#FFF1F2] dark:bg-[#2A151B] text-[#111214] dark:text-[#FFE4E6] border border-[#FECDD3] dark:border-[#FF5464]/35 rounded-2xl px-3.5 py-2 text-[12.5px] font-semibold shadow-[0_14px_34px_-12px_rgba(255,71,87,0.2)] whitespace-nowrap cursor-default"
                >
                  <Link2 size={14} className="text-[#FF4757] dark:text-[#FF5464]" strokeWidth={2.2} aria-hidden="true" />
                  <span>Wait, full 4K?! Link copied 🔗</span>
                </motion.div>
              )}

              <div className="aspect-[16/10] w-full bg-[#111214] dark:bg-[#191B20] rounded-t-[24px] rounded-b-[10px] p-[11px] shadow-[0_38px_90px_-22px_rgba(17,18,20,0.26)] dark:shadow-[0_38px_90px_-22px_rgba(0,0,0,0.7)] border border-[#2B2E36] flex flex-col">
                <div className="mx-auto w-1.5 h-1.5 rounded-full bg-[#3A3D46] mb-2 shrink-0" aria-hidden="true" />

                <div className="flex-1 bg-white dark:bg-[#141519] rounded-[14px] p-5 flex flex-col justify-between overflow-hidden">
                  <div className="flex items-center justify-between pb-3 border-b border-[#E8E6DF] dark:border-white/10">
                    <div className="flex items-center gap-2">
                      <Wifi size={14} className="text-[#10B981]" aria-hidden="true" />
                      <span className="text-[13px] font-bold text-[#111214] dark:text-[#F5F4F0]">Laptop Workspace</span>
                    </div>
                    <span className="font-mono-data text-[11px] font-semibold text-[#52555C] dark:text-[#A1A3AA] bg-[#F3EFE6] dark:bg-[#1D1F26] px-2.5 py-0.5 rounded-full">
                      0 bytes in cloud
                    </span>
                  </div>

                  <div className="grid grid-cols-12 gap-3 my-auto">
                    <div className="col-span-12 bg-[#F3EFE6] dark:bg-[#1D1F26] rounded-2xl p-3.5 flex items-center gap-3.5">
                      <SunsetThumb size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[13.5px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate">
                            Trip_4K_Raw.mp4{' '}
                            <span className="font-mono-data font-normal text-[#52555C] dark:text-[#A1A3AA] text-[12px]">
                              • 4.8 GB
                            </span>
                          </span>
                          <span
                            className="font-mono-data text-[12px] font-semibold inline-flex items-center gap-1 shrink-0"
                            data-testid="hero-video-percent"
                          >
                            {videoProgress === 100 ? (
                              <span className="inline-flex items-center gap-1 text-[#10B981]">
                                <CheckCircle2 size={13} />
                                100%
                              </span>
                            ) : (
                              <span className="text-[#FF4757] dark:text-[#FF5464]">{videoProgress}% • 68 MB/s</span>
                            )}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-white dark:bg-[#111214] overflow-hidden">
                          <motion.div
                            className="h-full rounded-full bg-[#FF4757] dark:bg-[#FF5464]"
                            initial={false}
                            animate={{ width: `${videoProgress}%` }}
                            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="col-span-6 bg-[#F3EFE6] dark:bg-[#1D1F26] border border-[#E8E6DF] dark:border-white/10 rounded-xl p-2.5 flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-[#2546FF] dark:bg-[#4B6BFF] flex items-center justify-center text-white shrink-0">
                        <ImageIcon size={13} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-bold text-[#111214] dark:text-[#F5F4F0] truncate">Trip_Photos.zip</div>
                        <div className="font-mono-data text-[10px] text-[#10B981]">Verified ready</div>
                      </div>
                    </div>

                    <div className="col-span-6 bg-[#FFE66D] rounded-xl p-2.5 flex items-center justify-between gap-2">
                      <span className="font-mono-data text-[11.5px] text-[#111214] truncate">
                        stay.example.com
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyUrl}
                        aria-label="Copy link"
                        className="w-6 h-6 rounded-md bg-white/90 flex items-center justify-center text-[#111214] hover:bg-white cursor-pointer border-0 shrink-0"
                      >
                        {copiedLink ? <Check size={12} className="text-[#10B981]" /> : <Copy size={12} />}
                      </button>
                    </div>
                  </div>

                  <div className="relative flex flex-col gap-2 pt-2 border-t border-[#E8E6DF] dark:border-white/10">
                    <div className="self-start bg-[#F1F5F9] dark:bg-[#23262F] rounded-2xl rounded-bl-sm px-3.5 py-2 text-[12.5px] font-medium text-[#111214] dark:text-[#F5F4F0]">
                      Sending the raw clips!
                    </div>

                    <div className="relative self-end flex items-center gap-2">
                      {/* Playful Floating 3-Emoji Reaction Burst */}
                      <AnimatePresence>
                        {showReactionBurst && (
                          <motion.div
                            key={`react-${reactionRunId}`}
                            data-testid="hero-reaction-burst"
                            initial={{ opacity: 0, y: 6, scale: 0.7 }}
                            animate={{ opacity: 1, y: -30, scale: 1 }}
                            exit={{ opacity: 0, y: -44, scale: 0.8 }}
                            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                            className="pointer-events-none absolute -top-3 right-2 flex items-center gap-1.5 bg-white dark:bg-[#1C1E26] border border-[#E8E6DF] dark:border-white/15 rounded-full px-2.5 py-0.5 shadow-md text-[13px] z-20"
                          >
                            <span>🔥</span>
                            <span>⚡</span>
                            <span>🙌</span>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {typingInFlight ? (
                        <div className="bg-[#FFFBEB] dark:bg-[#232018] border border-[#FDE68A] dark:border-[#FFE66D]/25 rounded-2xl rounded-br-sm px-3.5 py-2 inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#111214] dark:bg-[#FFE66D] animate-bounce" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[#111214] dark:bg-[#FFE66D] animate-bounce [animation-delay:110ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[#111214] dark:bg-[#FFE66D] animate-bounce [animation-delay:220ms]" />
                        </div>
                      ) : (
                        <AnimatePresence mode="popLayout">
                          <motion.div
                            key={`laptop-msg-${messageCount}`}
                            initial={{ opacity: 0, y: 8, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                            className="bg-[#FFE66D] rounded-2xl rounded-br-sm px-3.5 py-2 text-[12.5px] font-semibold text-[#111214]"
                            data-testid="hero-live-bubble"
                          >
                            {activeChatQuip}
                          </motion.div>
                        </AnimatePresence>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              <div className="mx-auto w-[96%] h-2.5 rounded-b-xl bg-gradient-to-b from-[#D5D3CB] to-[#B8B5AC] dark:from-[#2C2E36] dark:to-[#1B1D22] shadow-xs" aria-hidden="true" />
            </motion.div>
          </motion.div>

          {/* Smartphone Lite Card (<1024px) */}
          <div className="lg:hidden bg-white dark:bg-[#141519] border border-[#E8E6DF] dark:border-white/10 rounded-[22px] p-4 shadow-[0_18px_42px_-16px_rgba(17,18,20,0.12)] flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E8E6DF] dark:border-white/10 whitespace-nowrap">
              <span className="font-mono-data text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0]">
                Room 89X-402
              </span>
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#111214] dark:text-[#F5F4F0] shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                Live
              </span>
            </div>

            <div className="bg-[#F3EFE6] dark:bg-[#1D1F26] rounded-2xl p-3 flex items-center gap-3">
              <SunsetThumb size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[12.5px] mb-1">
                  <span className="font-bold text-[#111214] dark:text-[#F5F4F0] truncate">Trip_4K_Raw.mp4</span>
                  <span
                    className="font-mono-data text-[11px] font-semibold text-[#FF4757] dark:text-[#FF5464] shrink-0"
                    data-testid="mobile-video-percent"
                  >
                    {videoProgress}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white dark:bg-[#111214] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#FF4757] dark:bg-[#FF5464] transition-all duration-300"
                    style={{ width: `${videoProgress}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 text-[12.5px]">
              <div className="self-start bg-[#F1F5F9] dark:bg-[#23262F] rounded-2xl rounded-bl-sm px-3 py-2 text-[#111214] dark:text-[#F5F4F0]">
                Sending the raw clips!
              </div>
              <div className="self-end bg-[#FFE66D] rounded-2xl rounded-br-sm px-3 py-2 font-semibold text-[#111214]">
                {activeChatQuip}
              </div>
            </div>

            <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={triggerMessageDemo}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3EFE6] dark:bg-[#1D1F26] border border-[#E8E6DF] dark:border-white/10 px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer active:scale-[0.97]"
              >
                <span>Send a chat 💬</span>
              </button>
              <button
                type="button"
                onClick={triggerVideoDemo}
                data-testid="mobile-demo-send-video"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3EFE6] dark:bg-[#1D1F26] border border-[#E8E6DF] dark:border-white/10 px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] dark:text-[#F5F4F0] cursor-pointer active:scale-[0.97]"
              >
                <span>Drop a 4K video 🎥</span>
              </button>
              <button
                type="button"
                onClick={triggerReactionDemo}
                className="inline-flex items-center gap-1 rounded-xl bg-[#FFFBEB] dark:bg-[#231F16] border border-[#FDE68A] dark:border-[#FFE66D]/25 px-3 py-2 text-[12.5px] font-semibold text-[#111214] dark:text-[#FFE66D] cursor-pointer active:scale-[0.97]"
              >
                <span>React 🔥</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
