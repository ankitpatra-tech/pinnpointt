import React, { Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, MotionConfig, motion, useScroll } from 'framer-motion';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { ThemeProvider, useTheme } from '../context/ThemeProvider';
import { usePerformanceTier } from '../hooks/usePerformanceTier';
import { openDocModal, type DocTab } from '../ui/legalModal';
import { MagneticButton } from './components/MagneticButton';
import { PinnPointtLogo } from '../components/PinnPointtLogo';
import { HeroStage } from './components/HeroStage';
import { MarqueeRibbon } from './components/MarqueeRibbon';

const ComparisonSection = lazy(() =>
  import('./components/ComparisonSection').then((m) => ({ default: m.ComparisonSection })),
);
const ProductStorySection = lazy(() =>
  import('./components/ProductStorySection').then((m) => ({ default: m.ProductStorySection })),
);
const SafetySection = lazy(() =>
  import('./components/SafetySection').then((m) => ({ default: m.SafetySection })),
);
const RoadmapSection = lazy(() =>
  import('./components/RoadmapSection').then((m) => ({ default: m.RoadmapSection })),
);
const FaqFounderFooter = lazy(() =>
  import('./components/FaqFounderFooter').then((m) => ({ default: m.FaqFounderFooter })),
);

// Preserve direct ?room=XXXXXX (and optional #k=<secret> fragment) deep-link redirect behavior
const searchParams = new URLSearchParams(window.location.search);
const incomingRoom = searchParams.get('room');
const cleanIncomingRoom = incomingRoom ? incomingRoom.replace(/\s+/g, '').toUpperCase() : '';
if (cleanIncomingRoom && /^[A-Z0-9]{6,8}$/.test(cleanIncomingRoom)) {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const rawSecret = hashParams.get('k')?.trim() || '';
  const hashSuffix = /^[A-Za-z0-9_-]{16,64}$/.test(rawSecret) ? `#k=${rawSecret}` : '';
  window.location.replace(`/app?room=${encodeURIComponent(cleanIncomingRoom)}${hashSuffix}`);
}

const NAV_ITEMS = [
  ['#how-it-works', 'How it works'],
  ['#safety', 'Safety'],
  ['#roadmap', 'Roadmap'],
] as const;

