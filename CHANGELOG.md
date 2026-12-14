# Changelog

All notable changes to PinnPointt are documented in this file.

## v1.0.2 - Security Audit Hardening, Server Stability & Streaming Fixes

- **Signaling Server & Rate-Limit Hardening:** Fixed a duplicate `ipHash` declaration in `server/signaling.ts`, added `tsconfig.server.json` to `npm run typecheck`, dispensed TURN credentials only after a second peer joins, added server-side `relay-packet` rate/session quotas, added Contact webhook timeouts (`AbortSignal.timeout`) and `allowed_mentions` guards, and switched IP throttling to trusted-proxy parsing (`TRUST_PROXY`) + keyed HMAC-SHA256 hashing (`server/clientIp.ts`).
- **WebRTC & Relay Cryptography:** Bound built-in E2E WebSocket relay keys with `ECDH -> HKDF(SHA-256)` per room code, enabled room-password encryption and 1:1 peer locking on serverless Nostr fallback (`trystero/nostr`), and enabled graceful WS relay fallback when custom TURN relays fail after ICE retries.
- **Zero-Stall Streaming & OPFS Cleanup:** Added `file-meta-ack` synchronization and 512-frame pre-meta buffering to prevent unordered `file` channel frames from dropping ahead of `file-meta`, added startup cleanup of orphaned OPFS `.part`/`.tmp` files (`cleanupOrphanedOpfsTempFiles`), and extended ObjectURL revocation to 120s for >50 MB OPFS downloads.
- **Strict CSP, Input Bounds & Accessibility:** Extracted inline theme bootstrap into `public/theme-init.js` and removed `'unsafe-inline'` from `script-src` CSP in `server/signaling.ts` and `vercel.json`, added `COOP`/`CORP`/`HSTS` headers, added receiver-side 3 MB public relay enforcement and chat/username sanitization, expanded JPEG APP metadata stripping with malformed-segment guards, and added shared modal focus trapping (`src/ui/modalFocus.ts`).

## v1.0.1 - Video Save Fix, Transfer Reliability & Security Hardening

- **Large Video & Media Save Fix:** Fixed large videos over 50 MB appearing as saved before download completed, preserving Save buttons and proper media MIME types.
- **Folder Drops, Queuing & Relay Polish:** Added recursive folder drop support, automatic mid-transfer file queuing, cleaner pause/resume recovery, and accurate custom relay vs. direct badges.
- **Mobile Layout, Accessibility & PWA Fixes:** Fixed mobile room scrolling, keyboard modal focus, QR camera cleanup, offline service worker caching, and navigation guards during active transfers.
- **Security & Safety Hardening:** Added spoofed filename detection and sanitization, incoming transfer size bounds, safe preview URLs, server rate limiting, and tightened browser security headers.

## v1.0.0 - Community Open-Source Edition

- **Smart Direct vs. Relayed Detection:** Added active ICE candidate pair inspection for uncapped direct transfers and a 3 MB public relay guard.
- **Bring-Your-Own-Relay (Settings):** Added browser-local custom TURN / Metered Open Relay configuration.
- **Open-Source Release:** Published under the MIT License with multi-stage Docker self-hosting.
