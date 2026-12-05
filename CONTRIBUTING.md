# Contributing to PinnPointt

Thank you for helping improve PinnPointt. Contributions that strengthen reliability, accessibility, WebRTC performance, or documentation are always welcome.

## Development Workflow

1. Fork the repository and create a descriptive branch from `main`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the development environment:
   ```bash
   npm start
   ```

## Code Standards

- **TypeScript Strictness:** Keep changes strictly typed (`npm run typecheck` and `npx tsc -p tsconfig.server.json --noEmit` must pass with zero errors).
- **Zero Proprietary Assets:** Only use permissive open-source dependencies (MIT / ISC / Apache-2.0 / SIL OFL fonts). Do not commit external binaries, unverified third-party scripts, or `.env` secrets.
- **No Unrelated Edits:** Keep changes scoped cleanly to your task without altering unrelated modules or UI styling tokens.
- **Clean Copy:** Keep user-facing text free of em-dashes and unrequested emoji clutter.

## Required Checks Before Opening a Pull Request

Run all verification commands locally and ensure every check passes:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Submitting Pull Requests

1. Summarize what changed, why it helps, and how you tested it.
2. Attach screenshots for visual or layout adjustments across desktop and mobile viewports when applicable.
3. Keep PR titles concise and scoped (for example, `fix(webrtc): handle TURN relay candidate trickle`).
