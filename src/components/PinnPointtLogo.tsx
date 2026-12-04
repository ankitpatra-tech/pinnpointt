import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

interface PinnPointtLogoProps {
  size?: number;
  isConnecting?: boolean;
  hovered?: boolean;
  className?: string;
}

export const PinnPointtLogo: React.FC<PinnPointtLogoProps> = ({
  size = 28,
  isConnecting = false,
  hovered = false,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      whileHover={prefersReduced || isConnecting ? undefined : { scale: 1.04 }}
      transition={{ type: 'spring', stiffness: 260, damping: 20 }}
    >
      <rect
        width="32"
        height="32"
        rx="8"
        fill="#090A0F"
        stroke="rgba(255,255,255,0.12)"
        strokeWidth="1"
      />
      <circle
        cx="16"
        cy="16"
        r="11.5"
        stroke="#FF4F00"
        strokeOpacity="0.3"
        strokeWidth="1.2"
      />

      {/* Outer opposing arcs: align on mount, rotate 90deg on hover, or orbit smoothly while connecting */}
      <motion.g
        style={{ originX: '16px', originY: '16px' }}
        initial={prefersReduced ? false : { rotate: -45, opacity: 0.35 }}
        animate={
          prefersReduced
            ? { rotate: 0, opacity: 1 }
            : isConnecting
              ? { rotate: 360, opacity: 1 }
              : { rotate: hovered ? 90 : 0, opacity: 1 }
        }
        transition={
          isConnecting && !prefersReduced
            ? { duration: 2.4, repeat: Infinity, ease: 'linear' }
            : hovered && !prefersReduced
              ? { type: 'spring', stiffness: 260, damping: 20 }
              : { duration: 0.6, ease: [0.22, 1, 0.36, 1] }
        }
      >
        <path
          d="M8 16C8 11.5817 11.5817 8 16 8"
          stroke="#F8FAFC"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <path
          d="M24 16C24 20.4183 20.4183 24 16 24"
          stroke="#F8FAFC"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
      </motion.g>

      {/* Center Signal Orange Pinpoint */}
      <motion.circle
        cx="16"
        cy="16"
        r="3.4"
        className="fill-[#FF4F00] dark:fill-[#FF5A1F]"
        style={{ originX: '16px', originY: '16px' }}
        initial={prefersReduced ? false : { scale: 0.8 }}
        animate={
          prefersReduced
            ? { scale: 1 }
            : isConnecting
              ? { scale: [1, 1.24, 1] }
              : { scale: [0.85, 1.15, 1] }
        }
        transition={
          isConnecting && !prefersReduced
            ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.6, ease: [0.22, 1, 0.36, 1] }
        }
      />
    </motion.svg>
  );
};
