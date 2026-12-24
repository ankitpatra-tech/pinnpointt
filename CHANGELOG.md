# Changelog

All notable changes to PinnPointt, explained in simple words.

## v1.2.5 - Hotspot Speed Fix & Layout Glitch Fix

- **Restored Fast Phone Hotspot Speeds:** Stopped opening multiple competing links at once and returned direct buffers to the hotspot-safe 2 MB baseline (with a 4 MB ceiling and automatic step-down to 1 MB if a link drops below 1.5 MB/s). Eliminates packet-loss stalls that could crush large video transfers from 10+ MB/s down to under 200 KB/s.
- **Smoother Mobile Sending:** Uses the lighter zero-copy single-thread reader by default so phones avoid extra memory copies while sending large videos.
- **Fixed Screen Shift After Connecting:** Moved the reconnect status bar outside the main two-column layout so a brief pause right after pairing can never push the panels out of place or change the screen aspect ratio.

## v1.2.4 - Faster Pairing, Stronger Connections & Hotspot Fixes

- **Faster, More Reliable Pairing:** Retries brief hiccups automatically before switching to backup mode, waits cleanly for a waking server, and keeps retrying for a few seconds if a host is still creating a room. Also kept the pairing server warm and added a silent wake ping on app open so QR joins feel instant.
- **Direct Hotspot Links Protected:** Stops a late backup relay timer from overriding a direct phone hotspot connection that just finished linking.
- **Better Background Recovery:** Switching apps, locking your phone, or changing networks now tries to reconnect smoothly for up to 60 seconds instead of dropping the room right away. Protected empty rooms from being overwritten while both devices reconnect.
- **QR Retry & Camera Fix:** Tapping Retry while joining now keeps your private invite key from the QR code, and the backup camera QR reader kicks in faster on phones.
- **Smoother Large Files & Pause Safety:** Moves large-file reading and checking off the main screen, saves partial progress on app hide, adds direct save on desktop browsers for large safe files, supports parallel direct lanes on fast Wi-Fi, and fixes pause/resume file check safety.

## v1.2.3 - Faster Transfers & Live Speed

- **Faster Direct Transfers:** Bigger send buffers, smoother read-ahead, and automatic tuning for slower or longer-distance connections keep direct transfers moving quickly.
- **Faster Backup Relay:** Relayed connections now send compact encrypted binary packets with much less overhead, making backup transfers faster and lighter.
- **Smoother Large File Saving:** Larger staging buffers help big files finish cleanly without extra disk re-reads on phones and laptops.
- **Live Speed in Status Pill:** The connection pill at the top of Transfers now shows your live transfer speed while files are moving.

## v1.2.2 - Smoother Transfers, Safer Rooms & Lighter App

- **Smoother Transfers & Chat:** Split the room workspace so rapid file progress updates never slow down typing or scrolling in chat, and turned off jittery card resizing while files are actively moving.
- **Safety Code Always Within Reach:** Tap the connection pill at the top of Transfers on desktop or mobile to see your 6-digit safety code. When someone joins by typing a room code on a relayed connection without the invite link key, the popover gently reminds both devices to match the code.
- **Honest Message Checkmarks & Cleaner Popovers:** Outgoing messages now show a single check when sent and a double check once the other device confirms it arrived (older v1.1.0/v1.2.0 peers stay on a single check). Connection popovers close reliably on outside tap or Escape, and hovering then clicking keeps the popover open.
- **Safer & More Reliable File Saving:** "Save all" spaces out downloads so browsers are less likely to block them, large downloads reuse one link cleanly until dismissed or leaving the room, memory caps protect phone tabs from oversized bursts, and stalled relay setups fall back smoothly instead of getting stuck.
- **Clearer Server Limits & Error Feedback:** Added daily and room safety limits to protect free-tier hosting (counting real wire bytes), configured Cloudflare visitor IP hashing on Render, made automatic self-pings opt-in, tightened production origin checks, fixed room reconnect bugs, and stopped active relayed transfers cleanly with a clear notice if a server limit is reached.
- **Lighter Startup & Consistent Colors:** Heavy popups (Legal, Help, Zero-Trace Viewer, and Camera QR Scanner) load only when opened, workspace header and card colors are unified across light and dark modes, and minor copy and mobile layout rough edges are cleaned up.

