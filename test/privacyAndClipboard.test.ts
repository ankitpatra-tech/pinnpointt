import { stripJpegExifLossless, isMetadataStrippable } from '../src/lib/privacyShield';
import { detectClipboardContentType, formatClipboardSnippet, isClipboardSyncMessage } from '../src/lib/clipboardSync';
import { inspectFileSafety, sanitizeFileName } from '../src/lib/safety';
import { extractRoomInvite } from '../src/lib/qrScanner';
import { VirtualDriveManager } from '../src/lib/webrtc/virtualDrive';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
}

console.log('Testing Privacy Shield & Clipboard Sync...');

// 1. isMetadataStrippable
const dummyJpeg = new File([new Uint8Array(10)], 'photo.JPG', { type: 'image/jpeg' });
const dummyPng = new File([new Uint8Array(10)], 'image.png', { type: 'image/png' });
const dummyTxt = new File([new Uint8Array(10)], 'doc.txt', { type: 'text/plain' });

assert(isMetadataStrippable(dummyJpeg), 'JPEG should be strippable');
assert(isMetadataStrippable(dummyPng), 'PNG should be strippable');
assert(!isMetadataStrippable(dummyTxt), 'TXT should not be strippable');
console.log('✓ isMetadataStrippable tests passed');

// 2. stripJpegExifLossless
// Construct JPEG buffer: SOI (FF D8) + APP1 EXIF (FF E1 00 0A ...) + SOF0 (FF C0 00 0B ...) + SOS (FF DA ...) + data + EOI (FF D9)
const fakeJpeg = new Uint8Array([
  0xff, 0xd8, // SOI
  0xff, 0xe1, 0x00, 0x0a, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x01, 0x02, // APP1 (length 10 including length bytes)
  0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46, // APP0 (JFIF)
  0xff, 0xda, 0x00, 0x04, 0x01, 0x02, // SOS (entropy start)
  0x11, 0x22, 0x33, // entropy bytes
  0xff, 0xd9, // EOI
]);

const stripped = stripJpegExifLossless(fakeJpeg.buffer);
assert(stripped.stripped, 'Lossless strip should succeed');
assert(stripped.removedBytes === 12, `Removed bytes should be 12 (FF E1 + 10 bytes), got ${stripped.removedBytes}`);

// Verify APP1 is gone and APP0 + SOS remain
const strippedBytes = new Uint8Array(stripped.buffer);
assert(strippedBytes[0] === 0xff && strippedBytes[1] === 0xd8, 'Must start with SOI');
let hasApp1 = false;
for (let i = 0; i < strippedBytes.length - 1; i++) {
  if (strippedBytes[i] === 0xff && strippedBytes[i + 1] === 0xe1) {
    hasApp1 = true;
  }
}
assert(!hasApp1, 'APP1 marker must not exist in stripped JPEG');
console.log('✓ stripJpegExifLossless tests passed');

// 3. detectClipboardContentType
assert(detectClipboardContentType('https://example.com/test') === 'url', 'Should detect valid URL');
assert(detectClipboardContentType('http://localhost:5173') === 'url', 'Should detect localhost URL');
assert(
  detectClipboardContentType('function hello() {\n  const x = 10;\n  return x;\n}') === 'code',
  'Should detect code block',
);
assert(
  detectClipboardContentType('import React from "react";\nexport default App;') === 'code',
  'Should detect import code',
);
assert(detectClipboardContentType('Just a simple note for you.') === 'text', 'Should detect plain text');
console.log('✓ detectClipboardContentType tests passed');

// 4. formatClipboardSnippet
assert(formatClipboardSnippet('Hello world') === 'Hello world', 'Snippet within length unchanged');
assert(formatClipboardSnippet('a'.repeat(200), 20).length === 20, 'Snippet truncated with ellipsis');
console.log('✓ formatClipboardSnippet tests passed');

