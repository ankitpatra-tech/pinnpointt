/**
 * Cryptographic utilities using the Web Crypto API.
 * Provides SHA-256 hashing and secure room code generation.
 */

/**
 * Computes the SHA-256 hash of the given data using the Web Crypto API.
 * @param data - The raw binary data to hash.
 * @returns A lowercase hex-encoded SHA-256 digest string.
 */
export async function computeSHA256(data: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = new Uint8Array(hashBuffer);

  let hex = '';
  for (let i = 0; i < hashArray.length; i++) {
    hex += hashArray[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Characters used for room code generation.
 * Excludes ambiguous characters: 0/O, 1/I/L.
 */
const ROOM_CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const ROOM_CODE_LENGTH = 6;

/**
 * Generates a cryptographically random 6-character alphanumeric room code
 * using rejection sampling to eliminate modulo bias.
 * Excludes ambiguous characters (0, O, 1, I, L).
 * @returns A 6-character room code string.
 */
export function generateRoomCode(): string {
  const alphabetLen = ROOM_CODE_CHARS.length;
  const maxUnbiased = Math.floor(256 / alphabetLen) * alphabetLen; // 248 for length 31
  let code = '';
  while (code.length < ROOM_CODE_LENGTH) {
    const values = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH * 2));
    for (let i = 0; i < values.length && code.length < ROOM_CODE_LENGTH; i++) {
      if (values[i] < maxUnbiased) {
        code += ROOM_CODE_CHARS[values[i] % alphabetLen];
      }
    }
  }
  return code;
}

/**
 * Generates a 128-bit cryptographically random session secret encoded as base64url.
 * Placed in the URL #fragment for QR/link invites so it is never sent to the
 * signaling server or recorded in HTTP access logs.
 */
export function generateSessionSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Derives a short human-verifiable authentication string (SAS) from a
 * key-exchange transcript so both peers can detect active MitM tampering.
 * Returns a formatted 6-digit code such as "482 193".
 */
export async function deriveSafetyCode(transcript: string): Promise<string> {
  const bytes = new TextEncoder().encode(transcript);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const num = view.getUint32(0, false) % 1_000_000;
  const padded = String(num).padStart(6, '0');
  return `${padded.slice(0, 3)} ${padded.slice(3)}`;
}

/**
 * Extracts normalized DTLS fingerprint lines from an SDP blob for SAS binding.
 */
export function extractDtlsFingerprint(sdp?: string): string {
  if (!sdp) return '';
  const match = sdp.match(/^a=fingerprint:([^\r\n]+)/im);
  return match ? match[1].trim().toLowerCase() : '';
}