const WebsiteShell: React.FC = () => {
  const tier = usePerformanceTier();
  const { theme, toggleTheme } = useTheme();
  const { scrollYProgress } = useScroll();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [wipingToApp, setWipingToApp] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [logoHovered, setLogoHovered] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const navigateToApp = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    if (wipingToApp) return;
    setWipingToApp(true);

    try {
      window.localStorage.setItem('pinnpointt-theme', theme);
      window.localStorage.setItem('pinnpointt_theme', theme);
      window.sessionStorage.setItem('pp-launch-glide', '1');
    } catch {
      // Ignore storage error
    }

    window.setTimeout(() => {
      window.location.assign('/app');
    }, tier === 'full' ? 380 : 180);
  };

  const handleOpenModal = (tab: DocTab) => {
    openDocModal(tab);
  };

  return (
    <MotionConfig reducedMotion="user">
    <div
      data-performance-tier={tier}
      className="min-h-screen bg-white dark:bg-[#0E0F12] text-[#111214] dark:text-[#F5F4F0]"
    >
      {/* Flagship Muted Liquid-Glass Curtain Transition into /app */}
      <AnimatePresence mode="wait">
        {wipingToApp && (
          <motion.div
            key="launch-veil"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: tier === 'full' ? 0.28 : 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-[9998] bg-white/90 dark:bg-[#0E0F12]/90 backdrop-blur-md flex flex-col items-center justify-center gap-4 pointer-events-none"
            aria-hidden="true"
          >
            <motion.div
              initial={tier === 'full' ? { scale: 0.96, opacity: 0, y: 8 } : { opacity: 0 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
              className="w-20 h-20 rounded-[22px] bg-white dark:bg-[#191A22] border border-black/10 dark:border-white/15 shadow-xl flex items-center justify-center"
            >
              <PinnPointtLogo size={46} isConnecting />
            </motion.div>
            <motion.span
              initial={tier === 'full' ? { opacity: 0, y: 6 } : { opacity: 0 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, duration: 0.22 }}
              className="font-mono-data text-[12px] font-semibold tracking-wide text-[#52555C] dark:text-[#A1A3AA]"
            >
              Opening private room...
            </motion.span>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={tier === 'full' ? { opacity: 0, y: 8 } : false}
        animate={wipingToApp ? { scale: tier === 'full' ? 0.985 : 1, opacity: 0 } : { scale: 1, opacity: 1, y: 0 }}
        transition={{ duration: tier === 'full' ? 0.28 : 0.14, ease: [0.22, 1, 0.36, 1] }}
      >

      {/* Skip to main content link for keyboard users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[10000] focus:rounded-full focus:bg-[#111214] focus:text-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:outline-none focus:ring-2 focus:ring-[#FF4F00]"
      >
        Skip to main content
      </a>

      {/* Sticky Editorial Glass Navbar */}
      <header className="sticky top-0 z-50 backdrop-blur-md bg-white/85 dark:bg-[#0E0F12]/85 border-b border-[#E8E6DF] dark:border-white/10">
        {tier === 'full' && (
          <motion.div
            aria-hidden="true"
            data-testid="scroll-progress-hairline"
            style={{ scaleX: scrollYProgress }}
            className="h-[2px] w-full ltr:origin-left rtl:origin-right bg-[#FF4F00] dark:bg-[#FF5A1F]"
          />
        )}
        <div data-testid="website-nav-inner" className="w-[94vw] max-w-[1520px] mx-auto h-16 flex items-center justify-between gap-2.5 sm:gap-6">
          <motion.a
            href="/"
            onMouseEnter={() => setLogoHovered(true)}
            onMouseLeave={() => setLogoHovered(false)}
            whileTap={{ scale: 0.96 }}
            className="group inline-flex items-center gap-2.5 text-[#111214] dark:text-[#F5F4F0] no-underline shrink-0"
          >
            <PinnPointtLogo size={28} hovered={logoHovered} />
            <span className="text-lg font-extrabold tracking-tight text-[#111214] dark:text-[#F5F4F0]">
              PinnPointt
            </span>
          </motion.a>

          <nav
            onMouseLeave={() => setHoveredNav(null)}
            className="hidden md:flex items-center gap-2"
            aria-label="Primary Navigation"
          >
            {NAV_ITEMS.map(([href, label]) => {
              const isHovered = hoveredNav === href;
              return (
                <motion.a
                  key={href}
                  href={href}
                  onMouseEnter={() => setHoveredNav(href)}
                  whileTap={{ scale: 0.96 }}
                  className="relative px-4 py-1.5 rounded-full text-[14px] font-medium text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  {isHovered && tier === 'full' && (
                    <motion.span
                      layoutId="nav-hover-pill"
                      transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
                      className="absolute inset-0 rounded-full bg-[#F3EFE6] dark:bg-[#1E2028] -z-10"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </motion.a>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {/* Tactile Spring Sun/Moon Toggle */}
            <motion.button
              type="button"
              onClick={(e) => toggleTheme(e)}
              whileTap={{ scale: 0.96 }}
              data-testid="website-theme-toggle"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-9 h-9 rounded-full bg-[#F3EFE6] dark:bg-[#191A20] border border-[#E8E6DF] dark:border-white/10 text-[#111214] dark:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <AnimatePresence mode="wait" initial={false}>
                {theme === 'dark' ? (
                  <motion.span
                    key="icon-sun"
                    initial={tier === 'full' ? { rotate: -60, scale: 0.7, opacity: 0 } : { opacity: 0 }}
                    animate={{ rotate: 0, scale: 1, opacity: 1 }}
                    exit={tier === 'full' ? { rotate: 60, scale: 0.7, opacity: 0 } : { opacity: 0 }}
                    transition={tier === 'full' ? { type: 'spring', duration: 0.3, bounce: 0 } : { duration: 0.12 }}
                    className="inline-flex"
                  >
                    <Sun size={15} strokeWidth={2.2} aria-hidden="true" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="icon-moon"
                    initial={tier === 'full' ? { rotate: 60, scale: 0.7, opacity: 0 } : { opacity: 0 }}
                    animate={{ rotate: 0, scale: 1, opacity: 1 }}
                    exit={tier === 'full' ? { rotate: -60, scale: 0.7, opacity: 0 } : { opacity: 0 }}
                    transition={tier === 'full' ? { type: 'spring', duration: 0.3, bounce: 0 } : { duration: 0.12 }}
                    className="inline-flex"
                  >
                    <Moon size={15} strokeWidth={2.2} aria-hidden="true" />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>

            <div className="hidden sm:inline-flex">
              <MagneticButton
                href="/app"
                onClick={navigateToApp}
                tier={tier}
                size="sm"
                dataTestId="nav-start-sharing"
              >
                Open a room
              </MagneticButton>
            </div>

            <button
              id="nav-toggle-btn"
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              aria-label="Toggle navigation menu"
              aria-expanded={drawerOpen}
              className="nav-mobile-toggle md:hidden w-9 h-9 rounded-xl bg-white dark:bg-[#191A20] border border-[#E8E6DF] dark:border-white/10 text-[#111214] dark:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
            >
              {drawerOpen ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {drawerOpen && (
            <motion.nav
              id="site-nav-links"
              initial={tier === 'full' ? { opacity: 0, y: -6 } : { opacity: 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={tier === 'full' ? { opacity: 0, y: -6 } : { opacity: 0 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="mobile-open md:hidden bg-white dark:bg-[#0E0F12] border-t border-[#E8E6DF] dark:border-white/10 px-6 py-2 flex flex-col"
              aria-label="Mobile Navigation"
            >
              {[
                ['#how-it-works', 'How it works'],
                ['#safety', 'Safety'],
                ['#roadmap', 'Roadmap'],
              ].map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  onClick={() => setDrawerOpen(false)}
                  className="py-3 text-[14.5px] font-medium text-[#111214] dark:text-[#F5F4F0] no-underline border-b border-[#E8E6DF] dark:border-white/10"
                >
                  {label}
                </a>
              ))}
              <a
                href="/app"
                onClick={(e) => {
                  setDrawerOpen(false);
                  navigateToApp(e);
                }}
                data-testid="mobile-nav-start-sharing"
                className="sm:hidden mt-2 mb-1 inline-flex items-center justify-center rounded-full bg-[#111214] dark:bg-[#F5F4F0] text-white dark:text-[#0E0F12] px-4 py-2.5 text-[14px] font-semibold no-underline"
              >
                Open a room
              </a>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main id="main-content" className="overflow-x-hidden">
        <HeroStage tier={tier} onStartSharing={navigateToApp} />
        <MarqueeRibbon tier={tier} />
        <Suspense fallback={<div id="comparison" className="min-h-[420px]" aria-hidden="true" />}>
          <ComparisonSection tier={tier} />
        </Suspense>
        <Suspense fallback={<div id="how-it-works" className="min-h-[420px]" aria-hidden="true" />}>
          <ProductStorySection tier={tier} />
        </Suspense>
        <Suspense fallback={<div id="safety" className="min-h-[420px]" aria-hidden="true" />}>
          <SafetySection tier={tier} />
        </Suspense>
        <Suspense fallback={<div id="roadmap" className="min-h-[420px]" aria-hidden="true" />}>
          <RoadmapSection tier={tier} />
        </Suspense>
        <Suspense fallback={<div id="faq" className="min-h-[420px]" aria-hidden="true" />}>
          <FaqFounderFooter tier={tier} onStartSharing={navigateToApp} onOpenModal={handleOpenModal} />
        </Suspense>
      </main>
      </motion.div>
    </div>
    </MotionConfig>
  );
};

const rootEl = document.getElementById('website-root');
if (rootEl) {
  createRoot(rootEl).render(
    <ThemeProvider>
      <WebsiteShell />
    </ThemeProvider>,
  );
}
