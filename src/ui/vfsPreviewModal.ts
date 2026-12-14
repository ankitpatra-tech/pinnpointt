/**
 * On-Demand Byte-Slice Preview Modal for Virtual Drive.
 *
 * Renders ephemeral file previews (images, text/code, audio, video) streamed
 * on-demand directly from the remote peer's disk with 0 local permanent storage.
 */

import { iconX, iconShield, iconDownload, iconFolder } from './icons';
import type { VfsFileEntry, VfsSliceResult } from '../lib/webrtc/virtualDrive';
import { attachModalFocusTrap } from './modalFocus';

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export interface VfsPreviewModalOptions {
  entry: VfsFileEntry;
  slicePromise: Promise<VfsSliceResult>;
  onPullFile: (fileId: string) => void;
  onClose?: () => void;
}

export function openVfsPreviewModal(options: {
  entry: VfsFileEntry;
  slicePromise: Promise<VfsSliceResult>;
  onPullFile: (fileId: string) => void;
  onClose?: () => void;
}): void {
  const existing = document.querySelector('.vfs-preview-backdrop');
  if (existing) existing.remove();

  const backdrop = document.createElement('div');
  backdrop.className = 'vfs-preview-backdrop fade-in';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `Preview: ${options.entry.name}`);

  const modal = document.createElement('div');
  modal.className = 'vfs-preview-modal';

  // 1. Header
  const header = document.createElement('div');
  header.className = 'vfs-preview-header';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'vfs-preview-title-wrap';

  const title = document.createElement('div');
  title.className = 'vfs-preview-title';
  title.textContent = options.entry.name;

  const pathBadge = document.createElement('div');
  pathBadge.className = 'vfs-preview-path mono text-xs muted';
  pathBadge.textContent = `${options.entry.relativePath} • ${formatBytes(options.entry.size)}`;

  titleWrap.append(title, pathBadge);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn-icon modal-close-btn';
  closeBtn.innerHTML = iconX({ size: 16 });
  closeBtn.title = 'Close preview';

  header.append(titleWrap, closeBtn);

  // 2. Body
  const body = document.createElement('div');
  body.className = 'vfs-preview-body';

  const loadingEl = document.createElement('div');
  loadingEl.className = 'vfs-preview-loading';
  loadingEl.innerHTML = `
    <div class="vfs-spinner"></div>
    <div class="mono text-xs muted">Requesting byte slice from remote peer disk (512 KB)...</div>
  `;
  body.append(loadingEl);

  // 3. Notice badge
  const notice = document.createElement('div');
  notice.className = 'vfs-preview-notice mono text-xs';
  notice.innerHTML = `${iconShield({ size: 14 })} <span>Live P2P Byte-Slice Preview • Zero Local Disk Allocation</span>`;

  // 4. Footer
  const footer = document.createElement('div');
  footer.className = 'vfs-preview-footer';

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'btn btn-secondary btn-sm';
  dismissBtn.textContent = 'Close';

  const pullBtn = document.createElement('button');
  pullBtn.type = 'button';
  pullBtn.className = 'btn btn-primary btn-sm';
  pullBtn.innerHTML = `${iconDownload({ size: 14 })} <span>Pull Full File (${formatBytes(options.entry.size)})</span>`;

  footer.append(dismissBtn, pullBtn);

  modal.append(header, body, notice, footer);
  backdrop.append(modal);
  document.body.append(backdrop);
  document.body.classList.add('modal-open');

  const activeBlobUrls: string[] = [];
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    detachFocusTrap();
    for (const url of activeBlobUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
    activeBlobUrls.length = 0;
    document.body.classList.remove('modal-open');
    backdrop.remove();
    options.onClose?.();
  };

  const detachFocusTrap = attachModalFocusTrap(modal, close);
  closeBtn.focus();

  closeBtn.addEventListener('click', close);
  dismissBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  pullBtn.addEventListener('click', () => {
    options.onPullFile(options.entry.id);
    close();
  });

  // Handle byte slice resolution
  options.slicePromise
    .then((slice) => {
      loadingEl.remove();
      renderSliceContent(body, options.entry, slice, activeBlobUrls);
    })
    .catch((err) => {
      loadingEl.remove();
      const errEl = document.createElement('div');
      errEl.className = 'vfs-preview-error mono text-xs';
      errEl.textContent = `Preview unavailable: ${err instanceof Error ? err.message : String(err)}`;
      body.append(errEl);
    });
}

