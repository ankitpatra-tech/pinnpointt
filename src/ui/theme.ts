/**
 * PinnPointt Design System Theme Persistence (/app + shared across /)
 */

export type ThemeMode = 'dark' | 'light';

const UNIFIED_THEME_KEY = 'pinnpointt-theme';
const THEME_STORAGE_KEY = 'pinnpointt_theme';
const LEGACY_THEME_STORAGE_KEY = 'pinpoint_theme';

export function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const saved = (
    localStorage.getItem(UNIFIED_THEME_KEY) ||
    localStorage.getItem(THEME_STORAGE_KEY) ||
    localStorage.getItem(LEGACY_THEME_STORAGE_KEY)
  ) as ThemeMode | null;
  if (saved === 'light' || saved === 'dark') {
    return saved;
  }
  return 'dark';
}

export function applyTheme(mode: ThemeMode, persist = false): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', mode === 'dark');
  document.documentElement.setAttribute('data-theme', mode);
  if (persist) {
    localStorage.setItem(UNIFIED_THEME_KEY, mode);
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  }
}

export function toggleTheme(): ThemeMode {
  const current = (document.documentElement.getAttribute('data-theme') as ThemeMode) || 'dark';
  const next: ThemeMode = current === 'dark' ? 'light' : 'dark';
  applyTheme(next, true);
  return next;
}
