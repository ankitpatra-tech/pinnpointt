# Security Policy & Privacy Model

PinnPointt is built around direct browser-to-browser data exchange with no server-side persistence.

## Threat Model & Guarantees

1. **Transport Encryption:** All files, chat notes, and clipboard payloads travel inside WebRTC `RTCDataChannel` connections secured by DTLS. Cryptographic keys remain ephemeral per browser session.
2. **Signaling Blindness:** The WebSocket signaling server (`server/signaling.ts`) and serverless fallback relay only room codes, SDP offers/answers, and ICE candidates during session setup. No file bytes, filenames, or chat contents traverse or persist on signaling servers.
3. **Ephemeral Memory & OPFS Cleanup:** Completed chunks stream into temporary Origin Private File System (OPFS) files or in-memory blobs and release cleanup handles when the session ends or the tab closes.
4. **Client-Side File Hygiene:** Before sending supported images, EXIF location and camera metadata are stripped losslessly in the browser (`src/lib/privacyShield.ts`). Incoming files undergo local filename, double-extension, and signature checks (`src/lib/safety.ts`) prior to saving.
5. **Zero Telemetry or Tracking:** No analytics SDKs, third-party trackers, or user accounts are included in the client bundle.

## Scope & Limitations

- When peer networks block direct UDP traversal, connections fall back to encrypted TURN relays or PinnPointt's built-in end-to-end encrypted WebSocket relay (browser-side ECDH key exchange + AES-256-GCM encryption in `src/lib/webrtc/PeerConnection.ts`), so intermediary servers cannot decrypt payloads in transit.
- Files sent directly to disk or downloaded by a peer remain governed by the recipient's local browser security and OS environment.

## Reporting a Vulnerability

If you discover a security issue in PinnPointt:

1. Avoid opening a public GitHub issue with exploit details before a fix is available.
2. Open a private security advisory on GitHub Security for this repository, or send an encrypted report via the repository owner's GitHub profile contact.
3. Include clear reproduction steps, affected component (`src/lib/webrtc/`, `server/`, `src/app/`), and potential impact.

We review reports promptly and coordinate fixes before public disclosure.