const SAFE_PREVIEW_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);

function createSafePreviewBlobUrl(mime: string, base64: string, activeBlobUrls: string[]): string | null {
  const cleanMime = mime.split(';')[0].trim().toLowerCase();
  const isSafeAudio = cleanMime.startsWith('audio/') && !cleanMime.includes('svg') && !cleanMime.includes('xml');
  const isSafeVideo = cleanMime.startsWith('video/') && !cleanMime.includes('svg') && !cleanMime.includes('xml');
  if (!SAFE_PREVIEW_IMAGE_MIMES.has(cleanMime) && !isSafeAudio && !isSafeVideo) {
    return null;
  }
  try {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: cleanMime }));
    activeBlobUrls.push(url);
    return url;
  } catch {
    return null;
  }
}

function renderSliceContent(
  container: HTMLElement,
  entry: VfsFileEntry,
  slice: VfsSliceResult,
  activeBlobUrls: string[],
): void {
  const mime = slice.mimeType || entry.mimeType;

  // 1. Text / Code / Markdown / CSV / JSON
  if (slice.text !== undefined) {
    const pre = document.createElement('pre');
    pre.className = 'vfs-preview-code mono';
    pre.textContent = slice.text;

    const metaInfo = document.createElement('div');
    metaInfo.className = 'vfs-preview-meta mono text-xs muted';
    const isTruncated = slice.length < slice.totalSize;
    metaInfo.textContent = `Showing ${slice.length.toLocaleString()} bytes${
      isTruncated ? ` of ${slice.totalSize.toLocaleString()} bytes (Preview slice)` : ''
    }`;

    container.append(metaInfo, pre);
    return;
  }

  // 2. Image
  if (mime.startsWith('image/')) {
    const blobUrl = createSafePreviewBlobUrl(mime, slice.dataBase64, activeBlobUrls);
    if (blobUrl) {
      const imgWrap = document.createElement('div');
      imgWrap.className = 'vfs-preview-img-wrap';
      const img = document.createElement('img');
      img.className = 'vfs-preview-img';
      img.src = blobUrl;
      img.alt = entry.name;
      imgWrap.append(img);
      container.append(imgWrap);
      return;
    }
  }

  // 3. Audio
  if (mime.startsWith('audio/')) {
    const blobUrl = createSafePreviewBlobUrl(mime, slice.dataBase64, activeBlobUrls);
    if (blobUrl) {
      const audioWrap = document.createElement('div');
      audioWrap.className = 'vfs-preview-media-wrap';
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.autoplay = false;
      audio.src = blobUrl;
      audioWrap.append(audio);
      container.append(audioWrap);
      return;
    }
  }

  // 4. Video
  if (mime.startsWith('video/')) {
    const blobUrl = createSafePreviewBlobUrl(mime, slice.dataBase64, activeBlobUrls);
    if (blobUrl) {
      const videoWrap = document.createElement('div');
      videoWrap.className = 'vfs-preview-media-wrap';
      const video = document.createElement('video');
      video.controls = true;
      video.autoplay = false;
      video.src = blobUrl;
      videoWrap.append(video);
      container.append(videoWrap);
      return;
    }
  }

  // 5. Binary / Fallback
  const binWrap = document.createElement('div');
  binWrap.className = 'vfs-preview-bin mono text-xs';

  const iconEl = document.createElement('div');
  iconEl.style.marginBottom = '8px';
  iconEl.innerHTML = iconFolder({ size: 28 });

  const nameEl = document.createElement('div');
  nameEl.style.fontWeight = '600';
  nameEl.textContent = entry.name;

  const metaEl = document.createElement('div');
  metaEl.className = 'muted mt-xs';
  metaEl.textContent = `Binary file (${mime}) • ${formatBytes(entry.size)}`;

  const hintEl = document.createElement('div');
  hintEl.className = 'muted mt-sm';
  hintEl.textContent = `Binary slice loaded (${slice.length} bytes). Click "Pull Full File" to save locally.`;

  binWrap.append(iconEl, nameEl, metaEl, hintEl);
  container.append(binWrap);
}
