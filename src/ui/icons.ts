/**
 * PinnPointt Design System — Bespoke Phosphor-Modeled Vector Iconography
 * Actively referenced inline SVG helpers for vanilla modal/viewer modules.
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

export function iconTerminal(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<polyline points="40 64 112 128 40 192" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <line x1="120" y1="192" x2="216" y2="192" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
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

export function iconDownload(opts?: IconOptions): string {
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

export function iconMail(opts?: IconOptions): string {
  const s = opts?.size ?? 16;
  return pSvg(
    `<rect x="32" y="56" width="192" height="144" rx="12" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
     <polyline points="224 56 128 144 32 56" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
    s,
    opts?.className
  );
}