// 5. isClipboardSyncMessage
assert(
  isClipboardSyncMessage({
    type: 'clipboard-sync',
    item: { id: '1', type: 'text', content: 'test', timestamp: 123, sender: 'alice' },
  }),
  'Valid clipboard message',
);
assert(!isClipboardSyncMessage({ type: 'other' }), 'Invalid clipboard message');
assert(
  !isClipboardSyncMessage({
    type: 'clipboard-sync',
    item: { id: '2', type: 'script', content: 'alert(1)', timestamp: 123, sender: 'mallory' },
  }),
  'Invalid clipboard item.type must be rejected',
);
assert(
  !isClipboardSyncMessage({
    type: 'clipboard-sync',
    item: { id: '3', type: 'text', content: 'x'.repeat(131_073), timestamp: 123, sender: 'mallory' },
  }),
  'Oversized clipboard content must be rejected',
);
console.log('✓ isClipboardSyncMessage tests passed');

// 6. inspectFileSafety double-extension, BiDi & executable triage + sanitizeFileName
assert(inspectFileSafety('invoice.pdf.exe', 1024).riskLevel === 'danger', 'Double extension .pdf.exe must be danger');
assert(inspectFileSafety('photo.jpg.svg', 1024).riskLevel === 'danger', 'Double extension .jpg.svg must be danger');
assert(
  inspectFileSafety('gpj.\u202Eexe', 1024).riskLevel === 'danger',
  'BiDi RLO filename spoofing must be flagged as danger',
);
assert(inspectFileSafety('script.ps1', 1024).riskLevel === 'warning', 'Executable .ps1 must be warning');
assert(inspectFileSafety('clip.mp4', 1024).riskLevel === 'safe', 'Clean video .mp4 must be safe');
assert(sanitizeFileName('../../etc/passwd') === '.._.._etc_passwd'.replace(/^\.+/, '') || !sanitizeFileName('../../etc/passwd').includes('/'), 'sanitizeFileName strips slashes');
assert(sanitizeFileName('..\\.\\secret\u202E.txt\x00') === '_._secret.txt', `Unexpected sanitized name: ${sanitizeFileName('..\\.\\secret\u202E.txt\x00')}`);
assert(sanitizeFileName('...   ') === 'downloaded-file', 'Empty/dot-only name falls back safely');
assert(
  !inspectFileSafety('clip.mp4', 1024).reason.includes('SHA-256'),
  'Unverified/stream safety assessment must not claim SHA-256 verification',
);
console.log('✓ inspectFileSafety & sanitizeFileName triage tests passed');

// 7. Malformed JPEG segmentLength guard, 0xFF fill bytes & truncated header bail-out
const malformedJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x00, 0xff, 0xd9]);
const malformedRes = stripJpegExifLossless(malformedJpeg.buffer);
assert(!malformedRes.stripped, 'Malformed JPEG segmentLength < 2 must bail cleanly without stripping');

const fillByteJpeg = new Uint8Array([
  0xff, 0xd8, // SOI
  0xff, 0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66, // 0xFF fill + APP1
  0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0xaa, 0xbb, 0xff, 0xd9, // SOS + data + EOI
]);
const fillRes = stripJpegExifLossless(fillByteJpeg.buffer);
assert(fillRes.stripped && fillRes.removedBytes === 9, `Expected fill-byte APP1 strip (9 bytes), got ${fillRes.removedBytes}`);

const truncatedJpeg = new Uint8Array([
  0xff, 0xd8, // SOI
  0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66, // valid APP1
  0xff, 0xe0, 0x00, 0x20, 0x01, 0x02, // truncated APP0 before SOS
]);
const truncatedRes = stripJpegExifLossless(truncatedJpeg.buffer);
assert(!truncatedRes.stripped && truncatedRes.parsedCleanly === false, 'Truncated pre-SOS JPEG must bail cleanly without dropping bytes');

