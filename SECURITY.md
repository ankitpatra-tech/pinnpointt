# Security Policy & Privacy Model

PinnPointt is built around direct browser-to-browser data exchange with no server-side persistence.

## Threat Model & Guarantees

1. **Transport Encryption:** All files, chat notes, and clipboard payloads travel inside WebRTC `RTCDataChannel` connections secured by DTLS. Cryptographic keys remain ephemeral per browser session.
2. **Signaling Blindness:** The WebSocket signaling server (`server/signaling.ts`) and serverless fallback relay only room codes, SDP offers/answers, and ICE candidates during session setup. No file bytes, filenames, or chat contents traverse or persist on signaling servers.
3. **Ephemeral Memory & OPFS Cleanup:** Completed chunks stream into temporary Origin Private File System (OPFS) files or in-memory blobs and release cleanup handles when the session ends or the tab closes.
4. **Client-Side File Hygiene:** Before sending supported images, EXIF location and camera metadata are stripped losslessly in the browser (`src/lib/privacyShield.ts`). Incoming files undergo local filename, double-extension, and signature checks (`src/lib/safety.ts`) prior to saving.
5. **Zero Telemetry or Tracking:** No analytics SDKs, third-party trackers, external font CDNs, or user accounts are included in the client bundle. Fonts are self-hosted as local WOFF2 assets in `public/fonts/` (Latin & Latin Extended subsets, ~124 KB; other scripts fall back to system fonts).

## Scope & Limitations

- When peer networks block direct UDP traversal, connections fall back to encrypted TURN relays or PinnPointt's built-in end-to-end encrypted WebSocket relay (`pinnpointt-relay-v2` in `src/lib/webrtc/PeerConnection.ts` + `server/signaling.ts`): browser-side ECDH P-256 key exchange, directional HKDF-SHA256 AES-256-GCM keys (`o2a` / `a2o`), AAD binding (`direction`, `lane`, `seq`, `roomCode`), and a 1,024-packet replay window.
- QR codes and copied invite links carry a 128-bit secret in the URL `#fragment` (`#k=<secret>`) that is never sent to the signaling server and is mixed into relay key derivation with downgrade resistance. Manual 6-character code joins and direct WebRTC connections also emit a 6-digit Short Authentication String (SAS) safety code in chat so peers can verify both screens match.
- Files up to 256 KB are verified with plain WebCrypto SHA-256; files over 256 KB use hardware-accelerated 1 MB block-tree SHA-256 (`sha256-tree-1m` in `src/lib/hashTree.ts`) when supported by both peers (falling back to streaming SHA-256 in `src/lib/sha256Stream.ts` for legacy peers or non-WebCrypto contexts). Files over 50 MB stream through the OPFS Web Worker with bounded staging memory.
- Files sent directly to disk or downloaded by a peer remain governed by the recipient's local browser security and OS environment.

## Reporting a Vulnerability

If you discover a security issue in PinnPointt:

1. Avoid opening a public GitHub issue with exploit details before a fix is available.
2. Open a private security advisory on GitHub Security for this repository, or send an encrypted report via the repository owner's GitHub profile contact.
3. Include clear reproduction steps, affected component (`src/lib/webrtc/`, `server/`, `src/app/`), and potential impact.

We review reports promptly and coordinate fixes before public disclosure.
