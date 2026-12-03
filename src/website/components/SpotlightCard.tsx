import React, { useState } from 'react';
import { motion } from 'framer-motion';
import type { PerformanceTier } from '../../hooks/usePerformanceTier';

interface SpotlightCardProps {
  tier: PerformanceTier;
  className?: string;
  children: React.ReactNode;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({ tier, className = '', children }) => {
  const [coords, setCoords] = useState({ x: 50, y: 50, active: false });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tier !== 'full') return;
    const rect = e.currentTarget.getBoundingClientRect();
    setCoords({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      active: true,
    });
  };

  const handleMouseLeave = () => {
    setCoords((prev) => ({ ...prev, active: false }));
  };

  return (
    <motion.div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      whileHover={tier === 'full' ? { y: -4 } : undefined}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={`relative overflow-hidden ${className}`}
    >
      {tier === 'full' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: coords.active ? 1 : 0,
            background: `radial-gradient(280px circle at ${coords.x}px ${coords.y}px, rgba(37, 70, 255, 0.08), transparent 72%)`,
          }}
        />
      )}
      <div className="relative z-10 h-full flex flex-col">{children}</div>
    </motion.div>
  );
};
