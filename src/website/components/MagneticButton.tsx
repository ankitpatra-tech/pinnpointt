import React, { useRef } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';

interface MagneticButtonProps {
  href?: string;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  tier: PerformanceTier;
  children: React.ReactNode;
  variant?: 'primary' | 'ghost';
  size?: 'sm' | 'lg';
  className?: string;
  showArrow?: boolean;
  dataTestId?: string;
}

export const MagneticButton: React.FC<MagneticButtonProps> = ({
  href,
  onClick,
  tier,
  children,
  variant = 'primary',
  size = 'lg',
  className = '',
  showArrow = true,
  dataTestId,
}) => {
  const ref = useRef<HTMLAnchorElement & HTMLButtonElement>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 320, damping: 24, mass: 0.4 });
  const springY = useSpring(rawY, { stiffness: 320, damping: 24, mass: 0.4 });

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    if (tier !== 'full' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    rawX.set(dx * 0.16);
    rawY.set(dy * 0.16);
  };

  const handleMouseLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  const baseStyles =
    variant === 'primary'
      ? 'bg-[#111214] text-white hover:bg-[#23252A] border border-[#111214] dark:bg-[#F5F4F0] dark:text-[#0E0F12] dark:hover:bg-white dark:border-[#F5F4F0]'
      : 'bg-transparent text-[#52555C] hover:text-[#111214] dark:text-[#A1A3AA] dark:hover:text-[#F5F4F0] border border-transparent hover:bg-[#111214]/[0.04] dark:hover:bg-white/[0.06]';

  const sizeStyles =
    size === 'sm' ? 'px-4 py-2 text-[13.5px] gap-1.5' : 'px-6 py-3.5 text-[15px] gap-2';

  const classes = [
    'group inline-flex items-center justify-center rounded-full font-semibold whitespace-nowrap cursor-pointer transition-colors duration-150 select-none no-underline',
    baseStyles,
    sizeStyles,
    className,
  ].join(' ');

  const content = (
    <>
      <span>{children}</span>
      {showArrow && (
        <ArrowRight
          size={size === 'sm' ? 15 : 16}
          strokeWidth={2.2}
          className="transition-transform duration-200 group-hover:translate-x-1"
          aria-hidden="true"
        />
      )}
    </>
  );

  if (href) {
    return (
      <motion.a
        ref={ref as React.RefObject<HTMLAnchorElement>}
        href={href}
        onClick={onClick}
        onMouseMove={tier === 'full' ? handleMouseMove : undefined}
        onMouseLeave={tier === 'full' ? handleMouseLeave : undefined}
        whileHover={tier === 'full' ? { y: -1 } : undefined}
        whileTap={{ scale: 0.97 }}
        style={tier === 'full' ? { x: springX, y: springY } : undefined}
        className={classes}
        data-testid={dataTestId}
      >
        {content}
      </motion.a>
    );
  }

  return (
    <motion.button
      ref={ref as React.RefObject<HTMLButtonElement>}
      type="button"
      onClick={onClick}
      onMouseMove={tier === 'full' ? handleMouseMove : undefined}
      onMouseLeave={tier === 'full' ? handleMouseLeave : undefined}
      whileHover={tier === 'full' ? { y: -1 } : undefined}
      whileTap={{ scale: 0.97 }}
      style={tier === 'full' ? { x: springX, y: springY } : undefined}
      className={classes}
      data-testid={dataTestId}
    >
      {content}
    </motion.button>
  );
};
