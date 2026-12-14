import React, { useEffect, useRef, useState } from 'react';
import { motion, useInView } from 'framer-motion';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';

interface EditorialHeadingProps {
  as?: 'h1' | 'h2';
  tier: PerformanceTier;
  className?: string;
  children: React.ReactNode;
}

/**
 * Masked editorial reveal that never stays stuck at `opacity: 0`:
 * uses `useInView` (`amount: 'some'`) paired with scroll-past verification
 * so fast wheel flings and tall-viewport renders reveal headings reliably.
 */
export const EditorialHeading: React.FC<EditorialHeadingProps> = ({
  as = 'h2',
  tier,
  className = '',
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef, {
    once: true,
    amount: 'some',
    margin: '0px 0px -20px 0px',
  });
  const [revealed, setRevealed] = useState(as === 'h1' || tier === 'lite');

  useEffect(() => {
    if (revealed || inView) {
      if (!revealed) setRevealed(true);
      return;
    }

    const checkPassedOrVisible = () => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 40) {
        setRevealed(true);
      }
    };

    checkPassedOrVisible();
    window.addEventListener('scroll', checkPassedOrVisible, { passive: true });
    return () => window.removeEventListener('scroll', checkPassedOrVisible);
  }, [inView, revealed]);

  const transition =
    tier === 'full'
      ? { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const }
      : { duration: 0.22 };

  if (as === 'h1') {
    return (
      <div ref={containerRef} className="overflow-hidden pb-1">
        <motion.h1
          initial={tier === 'full' ? { y: 28, opacity: 0 } : { opacity: 1 }}
          animate={{ y: 0, opacity: 1 }}
          transition={transition}
          className={className}
        >
          {children}
        </motion.h1>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="overflow-hidden pb-1">
      <motion.h2
        initial={tier === 'full' ? { y: 28, opacity: 0 } : { opacity: 1 }}
        animate={revealed ? { y: 0, opacity: 1 } : undefined}
        whileInView={{ y: 0, opacity: 1 }}
        viewport={{ once: true, amount: 'some', margin: '0px 0px -20px 0px' }}
        transition={transition}
        className={className}
      >
        {children}
      </motion.h2>
    </div>
  );
};