// 7b. Expanded dangerous extensions & honest badge labels
assert(inspectFileSafety('invoice.pdf.exe.', 1024).riskLevel === 'danger', 'Trailing dot double-ext must be danger');
assert(inspectFileSafety('invoice.pdf.\u200Bexe', 1024).riskLevel === 'danger', 'Zero-width char double-ext must be danger');
assert(sanitizeFileName('CON.txt') === '_CON.txt', 'Windows reserved device name must be prefixed');
assert(sanitizeFileName('file.pdf... ') === 'file.pdf', 'Trailing dots and spaces must be stripped');
assert(extractRoomInvite('javascript:alert(1)//?room=ABC234') === null, 'javascript: URI must be rejected');
assert(extractRoomInvite('data:text/html,<script>1</script>?room=ABC234') === null, 'data: URI must be rejected');
assert(inspectFileSafety('shortcut.lnk', 1024).riskLevel === 'warning', '.lnk must be warning');
assert(inspectFileSafety('installer.dmg', 1024).riskLevel === 'warning', '.dmg must be warning');
assert(inspectFileSafety('macro.docm', 1024).riskLevel === 'warning', '.docm must be warning');
assert(inspectFileSafety('vector.svg', 1024).riskLevel === 'warning', '.svg must be warning');
assert(inspectFileSafety('archive.rar.bat', 1024).riskLevel === 'danger', 'Double extension .rar.bat must be danger');
assert(inspectFileSafety('invoice.pdf.iso', 1024).riskLevel === 'danger', 'Double extension .pdf.iso must be danger');
assert(inspectFileSafety('photo.jpg.dll', 1024).riskLevel === 'danger', 'Double extension .jpg.dll must be danger');
assert(inspectFileSafety('setup.msix', 1024).riskLevel === 'warning', '.msix must be warning');
assert(inspectFileSafety('notes.one', 1024).riskLevel === 'warning', '.one must be warning');
assert(inspectFileSafety('help.chm', 1024).riskLevel === 'warning', '.chm must be warning');
assert(inspectFileSafety('disk.vhdx', 1024).riskLevel === 'warning', '.vhdx must be warning');
assert(sanitizeFileName('safe.txt:$DATA') === 'safe.txt_$DATA', 'NTFS ADS colon must be stripped');
assert(sanitizeFileName('COM0.txt') === '_COM0.txt', 'COM0 must be guarded');
assert(sanitizeFileName('CONIN$') === '_CONIN$', 'CONIN$ must be guarded');
assert(inspectFileSafety('clip.mp4', 1024).badgeLabel === 'Size Verified', 'Unhashed file badge must say Size Verified');
assert(
  inspectFileSafety('clip.mp4', 1024, 'a'.repeat(64)).badgeLabel === 'Integrity Verified',
  'Hashed file badge must say Integrity Verified',
);

import { generateRoomCode, deriveSafetyCode, generateSessionSecret, extractDtlsFingerprint } from '../src/lib/crypto';
import { readPngDimensions, isImageDimensionSafe } from '../src/lib/privacyShield';
import { Sha256Stream } from '../src/lib/sha256Stream';
import { computeSHA256 } from '../src/lib/crypto';
for (let i = 0; i < 50; i++) {
  const code = generateRoomCode();
  assert(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/.test(code), `Invalid generated room code: ${code}`);
}
const secret1 = generateSessionSecret();
const secret2 = generateSessionSecret();
assert(/^[A-Za-z0-9_-]{22}$/.test(secret1) && secret1 !== secret2, 'Session secret must be unique 128-bit base64url');
assert(
  extractDtlsFingerprint('v=0\r\na=fingerprint:sha-256 AA:BB:CC\r\n') === 'sha-256 aa:bb:cc',
  'extractDtlsFingerprint should normalize SDP fingerprint',
);

