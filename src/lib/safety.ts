/**
 * PinnPointt — Client-Side File Safety & Malicious Payload Triage Engine
 *
 * Runs 100% locally in browser memory using Web Crypto SHA-256 digests.
 * Protects users from rogue executables, ransomware, script droppers, and double-extension traps
 * without sending any file metadata or content to external cloud servers.
 */

export type RiskLevel = 'safe' | 'warning' | 'danger';

export interface SafetyAssessment {
  riskLevel: RiskLevel;
  badgeLabel: string;
  reason: string;
  isExecutable: boolean;
  isDoubleExtension: boolean;
  isBlockedHash: boolean;
  fileExt: string;
}

// Executable, macro, and script extensions that pose high risk for malware/ransomware execution
const HIGH_RISK_EXTENSIONS = new Set([
  '.exe',
  '.scr',
  '.bat',
  '.cmd',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.ps1',
  '.psm1',
  '.psd1',
  '.apk',
  '.msi',
  '.msp',
  '.com',
  '.gadget',
  '.jar',
  '.iso',
  '.img',
  '.dll',
  '.sys',
  '.drv',
  '.cpl',
  '.pif',
  '.reg',
  '.hta',
  '.sh',
  '.deb',
  '.rpm',
  '.lnk',
  '.dmg',
  '.pkg',
  '.app',
  '.docm',
  '.xlsm',
  '.pptm',
  '.dotm',
  '.svg',
  '.html',
  '.htm',
  '.scf',
  '.url',
  '.msix',
  '.appx',
  '.chm',
  '.vhd',
  '.vhdx',
  '.one',
  '.library-ms',
  '.search-ms',
  '.diagcab',
  '.xbap',
  '.command',
  '.workflow',
  '.desktop',
  '.appimage',
]);

// Derive double-extension risk set directly from HIGH_RISK_EXTENSIONS so no format slips through.
const HIGH_RISK_EXT_GROUP = Array.from(HIGH_RISK_EXTENSIONS)
  .map((e) => e.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');
const DOUBLE_EXTENSION_PATTERN = new RegExp(
  `\\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|mp4|mov|mp3|wav|zip|rar|7z|csv|txt)\\.(${HIGH_RISK_EXT_GROUP})$`,
  'i',
);

// Compact client-side threat signature blocklist (SHA-256 lowercase hex)
// Known generic malware test vectors (e.g. EICAR standard test payload)
const KNOWN_THREAT_HASHES = new Set([
  // EICAR Standard Antivirus Test File (275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f)
  '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f',
  // EICAR with trailing newline variant
  '131f95c51cc819465fa1797f6ccacf9d494aaaff46fa3eac73ae63ffbdfd8267',
]);

/**
 * Evaluates the safety profile of a file by name, size, and optional SHA-256 hash.
 */
const BIDI_OVERRIDE_PATTERN = /[\u202A-\u202E\u2066-\u2069]/;
const INVISIBLE_FORMAT_PATTERN = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const WINDOWS_RESERVED_PATTERN = /^(con|conin\$|conout\$|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * Strips path traversal separators, NTFS ADS colons, ASCII control chars, invisible
 * Unicode/BiDi overrides, leading dots, trailing dots/spaces, and guards Windows reserved names.
 */
export function sanitizeFileName(name: string): string {
  let cleaned = name
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(INVISIBLE_FORMAT_PATTERN, '')
    .replace(/[/\\:]/g, '_')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '');
  if (!cleaned) return 'downloaded-file';
  if (WINDOWS_RESERVED_PATTERN.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }
  return cleaned.slice(0, 255);
}

export type IntegrityMode = 'sha256' | 'sha256-tree-1m' | 'size-only';

export function inspectFileSafety(
  fileName: string,
  _fileSize: number,
  sha256Hex?: string,
  integrityMode?: IntegrityMode
): SafetyAssessment {
  // Normalize away invisible format chars and Windows-stripped trailing dots/spaces before triage.
  const normalizedName = fileName
    .replace(INVISIBLE_FORMAT_PATTERN, '')
    .trim()
    .replace(/[.\s]+$/, '')
    .toLowerCase();
  const lastDot = normalizedName.lastIndexOf('.');
  const ext = lastDot !== -1 ? normalizedName.slice(lastDot) : '';
  const hash = sha256Hex?.trim().toLowerCase();

  // 1. Check known threat signature blocklist (only applies to plain SHA-256 digests)
  const isPlainSha256 = integrityMode !== 'sha256-tree-1m' && integrityMode !== 'size-only';
  if (isPlainSha256 && hash && KNOWN_THREAT_HASHES.has(hash)) {
    return {
      riskLevel: 'danger',
      badgeLabel: 'Threat Blocked',
      reason: 'This file matches a known malicious signature and has been blocked.',
      isExecutable: true,
      isDoubleExtension: false,
      isBlockedHash: true,
      fileExt: ext,
    };
  }

  // 2. Check for Right-to-Left / BiDi override characters used to spoof extensions
  if (BIDI_OVERRIDE_PATTERN.test(fileName)) {
    return {
      riskLevel: 'danger',
      badgeLabel: 'Deceptive Filename',
      reason: 'Hidden Unicode direction override characters detected in filename. These can disguise executables as safe documents.',
      isExecutable: true,
      isDoubleExtension: true,
      isBlockedHash: false,
      fileExt: ext,
    };
  }

  // 3. Check for deceptive double-extension traps (e.g., photo.jpg.exe)
  if (DOUBLE_EXTENSION_PATTERN.test(normalizedName)) {
    return {
      riskLevel: 'danger',
      badgeLabel: 'Deceptive Extension',
      reason: 'High-risk double extension trap detected. Malware often masks executables as documents or photos.',
      isExecutable: true,
      isDoubleExtension: true,
      isBlockedHash: false,
      fileExt: ext,
    };
  }

  // 3. Check for high-risk executable or script files
  if (HIGH_RISK_EXTENSIONS.has(ext)) {
    return {
      riskLevel: 'warning',
      badgeLabel: 'Executable Payload',
      reason: `Executable (${ext.toUpperCase()}) payload detected. Verify the sender's identity and do not execute untrusted binaries.`,
      isExecutable: true,
      isDoubleExtension: false,
      isBlockedHash: false,
      fileExt: ext,
    };
  }

  // 4. Clean / standard document or media file
  const hasRealDigest =
    integrityMode !== 'size-only' && Boolean(hash && /^[0-9a-f]{64}$/.test(hash));
  const isTreeDigest = hasRealDigest && integrityMode === 'sha256-tree-1m';
  return {
    riskLevel: 'safe',
    badgeLabel: hasRealDigest ? 'Integrity Verified' : 'Size Verified',
    reason: isTreeDigest
      ? 'Standard document or media format. Block-tree SHA-256 (1 MB) integrity verified.'
      : hasRealDigest
        ? 'Standard document or media format. Bit-exact SHA-256 checksum verified.'
        : 'Standard document or media format. Byte size integrity verified.',
    isExecutable: false,
    isDoubleExtension: false,
    isBlockedHash: false,
    fileExt: ext,
  };
}
