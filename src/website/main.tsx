import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, motion, useScroll } from 'framer-motion';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { ThemeProvider, useTheme } from '../context/ThemeProvider';
import { usePerformanceTier } from '../hooks/usePerformanceTier';
import { openDocModal, type DocTab } from '../ui/legalModal';
import { MagneticButton } from './components/MagneticButton';
import { HeroStage } from './components/HeroStage';
import { ComparisonSection } from './components/ComparisonSection';
import { ProductStorySection } from './components/ProductStorySection';
import { SafetySection } from './components/SafetySection';
import { RoadmapSection } from './components/RoadmapSection';
import { FaqFounderFooter } from './components/FaqFounderFooter';

// Preserve direct ?room=XXXX deep-link redirect behavior
const searchParams = new URLSearchParams(window.location.search);
const incomingRoom = searchParams.get('room');
if (incomingRoom && /^[A-Za-z0-9]{4,8}$/.test(incomingRoom.replace(/\s+/g, ''))) {
  window.location.replace(`/app?room=${encodeURIComponent(incomingRoom.replace(/\s+/g, '').toUpperCase())}`);
}

const PinnPointtLogo: React.FC = () => (
  <svg width="28" height="28" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#090A0F" className="stroke-white/10" strokeWidth="1" />
    <circle cx="16" cy="16" r="11.5" stroke="#38BDF8" strokeOpacity="0.3" strokeWidth="1.2" />
    <path d="M8 16C8 11.5817 11.5817 8 16 8" stroke="#F8FAFC" strokeWidth="2.3" strokeLinecap="round" />
    <path d="M24 16C24 20.4183 20.4183 24 16 24" stroke="#F8FAFC" strokeWidth="2.3" strokeLinecap="round" />
    <circle cx="16" cy="16" r="3.3" fill="#38BDF8" />
  </svg>
);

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

  const navigateToApp = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    if (wipingToApp) return;
    setWipingToApp(true);

    try {
      window.localStorage.setItem('pinnpointt-theme', theme);
      window.localStorage.setItem('pinnpointt_theme', theme);
    } catch {
      // Ignore storage error
    }

    window.setTimeout(() => {
      window.location.assign('/app');
    }, tier === 'full' ? 290 : 150);
  };

  const handleOpenModal = (tab: DocTab) => {
    openDocModal(tab);
  };

  return (
    <div
      data-performance-tier={tier}
      className="min-h-screen bg-white dark:bg-[#0E0F12] text-[#111214] dark:text-[#F5F4F0]"
    >
      {/* Silky 300ms Matte Wipe Route Transition into /app */}
      <AnimatePresence>
        {wipingToApp && (
          <motion.div
            key="matte-wipe-overlay"
            initial={{ clipPath: 'circle(0% at 50% 45%)', opacity: 0.96 }}
            animate={{ clipPath: 'circle(150% at 50% 45%)', opacity: 1 }}
            transition={{ duration: tier === 'full' ? 0.3 : 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-[9998] bg-[#111214] dark:bg-[#08090B] pointer-events-none"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Sticky Editorial Glass Navbar */}
      <header className="sticky top-0 z-50 backdrop-blur-md bg-white/80 dark:bg-[#0E0F12]/80 border-b border-[#E8E6DF] dark:border-white/10">
        {tier === 'full' && (
          <motion.div
            aria-hidden="true"
            data-testid="scroll-progress-hairline"
            style={{ scaleX: scrollYProgress }}
            className="h-[2px] w-full origin-left bg-gradient-to-r from-[#FF4757] via-[#2546FF] to-[#FF4757]"
          />
        )}
        <div data-testid="website-nav-inner" className="max-w-[1400px] w-[92vw] mx-auto h-16 flex items-center justify-between gap-2.5 sm:gap-6">
          <motion.a
            href="/"
            whileHover={tier === 'full' ? { scale: 1.02 } : undefined}
            whileTap={{ scale: 0.98 }}
            className="group inline-flex items-center gap-2.5 text-[#111214] dark:text-[#F5F4F0] no-underline shrink-0"
          >
            <motion.span
              className="inline-flex"
              whileHover={tier === 'full' ? { rotate: 18 } : undefined}
              transition={{ type: 'spring', stiffness: 320, damping: 18 }}
            >
              <PinnPointtLogo />
            </motion.span>
            <span className="text-lg font-extrabold tracking-tight text-[#111214] dark:text-[#F5F4F0]">
              PinnPointt
            </span>
            <span className="hidden sm:inline-flex text-[10px] font-bold tracking-[0.06em] uppercase text-[#52555C] dark:text-[#A1A3AA] bg-[#F3EFE6] dark:bg-[#191A20] border border-[#E8E6DF] dark:border-white/10 rounded-full px-2 py-0.5 leading-tight">
              BETA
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
                  className="relative px-4 py-1.5 rounded-full text-[14px] font-medium text-[#52555C] dark:text-[#A1A3AA] hover:text-[#111214] dark:hover:text-[#F5F4F0] no-underline transition-colors"
                >
                  {isHovered && tier === 'full' && (
                    <motion.span
                      layoutId="nav-hover-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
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
              whileTap={{ scale: 0.92 }}
              data-testid="website-theme-toggle"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-9 h-9 rounded-full bg-[#F3EFE6] dark:bg-[#191A20] border border-[#E8E6DF] dark:border-white/10 text-[#111214] dark:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <AnimatePresence mode="wait" initial={false}>
                {theme === 'dark' ? (
                  <motion.span
                    key="icon-sun"
                    initial={{ rotate: -60, scale: 0.7, opacity: 0 }}
                    animate={{ rotate: 0, scale: 1, opacity: 1 }}
                    exit={{ rotate: 60, scale: 0.7, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                    className="inline-flex"
                  >
                    <Sun size={15} strokeWidth={2.2} aria-hidden="true" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="icon-moon"
                    initial={{ rotate: 60, scale: 0.7, opacity: 0 }}
                    animate={{ rotate: 0, scale: 1, opacity: 1 }}
                    exit={{ rotate: -60, scale: 0.7, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 22 }}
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
              className="nav-mobile-toggle md:hidden w-9 h-9 rounded-xl bg-white dark:bg-[#191A20] border border-[#E8E6DF] dark:border-white/10 text-[#111214] dark:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer"
            >
              {drawerOpen ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {drawerOpen && (
            <motion.nav
              id="site-nav-links"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="mobile-open md:hidden overflow-hidden bg-white dark:bg-[#0E0F12] border-t border-[#E8E6DF] dark:border-white/10 px-6 py-2 flex flex-col"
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
                  className="py-3 text-[14.5px] font-medium text-[#111214] dark:text-[#F5F4F0] no-underline border-b border-[#E8E6DF] dark:border-white/10 last:border-b-0"
                >
                  {label}
                </a>
              ))}
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main>
        <HeroStage tier={tier} onStartSharing={navigateToApp} />
        <ComparisonSection tier={tier} />
        <ProductStorySection tier={tier} />
        <SafetySection tier={tier} />
        <RoadmapSection tier={tier} />
        <FaqFounderFooter tier={tier} onStartSharing={navigateToApp} onOpenModal={handleOpenModal} />
      </main>
    </div>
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
