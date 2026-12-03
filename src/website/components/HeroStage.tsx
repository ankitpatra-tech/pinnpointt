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
  FolderArchive,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Send,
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
  const stageRef = useRef<HTMLDivElement>(null);
  const [packetInFlight, setPacketInFlight] = useState<PacketKind>(null);
  const [messageCount, setMessageCount] = useState(1);
  const [videoProgress, setVideoProgress] = useState(100);
  const [videoRunCount, setVideoRunCount] = useState(1);
  const [copiedLink, setCopiedLink] = useState(false);

  // Scroll-linked parallax across outer margin tokens & hardware stage (desktop 'full' tier only)
  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRootRef,
    offset: ['start start', 'end start'],
  });
  const marginFloatSlow = useTransform(heroScroll, [0, 1], [0, -56]);
  const marginFloatFast = useTransform(heroScroll, [0, 1], [0, -96]);
  const marginFloatDown = useTransform(heroScroll, [0, 1], [0, 32]);

  const { scrollYProgress: stageScroll } = useScroll({
    target: stageRef,
    offset: ['start end', 'end start'],
  });
  const phoneParallaxY = useTransform(stageScroll, [0, 1], [14, -36]);
  const laptopParallaxY = useTransform(stageScroll, [0, 1], [28, -14]);
  const scrollTiltX = useTransform(stageScroll, [0, 1], [4, -4]);

  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const smoothX = useSpring(mouseX, { stiffness: 160, damping: 24 });
  const smoothY = useSpring(mouseY, { stiffness: 160, damping: 24 });
  const pointerRotateY = useTransform(smoothX, [-0.5, 0.5], [-4.5, 4.5]);
  const pointerRotateX = useTransform(smoothY, [-0.5, 0.5], [3.5, -3.5]);

  const triggerMessageDemo = () => {
    setPacketInFlight('message');
    window.setTimeout(() => {
      setMessageCount((c) => c + 1);
      setPacketInFlight((curr) => (curr === 'message' ? null : curr));
    }, 520);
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
      className="relative overflow-hidden bg-white pt-10 pb-20 sm:pt-16 sm:pb-28 border-b border-[#E8E6DF]"
    >
      {/* Floating Outer Desktop Margin Tokens (Strict >= 1280px & 'full' tier ONLY) */}
      {tier === 'full' && (
        <div
          className="hidden xl:block pointer-events-none absolute inset-0 max-w-[1440px] mx-auto"
          aria-hidden="true"
        >
          {/* Left Flank: Signal Coral 4K .MP4 Chip */}
          <motion.div
            data-testid="hero-margin-chip"
            style={{ y: marginFloatSlow }}
            whileHover={{ y: -4 }}
            className="pointer-events-auto absolute top-24 left-6 inline-flex items-center gap-2 rounded-2xl bg-[#FF4757] text-white px-3.5 py-2 shadow-[0_14px_30px_-10px_rgba(255,71,87,0.45)] -rotate-6 cursor-default"
          >
            <Film size={14} strokeWidth={2.3} />
            <span className="font-mono-data text-[12px] font-bold">4K .MP4</span>
          </motion.div>

          {/* Left Flank: Warm Butter Chat Chip */}
          <motion.div
            data-testid="hero-margin-chip"
            style={{ y: marginFloatFast }}
            whileHover={{ y: -4 }}
            className="pointer-events-auto absolute top-[21rem] left-10 inline-flex items-center gap-2 rounded-2xl rounded-bl-sm bg-[#FFE66D] text-[#111214] border border-[#F5D645] px-4 py-2 text-[12.5px] font-bold shadow-[0_14px_28px_-12px_rgba(17,18,20,0.16)] rotate-3 cursor-default"
          >
            <MessageSquare size={13} strokeWidth={2.2} />
            <span>&ldquo;On my way!&rdquo;</span>
          </motion.div>

          {/* Right Flank: Klein Cobalt Raw Photo Tile */}
          <motion.div
            data-testid="hero-margin-chip"
            style={{ y: marginFloatDown }}
            whileHover={{ y: -4 }}
            className="pointer-events-auto absolute top-20 right-8 inline-flex items-center gap-2 rounded-2xl bg-[#2546FF] text-white px-3.5 py-2 shadow-[0_14px_30px_-10px_rgba(37,70,255,0.42)] rotate-6 cursor-default"
          >
            <ImageIcon size={14} strokeWidth={2.2} />
            <span className="text-[12.5px] font-bold">Raw Photo</span>
          </motion.div>

          {/* Right Flank: Crisp Link Chip */}
          <motion.div
            data-testid="hero-margin-chip"
            style={{ y: marginFloatSlow }}
            whileHover={{ y: -4 }}
            className="pointer-events-auto absolute top-52 right-12 inline-flex items-center gap-2 rounded-2xl bg-[#F3EFE6] border border-[#E8E6DF] text-[#111214] px-3.5 py-2 shadow-sm -rotate-3 cursor-default"
          >
            <Link2 size={13} className="text-[#2546FF]" />
            <span className="font-mono-data text-[11.5px] font-semibold">Link</span>
          </motion.div>

          {/* Right Flank: Clean .ZIP File Badge */}
          <motion.div
            data-testid="hero-margin-chip"
            style={{ y: marginFloatFast }}
            whileHover={{ y: -4 }}
            className="pointer-events-auto absolute top-[24rem] right-8 inline-flex items-center gap-2 rounded-2xl bg-white border border-[#E8E6DF] text-[#111214] px-3.5 py-2 shadow-[0_12px_26px_-10px_rgba(17,18,20,0.12)] rotate-3 cursor-default"
          >
            <FolderArchive size={13} className="text-[#FF4757]" />
            <span className="font-mono-data text-[11.5px] font-bold">.ZIP</span>
          </motion.div>
        </div>
      )}

      <div className="relative z-10 max-w-7xl mx-auto px-6 lg:px-12">
        {/* Centered Headline */}
        <div className="text-center max-w-4xl mx-auto">
          <p className="inline-flex items-center justify-center gap-2 text-[13px] font-medium text-[#565961] m-0 mb-5">
            <span
              className={`w-2 h-2 rounded-full bg-[#10B981] shrink-0 ${
                tier === 'full' ? 'animate-pulse' : ''
              }`}
              aria-hidden="true"
            />
            <span>Free forever • Browser to browser • No sign-up</span>
          </p>

          <EditorialHeading
            as="h1"
            tier={tier}
            className="hero-title text-[2.75rem] sm:text-[4.35rem] lg:text-[5.25rem] font-extrabold leading-[1.01] tracking-[-0.03em] text-[#111214] m-0 mb-5"
          >
            Send anything. Chat <span className="font-editorial-serif font-normal">live</span>
            <span className="text-[#FF4757]">.</span>
          </EditorialHeading>

          <motion.p
            initial={tier === 'full' ? { opacity: 0, y: 12 } : { opacity: 1 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08 }}
            className="text-[16px] sm:text-[18px] leading-[1.6] text-[#565961] max-w-xl mx-auto m-0 mb-8"
          >
            Full-quality photos, huge videos, links, and live messages straight between your devices. Private, free, and gone the moment you close the tab.
          </motion.p>

          <div className="flex flex-wrap items-center justify-center gap-4 mb-12 sm:mb-16">
            <MagneticButton
              href="/app"
              onClick={onStartSharing}
              tier={tier}
              size="lg"
              dataTestId="hero-start-sharing"
            >
              Start Sharing
            </MagneticButton>
            <a
              href="#how-it-works"
              className="inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-[#565961] hover:text-[#111214] no-underline px-2 py-2 transition-colors"
            >
              <span>See how it works</span>
              <ArrowDown size={15} strokeWidth={2.2} aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Wide Unboxed 3D Hardware Stage */}
        <div
          ref={stageRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          style={tier === 'full' ? { perspective: 1500 } : undefined}
          className="relative w-full"
        >
          <motion.div
            style={
              tier === 'full'
                ? {
                    rotateX: pointerRotateX,
                    rotateY: pointerRotateY,
                    transformStyle: 'preserve-3d',
                  }
                : undefined
            }
            className="hidden lg:grid lg:grid-cols-[260px_minmax(150px,1fr)_580px] xl:grid-cols-[276px_minmax(180px,1fr)_640px] items-center gap-2 py-4"
          >
            {/* Tall Modern Smartphone (9:17) */}
            <motion.div
              style={
                tier === 'full'
                  ? { y: phoneParallaxY, rotateX: scrollTiltX }
                  : undefined
              }
              className="aspect-[9/17] w-full bg-[#111214] rounded-[42px] p-[9px] shadow-[0_34px_75px_-18px_rgba(17,18,20,0.28)] border border-[#2B2E36] flex flex-col"
            >
              <div className="mx-auto w-14 h-1 rounded-full bg-[#2B2E36] my-2 shrink-0" aria-hidden="true" />

              <div className="flex-1 bg-white rounded-[31px] p-4 flex flex-col justify-between overflow-hidden">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#565961] pb-3 mb-3 border-b border-[#E8E6DF]">
                    <span className="text-[#111214] font-bold">Phone</span>
                    <span className="inline-flex items-center gap-1.5 text-[#111214]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                      Paired
                    </span>
                  </div>

                  <div className="bg-[#F3EFE6] border border-[#E8E6DF] rounded-2xl p-2.5 flex items-center gap-2.5 mb-2.5">
                    <OceanThumb />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-bold text-[#111214] truncate">Trip_Photos.zip</div>
                      <div className="font-mono-data text-[10.5px] text-[#565961]">420 MB • Raw</div>
                    </div>
                    <CheckCircle2 size={15} className="text-[#10B981] shrink-0" />
                  </div>

                  <div className="bg-white border border-[#E8E6DF] rounded-2xl p-2.5 flex items-center gap-2.5 shadow-xs mb-3">
                    <SunsetThumb size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-bold text-[#111214] truncate">Sunset_4K.mp4</div>
                      <div className="font-mono-data text-[10.5px] text-[#FF4757] font-semibold">
                        1.8 GB • 68 MB/s
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="self-start bg-[#F1F5F9] rounded-2xl rounded-bl-sm px-3 py-2 text-[11.5px] text-[#111214] leading-snug">
                    Ready whenever you are
                  </div>
                  <div className="self-end bg-[#FFE66D] rounded-2xl rounded-br-sm px-3 py-2 text-[11.5px] font-semibold text-[#111214] leading-snug">
                    Sending the raw clips!
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Open-Space Floating Connection Arc & Tactile Switches */}
            <div className="relative flex flex-col items-center justify-center">
              <div className="z-10 inline-flex items-center gap-2 bg-white border border-[#E8E6DF] rounded-full px-3.5 py-1.5 shadow-[0_10px_28px_-10px_rgba(17,18,20,0.14)] mb-3 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-[#FF4757]" aria-hidden="true" />
                <span className="font-mono-data text-[11.5px] font-semibold text-[#111214]">
                  Room 89X-402 • Direct
                </span>
              </div>

              <svg viewBox="0 0 240 64" className="w-full h-16 overflow-visible" fill="none" aria-hidden="true">
                <path d="M6 46 Q120 2 234 46" stroke="#E8E6DF" strokeWidth="2" strokeDasharray="5 5" />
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
                    <span>Sunset_4K.mp4</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="mt-5 flex flex-col items-center gap-2">
                <motion.button
                  type="button"
                  onClick={triggerMessageDemo}
                  whileTap={{ scale: 0.97 }}
                  data-testid="demo-send-message"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F3EFE6] hover:bg-[#EAE4D7] border border-[#E8E6DF] px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] cursor-pointer shadow-[0_2px_0_#E8E6DF] active:translate-y-[1px] active:shadow-none transition whitespace-nowrap"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" aria-hidden="true" />
                  <Send size={12} className="text-[#111214]" aria-hidden="true" />
                  <span>Send a message</span>
                </motion.button>

                <motion.button
                  type="button"
                  onClick={triggerVideoDemo}
                  whileTap={{ scale: 0.97 }}
                  data-testid="demo-send-video"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F3EFE6] hover:bg-[#EAE4D7] border border-[#E8E6DF] px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] cursor-pointer shadow-[0_2px_0_#E8E6DF] active:translate-y-[1px] active:shadow-none transition whitespace-nowrap"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FF4757]" aria-hidden="true" />
                  <Film size={12} className="text-[#FF4757]" aria-hidden="true" />
                  <span>Drop a 4K video</span>
                </motion.button>
              </div>
            </div>

            {/* Wide 16:10 Laptop Display */}
            <motion.div
              style={
                tier === 'full'
                  ? { y: laptopParallaxY, rotateX: scrollTiltX }
                  : undefined
              }
              className="relative w-full"
            >
              <div className="aspect-[16/10] w-full bg-[#111214] rounded-t-[24px] rounded-b-[10px] p-[11px] shadow-[0_38px_90px_-22px_rgba(17,18,20,0.26)] border border-[#2B2E36] flex flex-col">
                <div className="mx-auto w-1.5 h-1.5 rounded-full bg-[#3A3D46] mb-2 shrink-0" aria-hidden="true" />

                <div className="flex-1 bg-white rounded-[14px] p-5 flex flex-col justify-between overflow-hidden">
                  <div className="flex items-center justify-between pb-3 border-b border-[#E8E6DF]">
                    <div className="flex items-center gap-2">
                      <Wifi size={14} className="text-[#10B981]" aria-hidden="true" />
                      <span className="text-[13px] font-bold text-[#111214]">Laptop Workspace</span>
                    </div>
                    <span className="font-mono-data text-[11px] font-semibold text-[#565961] bg-[#F3EFE6] px-2.5 py-0.5 rounded-full">
                      0 bytes in cloud
                    </span>
                  </div>

                  <div className="grid grid-cols-12 gap-3 my-auto">
                    <div className="col-span-12 bg-[#F3EFE6] rounded-2xl p-3.5 flex items-center gap-3.5">
                      <SunsetThumb size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[13.5px] font-bold text-[#111214] truncate">
                            Sunset_4K.mp4{' '}
                            <span className="font-mono-data font-normal text-[#565961] text-[12px]">
                              • 1.8 GB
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
                              <span className="text-[#FF4757]">{videoProgress}% • 68 MB/s</span>
                            )}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-white overflow-hidden">
                          <motion.div
                            className="h-full rounded-full bg-[#FF4757]"
                            initial={false}
                            animate={{ width: `${videoProgress}%` }}
                            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="col-span-6 bg-[#F3EFE6] border border-[#E8E6DF] rounded-xl p-2.5 flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-[#2546FF] flex items-center justify-center text-white shrink-0">
                        <ImageIcon size={13} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-bold text-[#111214] truncate">Trip_Photos.zip</div>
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

                  <div className="flex flex-col gap-2 pt-2 border-t border-[#E8E6DF]">
                    <div className="self-start bg-[#F1F5F9] rounded-2xl rounded-bl-sm px-3.5 py-2 text-[12.5px] font-medium text-[#111214]">
                      Sending the raw clips!
                    </div>

                    <AnimatePresence mode="popLayout">
                      <motion.div
                        key={`laptop-msg-${messageCount}`}
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                        className="self-end bg-[#E0F2FE] rounded-2xl rounded-br-sm px-3.5 py-2 text-[12.5px] font-medium text-[#111214]"
                        data-testid="hero-live-bubble"
                      >
                        Got them — dropping the link too {messageCount > 1 ? `(${messageCount})` : ''}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>
              </div>
              <div className="mx-auto w-[96%] h-2.5 rounded-b-xl bg-gradient-to-b from-[#D5D3CB] to-[#B8B5AC] shadow-xs" aria-hidden="true" />
            </motion.div>
          </motion.div>

          {/* Smartphone Lite Card (<1024px) */}
          <div className="lg:hidden bg-white border border-[#E8E6DF] rounded-[22px] p-4 shadow-[0_18px_42px_-16px_rgba(17,18,20,0.12)] flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E8E6DF] whitespace-nowrap">
              <span className="font-mono-data text-[12.5px] font-semibold text-[#111214]">
                Room 89X-402
              </span>
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#111214] shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                Live
              </span>
            </div>

            <div className="bg-[#F3EFE6] rounded-2xl p-3 flex items-center gap-3">
              <SunsetThumb size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[12.5px] mb-1">
                  <span className="font-bold text-[#111214] truncate">Sunset_4K.mp4</span>
                  <span
                    className="font-mono-data text-[11px] font-semibold text-[#FF4757] shrink-0"
                    data-testid="mobile-video-percent"
                  >
                    {videoProgress}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#FF4757] transition-all duration-300"
                    style={{ width: `${videoProgress}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 text-[12.5px]">
              <div className="self-start bg-[#F1F5F9] rounded-2xl rounded-bl-sm px-3 py-2 text-[#111214]">
                Sending the raw clips!
              </div>
              <div className="self-end bg-[#FFE66D] rounded-2xl rounded-br-sm px-3 py-2 font-medium text-[#111214]">
                Got them — dropping the link too {messageCount > 1 ? `(${messageCount})` : ''}
              </div>
            </div>

            <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={triggerMessageDemo}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3EFE6] border border-[#E8E6DF] px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] cursor-pointer active:scale-[0.97]"
              >
                <Send size={12} aria-hidden="true" />
                <span>Send a message</span>
              </button>
              <button
                type="button"
                onClick={triggerVideoDemo}
                data-testid="mobile-demo-send-video"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3EFE6] border border-[#E8E6DF] px-3.5 py-2 text-[12.5px] font-semibold text-[#111214] cursor-pointer active:scale-[0.97]"
              >
                <Film size={12} className="text-[#FF4757]" aria-hidden="true" />
                <span>Drop a 4K video</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
