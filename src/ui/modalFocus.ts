/**
 * Shared accessible modal keyboard focus-trap and focus-restoration helper.
 */

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function attachModalFocusTrap(
  dialog: HTMLElement,
  onEscape: () => void,
): () => void {
  const previousFocused =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      onEscape();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  window.addEventListener('keydown', handleKeydown);

  return () => {
    window.removeEventListener('keydown', handleKeydown);
    if (previousFocused && previousFocused.isConnected) {
      previousFocused.focus();
    }
  };
}
