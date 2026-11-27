/**
 * PinnPointt Design System — Bespoke Phosphor-Modeled Vector Iconography
 * Refined 1.6px optical strokes, clean geometric terminals, duotone wells,
 * and active-weight solid fills for navigation states. Zero external deps.
 */

export interface IconOptions {
  size?: number;
  className?: string;
  duotone?: boolean;
  filled?: boolean;
}

function pSvg(paths: string, size = 16, className = 'svg-icon', viewBox = '0 0 256 256'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}" fill="none" class="${className}">${paths}</svg>`;
}

export function iconLogo(size = 28): string {
  return `<svg class="pp-logo-svg pinnpointt-logo svg-icon brand-mark" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="PinnPointt Logo">
    <circle cx="16" cy="16" r="13" stroke="currentColor" stroke-opacity="0.16" stroke-width="1.25"/>
    <path class="pp-arc-a logo-arc-a" d="M7 16C7 11.0294 11.0294 7 16 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    <path class="pp-arc-b logo-arc-b" d="M25 16C25 20.9706 20.9706 25 16 25" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    <circle class="pp-core-dot logo-core" cx="16" cy="16" r="3.4" fill="currentColor"/>
  </svg>`;
}

export function iconDownloadReceive(opts?: IconOptions): string {
  const s = opts?.size ?? 20;
  const duotone = opts?.duotone
    ? `<rect x="40" y="144" width="176" height="64" rx="12" fill="currentColor" fill-opacity="0.12"/>`
    : '';
  return pSvg(
    `${duotone}
    <path d="M128,32V144" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
    <polyline points="88 104 128 144 168 104" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M216,144v48a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V144" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconKey(opts?: IconOptions): string {
  return iconDownloadReceive(opts);
}

export function iconQrCode(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  const duotone = opts?.duotone
    ? `<rect x="48" y="48" width="64" height="64" rx="8" fill="currentColor" fill-opacity="0.14"/>
       <rect x="48" y="144" width="64" height="64" rx="8" fill="currentColor" fill-opacity="0.14"/>
       <rect x="144" y="48" width="64" height="64" rx="8" fill="currentColor" fill-opacity="0.14"/>`
    : '';
  return pSvg(
    `${duotone}
    <rect x="48" y="48" width="64" height="64" rx="10" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="48" y="144" width="64" height="64" rx="10" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="144" y="48" width="64" height="64" rx="10" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="144" y1="144" x2="144" y2="176" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
    <polyline points="144 208 176 208 176 144" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="176" y1="160" x2="208" y2="160" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
    <line x1="208" y1="192" x2="208" y2="208" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconRefresh(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M197.67,186.37a88.16,88.16,0,0,1-147.23-29.51" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M58.33,69.63a88.16,88.16,0,0,1,147.23,29.51" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="176 96 208 96 208 64" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="80 160 48 160 48 192" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconGlobe(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<circle cx="128" cy="128" r="96" stroke="currentColor" stroke-width="16"/>
     <line x1="37.46" y1="96" x2="218.54" y2="96" stroke="currentColor" stroke-width="16"/>
     <line x1="37.46" y1="160" x2="218.54" y2="160" stroke="currentColor" stroke-width="16"/>
     <ellipse cx="128" cy="128" rx="40" ry="93.42" stroke="currentColor" stroke-width="16"/>`,
    s,
    opts?.className
  );
}

export function iconCamera(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M208,208H48a16,16,0,0,1-16-16V80A16,16,0,0,1,48,64H80L96,40h64l16,24h32a16,16,0,0,1,16,16V192A16,16,0,0,1,208,208Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <circle cx="128" cy="132" r="36" stroke="currentColor" stroke-width="16"/>`,
    s,
    opts?.className
  );
}

export function iconRocket(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M137.45,187.45l-24,24a8,8,0,0,1-11.31,0L44.55,153.86a8,8,0,0,1,0-11.31l24-24C108.3,78.8,176.29,48.13,205.51,50.49,207.87,79.71,177.2,147.7,137.45,187.45Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <circle cx="152" cy="104" r="14" fill="currentColor"/>`,
    s,
    opts?.className
  );
}

export function iconZap(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<polygon points="160 16 144 96 208 120 96 240 112 160 48 136 160 16" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconShield(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  const duotone = opts?.duotone
    ? `<path d="M216,112V56a8,8,0,0,0-8-8H48a8,8,0,0,0-8,8v56c0,96,88,120,88,120S216,208,216,112Z" fill="currentColor" fill-opacity="0.14"/>`
    : '';
  return pSvg(
    `${duotone}
     <path d="M216,112V56a8,8,0,0,0-8-8H48a8,8,0,0,0-8,8v56c0,96,88,120,88,120S216,208,216,112Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconLock(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  const duotone = opts?.duotone
    ? `<rect x="40" y="88" width="176" height="128" rx="12" fill="currentColor" fill-opacity="0.14"/>`
    : '';
  return pSvg(
    `${duotone}
     <rect x="40" y="88" width="176" height="128" rx="12" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M88,88V56a40,40,0,0,1,80,0V88" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconFolder(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  if (opts?.filled) {
    return pSvg(
      `<path d="M216,72H131.31L104,44.69A15.86,15.86,0,0,0,92.69,40H40A16,16,0,0,0,24,56V200a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V88A16,16,0,0,0,216,72Z" fill="currentColor"/>`,
      s,
      opts?.className
    );
  }
  const duotone = opts?.duotone
    ? `<path d="M98.34,50.34,128,80H32V56a8,8,0,0,1,8-8H92.69A8,8,0,0,1,98.34,50.34Z" fill="currentColor" fill-opacity="0.14"/>`
    : '';
  return pSvg(
    `${duotone}
     <path d="M216.89,208H39.38A7.4,7.4,0,0,1,32,200.62V56a8,8,0,0,1,8-8H92.69a8,8,0,0,1,5.65,2.34L128,80h88a8,8,0,0,1,8,8V200.89A7.11,7.11,0,0,1,216.89,208Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconHardDrive(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  if (opts?.filled) {
    return pSvg(
      `<path d="M224,64H32A16,16,0,0,0,16,80v96a16,16,0,0,0,16,16H224a16,16,0,0,0,16-16V80A16,16,0,0,0,224,64Zm-40,76a12,12,0,1,1,12-12A12,12,0,0,1,184,140Z" fill="currentColor"/>`,
      s,
      opts?.className
    );
  }
  return pSvg(
    `<rect x="24" y="64" width="208" height="128" rx="14" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <circle cx="184" cy="128" r="12" fill="currentColor"/>`,
    s,
    opts?.className
  );
}

export function iconWifi(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M107.31,166.12a32,32,0,0,1,41.38,0" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M68.69,130.69a84,84,0,0,1,118.62,0" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M30.06,95.27a136,136,0,0,1,195.88,0" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <circle cx="128" cy="200" r="12" fill="currentColor"/>`,
    s,
    opts?.className
  );
}

export function iconCheck(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<polyline points="40 144 96 200 224 72" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconX(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<line x1="200" y1="56" x2="56" y2="200" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="200" y1="200" x2="56" y2="56" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconPause(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<rect x="156" y="40" width="44" height="176" rx="10" stroke="currentColor" stroke-width="16"/>
     <rect x="56" y="40" width="44" height="176" rx="10" stroke="currentColor" stroke-width="16"/>`,
    s,
    opts?.className
  );
}

export function iconPlay(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M232.4,114.49,88.32,26.35a16,16,0,0,0-16.2-.3A15.86,15.86,0,0,0,64,39.87V216.13A15.94,15.94,0,0,0,80,232a16.07,16.07,0,0,0,8.36-2.35L232.4,141.51a15.81,15.81,0,0,0,0-27Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconCopy(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<rect x="40" y="88" width="128" height="128" rx="12" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M88,88V48a8,8,0,0,1,8-8H208a8,8,0,0,1,8,8V160a8,8,0,0,1-8,8H168" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconSun(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<circle cx="128" cy="128" r="52" stroke="currentColor" stroke-width="16"/>
     <line x1="128" y1="36" x2="128" y2="20" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="128" y1="220" x2="128" y2="236" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="63" y1="63" x2="51.6" y2="51.6" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="193" y1="193" x2="204.4" y2="204.4" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="36" y1="128" x2="20" y2="128" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="220" y1="128" x2="236" y2="128" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="63" y1="193" x2="51.6" y2="204.4" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="193" y1="63" x2="204.4" y2="51.6" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconMoon(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M108.11,28.11A96.09,96.09,0,0,0,227.89,147.89,96,96,0,1,1,108.11,28.11Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconPaperclip(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M198.63,115.31,108.28,205.66a48,48,0,0,1-67.88-67.88L142.06,36.12a32,32,0,0,1,45.25,45.25L85.66,183a16,16,0,0,1-22.63-22.63L153.37,70" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconSend(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M227.32,28.68a16,16,0,0,0-15.66-4.08l-192,56a16,16,0,0,0-2.49,29.8l85.07,42.53,42.53,85.07a16,16,0,0,0,29.8-2.49l56-192A16,16,0,0,0,227.32,28.68Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="156" y1="100" x2="102.24" y2="153.76" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconUsers(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<circle cx="88" cy="108" r="52" stroke="currentColor" stroke-width="16"/>
     <path d="M155.4,57.9A54.44,54.44,0,0,1,168,56a52,52,0,0,1,0,104,54.44,54.44,0,0,1-12.6-1.9" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M16,197.4a88,88,0,0,1,144,0" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M168,160a87.89,87.89,0,0,1,72,37.4" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconTerminal(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<polyline points="40 64 112 128 40 192" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="120" y1="192" x2="216" y2="192" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconArrowRight(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<line x1="40" y1="128" x2="216" y2="128" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="144 56 216 128 144 200" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconEye(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M128,56C48,56,16,128,16,128s32,72,112,72,112-72,112-72S208,56,128,56Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <circle cx="128" cy="128" r="36" stroke="currentColor" stroke-width="16"/>`,
    s,
    opts?.className
  );
}

export function iconEyeOff(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<line x1="48" y1="40" x2="208" y2="216" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M154.91,157.6A40,40,0,0,1,101.09,98.4" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M208,172.81c19.55-18.67,32-44.81,32-44.81S208,56,128,56a126,126,0,0,0-20.68,1.68" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M74,68.6C33.23,89.24,16,128,16,128s32,72,112,72a118.05,118.05,0,0,0,54-12.6" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconDownload(opts?: IconOptions): string {
  return iconDownloadReceive(opts);
}

export function iconFileText(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  const duotone = opts?.duotone
    ? `<polygon points="152 32 152 88 208 88 152 32" fill="currentColor" fill-opacity="0.16"/>`
    : '';
  return pSvg(
    `${duotone}
     <path d="M200,224H56a8,8,0,0,1-8-8V40a8,8,0,0,1,8-8h96l56,56V216A8,8,0,0,1,200,224Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="152 32 152 88 208 88" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="96" y1="136" x2="160" y2="136" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="96" y1="168" x2="160" y2="168" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconFile(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  const duotone = opts?.duotone
    ? `<polygon points="152 32 152 88 208 88 152 32" fill="currentColor" fill-opacity="0.16"/>`
    : '';
  return pSvg(
    `${duotone}
     <path d="M200,224H56a8,8,0,0,1-8-8V40a8,8,0,0,1,8-8h96l56,56V216A8,8,0,0,1,200,224Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="152 32 152 88 208 88" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconAlertTriangle(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M114.15,39.89l-88,152A16,16,0,0,0,40,216H216a16,16,0,0,0,13.85-24l-88-152A16,16,0,0,0,114.15,39.89Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="128" y1="104" x2="128" y2="144" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <circle cx="128" cy="180" r="10" fill="currentColor"/>`,
    s,
    opts?.className
  );
}

export function iconAlertCircle(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<circle cx="128" cy="128" r="96" stroke="currentColor" stroke-width="16"/>
     <line x1="128" y1="80" x2="128" y2="136" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <circle cx="128" cy="172" r="10" fill="currentColor"/>`,
    s,
    opts?.className
  );
}

export function iconHelpCircle(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<circle cx="128" cy="128" r="96" stroke="currentColor" stroke-width="16"/>
     <path d="M128,144v-8a28,28,0,1,0-28-28" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <circle cx="128" cy="180" r="10" fill="currentColor"/>`,
    s,
    opts?.className
  );
}

export function iconInfo(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<circle cx="128" cy="128" r="96" stroke="currentColor" stroke-width="16"/>
     <polyline points="120 120 128 120 128 176 136 176" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <circle cx="128" cy="84" r="10" fill="currentColor"/>`,
    s,
    opts?.className
  );
}

export function iconSparkles(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M128,24,148.5,87.5,212,108,148.5,128.5,128,192,107.5,128.5,44,108,107.5,87.5Z" stroke="currentColor" stroke-width="16" stroke-linejoin="round"/>
     <line x1="196" y1="168" x2="196" y2="216" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="172" y1="192" x2="220" y2="192" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconSmartphone(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<rect x="64" y="24" width="128" height="208" rx="16" stroke="currentColor" stroke-width="16"/>
     <line x1="112" y1="56" x2="144" y2="56" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconMonitor(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<rect x="32" y="48" width="192" height="144" rx="16" stroke="currentColor" stroke-width="16"/>
     <line x1="160" y1="224" x2="96" y2="224" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconCloud(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M80,128A80,80,0,1,1,160,208H72A56,56,0,1,1,85.92,97.74" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconShare(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  if (opts?.filled) {
    return pSvg(
      `<path d="M208,112v88a16,16,0,0,1-16,16H64a16,16,0,0,1-16-16V112a16,16,0,0,1,16-16H88v48a8,8,0,0,0,16,0V96h48v48a8,8,0,0,0,16,0V96h24A16,16,0,0,1,208,112Z" fill="currentColor" fill-opacity="0.22"/>
       <path d="M176,104h24a8,8,0,0,1,8,8v96a8,8,0,0,1-8,8H56a8,8,0,0,1-8-8V112a8,8,0,0,1,8-8H80" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
       <polyline points="88 64 128 24 168 64" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
       <line x1="128" y1="24" x2="128" y2="144" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`,
      s,
      opts?.className
    );
  }
  const duotone = opts?.duotone
    ? `<rect x="40" y="144" width="176" height="64" rx="12" fill="currentColor" fill-opacity="0.10"/>`
    : '';
  return pSvg(
    `${duotone}
     <path d="M176,104h24a8,8,0,0,1,8,8v96a8,8,0,0,1-8,8H56a8,8,0,0,1-8-8V112a8,8,0,0,1,8-8H80" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="88 64 128 24 168 64" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="128" y1="24" x2="128" y2="144" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconEdit(opts?: IconOptions): string {
  const s = opts?.size ?? 14;
  return pSvg(
    `<path d="M92.69,216H48a8,8,0,0,1-8-8V163.31a8,8,0,0,1,2.34-5.65L165.66,34.34a8,8,0,0,1,11.31,0L221.66,79a8,8,0,0,1,0,11.31L98.34,213.66A8,8,0,0,1,92.69,216Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="136" y1="64" x2="192" y2="120" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconScale(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<line x1="128" y1="40" x2="128" y2="216" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="104" y1="216" x2="152" y2="216" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="56" y1="88" x2="200" y2="56" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M24,168c0,17.67,20,24,32,24s32-6.33,32-24L56,88Z" stroke="currentColor" stroke-width="16" stroke-linejoin="round"/>
     <path d="M168,136c0,17.67,20,24,32,24s32-6.33,32-24L200,56Z" stroke="currentColor" stroke-width="16" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconMail(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<rect x="32" y="56" width="192" height="144" rx="12" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="224 56 128 144 32 56" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconMessageSquare(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  if (opts?.filled) {
    return pSvg(
      `<path d="M216,48H40A16,16,0,0,0,24,64V224a15.84,15.84,0,0,0,9.25,14.5A16.05,16.05,0,0,0,40,240a15.89,15.89,0,0,0,10.25-3.78L82.78,208H216a16,16,0,0,0,16-16V64A16,16,0,0,0,216,48Z" fill="currentColor"/>`,
      s,
      opts?.className
    );
  }
  return pSvg(
    `<path d="M45.15,230.11A8,8,0,0,1,32,224V64a8,8,0,0,1,8-8H216a8,8,0,0,1,8,8V192a8,8,0,0,1-8,8H80Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconCpu(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<rect x="48" y="48" width="160" height="160" rx="12" stroke="currentColor" stroke-width="16"/>
     <rect x="96" y="96" width="64" height="64" rx="4" stroke="currentColor" stroke-width="16"/>
     <line x1="104" y1="24" x2="104" y2="48" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="152" y1="24" x2="152" y2="48" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="104" y1="208" x2="104" y2="232" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="152" y1="208" x2="152" y2="232" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="208" y1="104" x2="232" y2="104" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="208" y1="152" x2="232" y2="152" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="24" y1="104" x2="48" y2="104" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="24" y1="152" x2="48" y2="152" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconActivity(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<polyline points="24 128 56 128 96 40 160 208 200 128 232 128" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconUpload(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  const duotone = opts?.duotone
    ? `<rect x="40" y="144" width="176" height="64" rx="12" fill="currentColor" fill-opacity="0.12"/>`
    : '';
  return pSvg(
    `${duotone}
     <polyline points="88 88 128 48 168 88" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="128" y1="48" x2="128" y2="152" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M216,152v48a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V152" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconChevronDown(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<polyline points="48 96 128 176 208 96" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}

export function iconVolume(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M80,168H32a8,8,0,0,1-8-8V96a8,8,0,0,1,8-8H80l72-56V224Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M190.63,105.37a32,32,0,0,1,0,45.26" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <path d="M213.25,82.75a64,64,0,0,1,0,90.5" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconVolumeX(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<path d="M80,168H32a8,8,0,0,1-8-8V96a8,8,0,0,1,8-8H80l72-56V224Z" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="232" y1="104" x2="184" y2="152" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="232" y1="152" x2="184" y2="104" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconLinkBroken(opts?: IconOptions): string {
  const s = opts?.size ?? 24;
  return pSvg(
    `<path d="M140.14,173.49l-14.63,14.63a44,44,0,0,1-62.22-62.23L80.22,109" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M115.86,82.51l14.63-14.63a44,44,0,0,1,62.22,62.23L175.78,147" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="192" y1="208" x2="192" y2="184" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="216" y1="184" x2="192" y2="184" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="64" y1="48" x2="64" y2="72" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>
     <line x1="40" y1="72" x2="64" y2="72" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    s,
    opts?.className
  );
}

export function iconArrowLeft(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<line x1="216" y1="128" x2="40" y2="128" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="112 56 40 128 112 200" stroke="currentColor" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}
