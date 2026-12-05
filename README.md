# PinnPointt

Direct browser-to-browser file sharing and ephemeral room chat with zero accounts, zero size caps, and zero server-side file storage.

## Overview

PinnPointt connects two screens over encrypted WebRTC DataChannels. Files stream straight between browser memory or Origin Private File System (OPFS) handles rather than passing through cloud buckets or database storage. Once both tabs close, the room code expires and every message, clipboard snippet, and transfer handle disappears.

## Key Features

- **Direct WebRTC DataChannels:** Dual-lane architecture separates ordered JSON control/chat (`control` channel) from reliable unordered binary streaming (`file` channel) so messages stay responsive during active transfers.
- **NAT Traversal & Fallback:** Pairs Google and Cloudflare STUN with OpenRelay TURN (UDP, TCP, and port 443) and bidirectional ICE restart recovery for strict firewalls and mobile cellular CGNAT networks, backed by hybrid WebSocket and Nostr signaling.
- **OPFS Disk Streaming:** Writes large multi-gigabyte incoming payloads directly to temporary OPFS storage with backpressure control and SHA-256 verification instead of exhausting RAM.
- **Zero-Dependency QR Engine:** In-house Reed-Solomon / Galois Field encoder (`src/lib/qr/`) renders crisp pairing QR codes cleanly with zero external QR runtime dependencies.
- **Privacy & Safety Shield:** Losslessly strips EXIF metadata from supported images prior to transmission (`privacyShield.ts`) and inspects incoming extensions, double extensions, and hashes (`safety.ts`) before saving.
- **Ephemeral Chat & Clipboard Sync:** Includes auto-detected URL chips, keyboard shortcuts (`/` or `Cmd/Ctrl+K`), IME-safe `Enter` send, and one-click text/code clipboard synchronization.

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Framer Motion, Lucide React
- **Real-Time Transport:** Native WebRTC `RTCPeerConnection` / `RTCDataChannel`, OPFS Web Worker (`opfsReceiver.worker.ts`), Trystero (`trystero/nostr`) serverless signaling fallback
- **Signaling Server:** Node.js HTTP + WebSocket (`ws`) lightweight room broker (`server/signaling.ts`)
- **Build & Testing:** Vite 8, `tsx`, Puppeteer Core E2E suite

## Architecture

```text
.
├── about.html                  # Product homepage entry (/)
├── index.html                  # Live sharing workspace entry (/app)
├── server/
│   ├── signaling.ts            # Ephemeral 6-char room WebSocket relay
│   ├── contact.ts              # Rate-limited /api/contact relay proxy
│   └── dev.ts                  # Local combined Vite + signaling dev runner
├── src/
│   ├── app/                    # Active React workspace (/app shell, lobby, active room)
│   ├── website/                # Product website sections & interactive demos (/)
│   ├── lib/
│   │   ├── webrtc/             # PeerConnection, BinaryStreamer, OPFS, TransferController
│   │   ├── qr/                 # Zero-dependency QR matrix, canvas, and camera scanner
│   │   ├── privacyShield.ts    # Lossless JPEG EXIF metadata stripper
│   │   ├── safety.ts           # Client-side executable and double-extension triage
│   │   └── clipboardSync.ts    # Clipboard formatting and cross-peer sync helpers
│   ├── ui/                     # Legacy-bridged modal helpers (legal, onboarding, previews)
│   ├── context/                # Shared Light/Dark ThemeProvider with View Transition support
│   └── styles/                 # Modal stylesheets shared across routes
└── test/                       # Unit tests and full dual-browser Puppeteer E2E suite
```

## Quickstart (Local Development)

### Prerequisites

- Node.js 20+
- Chrome or Edge installed locally (for `npm run test:e2e`)

### Setup & Run

```bash
# 1. Install dependencies
npm install

# 2. Optional: configure environment variables
cp .env.example .env

# 3. Start both signaling server and Vite dev server
npm start
```

Or run the frontend dev server alone on Vite:

```bash
npm run dev
```

### Verification Commands

```bash
# Typecheck client and server
npm run typecheck

# Run unit tests (QR encoder, transfer state machine, signaling fallback, privacy/clipboard)
npm test

# Run full dual-browser WebRTC E2E verification suite
npm run test:e2e

# Build production static bundle
npm run build
```

## Deployment

Frontend static assets build cleanly into `dist/` for platforms such as Vercel (`vercel.json`), while `server/signaling.ts` runs independently via Docker (`Dockerfile`) or Render (`render.yaml`). See [DEPLOYMENT.md](./DEPLOYMENT.md) for setup details.

## License

Released under the [MIT License](./LICENSE).
