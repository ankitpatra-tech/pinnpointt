# PinnPointt v1.0.0

**Zero-Login Encrypted Device Bridge** — move files, live clipboard snippets, encrypted notes, and in-memory document previews directly between devices in a browser with no accounts and no cloud storage.

## What PinnPointt Does

- **Direct P2P + Built-In E2E WS Relay:** Connects via direct WebRTC DataChannels (`Encrypted · Direct`) using OPFS disk streaming (`src/lib/webrtc/opfsReceiver.worker.ts`) with SHA-256 verification. On strict firewalls or symmetric cellular CGNAT, automatically bridges chat, clipboard sync, and files up to 3 MB over an ephemeral E2E-encrypted WebSocket relay (browser-side ECDH + AES-256-GCM in `src/lib/webrtc/PeerConnection.ts` + `src/lib/webrtc/signalingAdapter.ts`).
- **Live Clipboard Sync & Encrypted Chat:** Dual-lane DataChannels keep ordered JSON chat, URL chips, and one-click clipboard sync responsive even during active file transfers.
- **Zero-Trace In-Memory Previews:** Inspect supported documents and previews in memory without saving permanent copies to disk until you explicitly choose to save.
- **Client-Side Privacy & Safety Shield:** Losslessly strips JPEG EXIF metadata prior to transmission (`src/lib/privacyShield.ts`) and inspects incoming extensions and hashes locally (`src/lib/safety.ts`).
- **Zero-Dependency QR Pairing:** Built-in Reed-Solomon / Galois Field QR generator (`src/lib/qr/`) and camera scanner (`src/lib/qrScanner.ts`) pair phones and laptops via a 6-character code.

---

## Architecture & Network Reality

PinnPointt uses a lightweight Node.js WebSocket broker (`server/signaling.ts`) solely to exchange WebRTC SDP offers/answers and ICE candidates, with serverless Nostr signaling fallback (`src/lib/webrtc/signalingAdapter.ts`). Once paired, no message or file payload ever touches the server.

- **End-to-End Encryption:** WebRTC DataChannels are encrypted in transit via **DTLS** between the two browsers. The signaling server cannot decrypt DataChannel traffic and stores nothing on disk.
- **Direct (STUN) vs. Relayed (Built-in E2E WS / BYO-TURN):**
  - On shared Wi-Fi, mobile hotspots, or punchable home/office NATs, browsers connect **directly** (`Encrypted · Direct`) using STUN (`stun.cloudflare.com`, `stun.l.google.com`) with **unlimited file sizes and full LAN/WAN speed**.
  - Across strict enterprise firewalls or symmetric cellular CGNAT, connections fall back to a relay (`Encrypted · Relayed`): either the built-in ECDH + AES-256-GCM WebSocket relay or a user-configured TURN relay.
- **Why Public Relayed Files Are Guarded at 3 MB:** Server/relay bandwidth is metered, so relayed routes apply a smart **3 MB file guard** on the built-in/public relay to keep PinnPointt ₹0 / \$0 forever without ads, accounts, or paywalls. Live chat, clipboard sync, links, and files up to 3 MB remain unrestricted on relayed routes.
- **Bring-Your-Own-Relay (BYO-Relay):** Open **Settings** in the app bar and paste your own free 20 GB/month [Metered Open Relay](https://www.metered.ca/tools/openrelay/) credentials (or a custom TURN server URL). Credentials are saved only in your browser's `localStorage` (`pinnpointt_custom_ice`) and immediately lift the 3 MB relayed cap.

---

## Quick Start

### Local Development

Prerequisites: **Node.js 20+**

```bash
# 1. Clone the repository
git clone https://github.com/ankitpatra-tech/pinnpointt.git
cd pinnpointt

# 2. Install dependencies
npm install

# 3. Start both Vite frontend and WebSocket signaling server
npm start
```

Open `http://localhost:5173` for the product site or `http://localhost:5173/app` for the workspace. Works out of the box with zero `.env` configuration.

### Self-Host in One Command (Docker)

```bash
docker build -t pinnpointt .
docker run -d -p 8787:8787 --name pinnpointt pinnpointt
```

Then visit `http://localhost:8787/app` from any device on your network (or behind your HTTPS reverse proxy on `$PORT`).

### Verification Scripts

```bash
npm run typecheck   # TypeScript check
npm test            # QR encoder, transfer controller, signaling adapter & privacy/clipboard tests
npm run build       # Production Vite bundle into dist/
npm run test:e2e    # Dual-browser Puppeteer verification suite
```

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Framer Motion, Lucide React
- **Real-Time & Storage:** WebRTC (`RTCPeerConnection` + dual `RTCDataChannel`s), OPFS Web Worker, Trystero (`trystero/nostr`) signaling fallback
- **Signaling Server:** Node.js HTTP + WebSocket (`ws`)
- **Build & Tooling:** Vite 8, `tsx`

## License

Released under the [MIT License](./LICENSE) — Copyright (c) 2026 Ankit Patra.
