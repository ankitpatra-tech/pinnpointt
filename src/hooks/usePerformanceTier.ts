import { useEffect, useState } from 'react';

export type PerformanceTier = 'full' | 'lite';

function evaluatePerformanceTier(): PerformanceTier {
  if (typeof window === 'undefined') return 'lite';

  const hasFinePointer = window.matchMedia('(pointer: fine)').matches;
  const isWideDesktop = window.innerWidth >= 1024;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 4;

  if (hasFinePointer && isWideDesktop && !prefersReducedMotion && cores >= 4) {
    return 'full';
  }
  return 'lite';
}

/**
 * Classifies runtime device capability into `'full'` (desktop kinetic 3D tilt,
 * magnetics, ambient flows) or `'lite'` (smartphones, touch devices, small screens,
 * low core count, or reduced-motion preference).
 */
export function usePerformanceTier(): PerformanceTier {
  const [tier, setTier] = useState<PerformanceTier>(() => evaluatePerformanceTier());

  useEffect(() => {
    const pointerQuery = window.matchMedia('(pointer: fine)');
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const update = () => setTier(evaluatePerformanceTier());
    update();

    window.addEventListener('resize', update, { passive: true });
    pointerQuery.addEventListener('change', update);
    motionQuery.addEventListener('change', update);

    return () => {
      window.removeEventListener('resize', update);
      pointerQuery.removeEventListener('change', update);
      motionQuery.removeEventListener('change', update);
    };
  }, []);

  return tier;
}