## v1.2.0 - Faster Transfers, Local Fonts & Stronger Safety

- **Much Faster Large Files:** Big files are now checked in quick 1 MB blocks right in your browser, making transfers noticeably faster while keeping memory use low.
- **Clearer File Badges:** Finished files always show the real check that ran (full check or size-only after pausing and resuming) instead of guessing by file size.
- **Better QR Code Scanning:** Added a backup scanner when a browser's built-in camera reader comes back empty, and gave QR codes a wider white border so phones scan them faster.
- **Built-In Fonts:** Fonts now load directly from the app instead of Google, keeping page loads private and working smoothly even offline.
- **Safer Downloads & Server Rules:** Added warnings for more risky file types, caught more disguised filenames, added a two-step confirm before saving dangerous files, blocked untrusted websites from opening live connections, and cleaned up server errors for oversized messages and missing pages.
- **Easier Controls & Lighter App:** Improved keyboard focus on popups, cleaned up camera scanner buttons, fixed custom-port self-hosting, and removed unused code and packages so the app runs lighter and deploys smaller.

## v1.1.0 - Safer Connections, Better QR Codes & Smarter File Checks

- **QR Codes Fixed:** Fixed a bug that made generated QR codes hard or impossible to scan, especially for longer room links and emojis. QR codes also resize cleanly on small phone screens.
- **Safer Invite Links & Safety Codes:** QR codes and copied room links now carry a private key that stays in your browser and never passes through our server. Both screens also show a matching 6-digit safety code so you can double-check your connection.
- **Stronger Privacy on Relayed Connections:** When devices connect through the backup relay, messages use separate send/receive locks and block replayed or tampered data. Entering a 6-character code manually also keeps working during backup-mode outages.
- **Better Large File Verification:** Large files over 32 MB are now checked piece by piece right inside your browser to confirm they arrived intact without slowing down your device or using extra memory.
- **Safer Downloads & "Save All" Fix:** Fixed a bug where clicking "Save all" could also download flagged files. Added warnings for more risky file types (like shortcuts, macros, and HTML/SVG files), caught disguised filenames with trailing dots or hidden characters, and protected Windows reserved names.
- **More Reliable Photo Privacy & Sending:** Fixed edge cases when cleaning hidden location/camera info from JPEGs, blocked oversized image dimensions that could crash a tab, and showed a clear alert if photo cleaning fails.
- **Server & Contact Form Fixes:** Fixed a bug where long feedback messages failed to send, kept rate limits strict against spoofed requests, tightened allowed origins, and made the server run as a safer non-root user.
- **Website Accessibility & Honest Copy:** Improved keyboard navigation, screen-reader labels, color contrast on the founder banner, reduced-motion handling, and clearer integrity labels (`Integrity verified` / `Size verified`).

## v1.0.2 - Stability & Speed Polish

- **Smoother Connections:** Made pairing more reliable when switching networks or connecting across restricted Wi-Fi.
- **Cleaner Large File Handling:** Fixed cases where fast bursts of data could drop before file details arrived, and cleaned up leftover temporary browser files automatically on startup.
- **Stricter Limits & Safety:** Enforced the 3 MB public relay file cap on both ends, cleaned up display names and chat messages, and tightened browser safety rules.

## v1.0.1 - Video Save Fix & Everyday Improvements

- **Large Video Save Fix:** Fixed videos over 50 MB looking saved before they were actually downloaded. Finished files now keep a clear Save button and the right file type.
- **Folder Drops & Queuing:** Added folder drag-and-drop, automatic queuing while another file is sending, and smoother pause/resume.
- **Mobile & Offline Polish:** Fixed mobile room scrolling, keyboard navigation inside popups, QR camera cleanup, and warnings before accidentally closing a tab mid-transfer.

## v1.0.0 - Free Open-Source Release

- **Direct vs. Relayed Detection:** Direct Wi-Fi and hotspot transfers run with no file size limit, while public relayed transfers allow chat, clipboard sync, and files up to 3 MB for free.
- **Custom Relay Option:** Added Settings where you can paste your own free relay credentials to lift the 3 MB relayed file cap.
- **Open Source:** Released under the MIT License with easy Docker self-hosting.