// 7d. PNG decompression bomb header guard
const bombPng = new Uint8Array(24);
const bombView = new DataView(bombPng.buffer);
bombView.setUint32(0, 0x89504e47, false);
bombView.setUint32(4, 0x0d0a1a0a, false);
bombView.setUint32(12, 0x49484452, false);
bombView.setUint32(16, 20000, false); // width 20,000
bombView.setUint32(20, 20000, false); // height 20,000 (400 MP!)
const bombDims = readPngDimensions(bombPng.buffer);
assert(bombDims !== null && !isImageDimensionSafe(bombDims.width, bombDims.height), '400 MP PNG must be flagged unsafe');
assert(isImageDimensionSafe(4032, 3024), 'Standard 12 MP photo must be safe');

// 7e. Pure-TS streaming SHA-256 matches NIST & WebCrypto across empty, short, and multi-block inputs
assert(
  new Sha256Stream().digestHex() === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'Sha256Stream empty string vector mismatch',
);
assert(
  new Sha256Stream().update(new TextEncoder().encode('abc')).digestHex() ===
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  'Sha256Stream "abc" vector mismatch',
);
const bigHashInput = new Uint8Array(200_003);
for (let i = 0; i < bigHashInput.length; i++) bigHashInput[i] = (i * 31 + 7) & 0xff;
const streamMulti = new Sha256Stream()
  .update(bigHashInput.subarray(0, 65520))
  .update(bigHashInput.subarray(65520, 131040))
  .update(bigHashInput.subarray(131040))
  .digestHex();
void computeSHA256(bigHashInput.buffer).then((subtleHex) => {
  assert(streamMulti === subtleHex, `Sha256Stream multi-block mismatch: ${streamMulti} !== ${subtleHex}`);
  console.log('✓ Sha256Stream, PNG bomb guard, session secret & DTLS fingerprint helpers passed');
});
void deriveSafetyCode('test-transcript').then((sas) => {
  assert(/^\d{3} \d{3}$/.test(sas), `Invalid SAS format: ${sas}`);
});

// 8. VirtualDriveManager UTF-8 slice decode & manifest sanitization
const vfsSent: unknown[] = [];
const vfs = new VirtualDriveManager(
  (d) => vfsSent.push(d),
  {
    onRemoteManifestUpdated: (files) => {
      assert(files.length === 1, 'Expected 1 valid manifest entry');
      assert(files[0].name === '_hello.txt', `Expected sanitized name, got ${files[0].name}`);
      assert(files[0].relativePath === 'dir/hello.txt', `Expected sanitized relativePath, got ${files[0].relativePath}`);
    },
    onRemoteUnmounted: () => {},
    onFilePullRequested: () => {},
  },
);
vfs.handleMessage({
  type: 'VFS_MANIFEST',
  files: [
    { id: '1', name: '../hello.txt', relativePath: '../../dir/hello.txt', size: 12, mimeType: 'text/plain', lastModified: 1 },
    { id: 'bad', name: 'neg.txt', size: -10 },
  ],
});
const utf8Str = 'Café 🚀 日本語';
const utf8B64 = Buffer.from(utf8Str, 'utf-8').toString('base64');
const slicePromise = vfs.requestSlice('1', 0, 64);
const reqId = (vfsSent[0] as { requestId: string }).requestId;
vfs.handleMessage({
  type: 'VFS_SLICE_RES',
  requestId: reqId,
  fileId: '1',
  offset: 0,
  length: Buffer.byteLength(utf8Str),
  totalSize: Buffer.byteLength(utf8Str),
  mimeType: 'text/plain',
  dataBase64: utf8B64,
});
void slicePromise.then((res) => {
  assert(res.text === utf8Str, `Expected UTF-8 text "${utf8Str}", got "${res.text}"`);
  vfs.cleanup();
  console.log('✓ VirtualDrive UTF-8 decoding & manifest sanitization passed');
  console.log('\nALL PRIVACY & CLIPBOARD TESTS PASSED!');
});
