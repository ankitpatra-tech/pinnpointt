/**
 * In-Flight Privacy Shield for PinnPointt.
 *
 * Removes photo metadata (EXIF, GPS coordinates, camera serial numbers,
 * timestamps, and embedded author details) in-memory before bytes
 * enter the WebRTC DataChannel.
 *
 * For JPEGs: Direct lossless binary segment stripping (removes APP1/EXIF/GPS,
 * APP2, APP13, and COM markers without re-encoding or quality loss).
 * For PNG / WebP: Canvas redraw cleans ancillary metadata chunks.
 */

export interface StripResult {
  file: File;
  stripped: boolean;
  removedBytes: number;
  failed?: boolean;
}

/**
 * Checks if a file is an image format supported by Privacy Shield.
 */
export function isMetadataStrippable(file: File): boolean {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return (
    type === 'image/jpeg' ||
    type === 'image/jpg' ||
    type === 'image/png' ||
    type === 'image/webp' ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.png') ||
    name.endsWith('.webp')
  );
}

/**
 * Strips all metadata from an image file in-memory.
 */
export async function stripImageMetadata(file: File): Promise<StripResult> {
  if (!isMetadataStrippable(file)) {
    return { file, stripped: false, removedBytes: 0 };
  }

  const isJpeg =
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    file.name.toLowerCase().endsWith('.jpg') ||
    file.name.toLowerCase().endsWith('.jpeg');

  try {
    if (isJpeg) {
      const buffer = await file.arrayBuffer();
      const stripped = stripJpegExifLossless(buffer);
      if (stripped.stripped && stripped.removedBytes > 0) {
        const cleanFile = new File([stripped.buffer], file.name, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });
        return { file: cleanFile, stripped: true, removedBytes: stripped.removedBytes };
      }
      if (stripped.parsedCleanly) {
        // JPEG parsed cleanly with zero metadata markers present
        return { file, stripped: false, removedBytes: 0 };
      }
    }

    // Fallback or PNG/WebP: Canvas re-encoding
    const cleanBlob = await stripViaCanvas(file);
    if (cleanBlob) {
      const cleanFile = new File([cleanBlob], file.name, {
        type: cleanBlob.type || file.type,
        lastModified: Date.now(),
      });
      const removedBytes = Math.max(0, file.size - cleanFile.size);
      return { file: cleanFile, stripped: true, removedBytes };
    }
    return { file, stripped: false, removedBytes: 0, failed: true };
  } catch (err) {
    console.warn('[PrivacyShield] Metadata stripping failed, using original file:', err);
    return { file, stripped: false, removedBytes: 0, failed: true };
  }
}

/**
 * Losslessly strips EXIF/GPS (APP1), Extended EXIF (APP2), Camera/Maker APP3-APP12,
 * Photoshop (APP13), APP15, and comment (COM) markers from a JPEG ArrayBuffer
 * without recompressing pixel data. Preserves APP0 (JFIF) and APP14 (Adobe).
 */
export function stripJpegExifLossless(inputBuffer: ArrayBuffer): {
  buffer: ArrayBuffer;
  stripped: boolean;
  removedBytes: number;
  parsedCleanly?: boolean;
} {
  const view = new DataView(inputBuffer);
  const length = inputBuffer.byteLength;

  // Must start with SOI marker (0xFF, 0xD8)
  if (length < 4 || view.getUint8(0) !== 0xff || view.getUint8(1) !== 0xd8) {
    return { buffer: inputBuffer, stripped: false, removedBytes: 0, parsedCleanly: false };
  }

  const parts: Uint8Array[] = [];
  parts.push(new Uint8Array(inputBuffer, 0, 2)); // SOI

  let offset = 2;
  let didStrip = false;
  let removedBytes = 0;

  while (offset < length) {
    if (view.getUint8(offset) !== 0xff) {
      // Non-marker byte before SOS; abort lossless strip and fallback
      return { buffer: inputBuffer, stripped: false, removedBytes: 0, parsedCleanly: false };
    }

    // Per JPEG spec, any number of 0xFF fill bytes may precede a marker byte.
    let markerOffset = offset + 1;
    while (markerOffset < length && view.getUint8(markerOffset) === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= length) {
      return { buffer: inputBuffer, stripped: false, removedBytes: 0, parsedCleanly: false };
    }
    const marker = view.getUint8(markerOffset);
    const markerLen = markerOffset - offset + 1;

    // SOS (Start of Scan 0xDA) or EOI (0xD9): entropy image data begins.
    // Preserve everything from SOS to end of file without modifications.
    if (marker === 0xda || marker === 0xd9) {
      parts.push(new Uint8Array(inputBuffer, offset));
      break;
    }

    // Standalone markers without length: RST0-7, SOI, TEM
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(new Uint8Array(inputBuffer, offset, markerLen));
      offset += markerLen;
      continue;
    }

    if (offset + markerLen + 2 > length) {
      // Truncated header before SOS: bail cleanly without corrupting the file.
      return { buffer: inputBuffer, stripped: false, removedBytes: 0, parsedCleanly: false };
    }
    const segmentLength = view.getUint16(offset + markerLen, false); // big-endian segment length including length bytes
    if (segmentLength < 2) {
      return { buffer: inputBuffer, stripped: false, removedBytes: 0, parsedCleanly: false };
    }
    const totalSegmentBytes = markerLen + segmentLength;

    if (offset + totalSegmentBytes > length) {
      // Truncated segment before SOS: bail cleanly without dropping remainder.
      return { buffer: inputBuffer, stripped: false, removedBytes: 0, parsedCleanly: false };
    }

    // Strip APP1..APP13 (0xE1..0xED), APP15 (0xEF), and COM (0xFE).
    // Preserve APP0 (0xE0 JFIF) and APP14 (0xEE Adobe color transform).
    const shouldStrip =
      (marker >= 0xe1 && marker <= 0xed) ||
      marker === 0xef ||
      marker === 0xfe;

    if (shouldStrip) {
      didStrip = true;
      removedBytes += totalSegmentBytes;
    } else {
      parts.push(new Uint8Array(inputBuffer, offset, totalSegmentBytes));
    }

    offset += totalSegmentBytes;
  }

  if (!didStrip) {
    return { buffer: inputBuffer, stripped: false, removedBytes: 0, parsedCleanly: true };
  }

  // Concatenate cleaned segments
  const totalCleanBytes = parts.reduce((acc, p) => acc + p.byteLength, 0);
  const cleanBuffer = new Uint8Array(totalCleanBytes);
  let cur = 0;
  for (const part of parts) {
    cleanBuffer.set(part, cur);
    cur += part.byteLength;
  }

  return {
    buffer: cleanBuffer.buffer,
    stripped: true,
    removedBytes,
    parsedCleanly: true,
  };
}

const MAX_IMAGE_DIMENSION = 16_384;
const MAX_IMAGE_PIXELS = 64_000_000; // 64 MP ceiling to block decompression bombs

/**
 * Reads PNG IHDR dimensions without decoding pixel data so decompression bombs
 * are rejected before allocating canvas/bitmap memory.
 */
export function readPngDimensions(buffer: ArrayBuffer): { width: number; height: number } | null {
  if (buffer.byteLength < 24) return null;
  const v = new DataView(buffer);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (v.getUint32(0, false) !== 0x89504e47 || v.getUint32(4, false) !== 0x0d0a1a0a) return null;
  // IHDR chunk type: "IHDR" (0x49484452) at offset 12
  if (v.getUint32(12, false) !== 0x49484452) return null;
  return { width: v.getUint32(16, false), height: v.getUint32(20, false) };
}

export function isImageDimensionSafe(width: number, height: number): boolean {
  return (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0 &&
    width <= MAX_IMAGE_DIMENSION &&
    height <= MAX_IMAGE_DIMENSION &&
    width * height <= MAX_IMAGE_PIXELS
  );
}

/**
 * Strips metadata by decoding into an in-memory canvas and re-encoding.
 */
async function stripViaCanvas(file: File): Promise<Blob | null> {
  const mime = file.type || 'image/png';

  // Fast PNG header guard before invoking the image decoder
  if (mime === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
    try {
      const header = await file.slice(0, 24).arrayBuffer();
      const dims = readPngDimensions(header);
      if (dims && !isImageDimensionSafe(dims.width, dims.height)) {
        throw new Error('Image dimensions exceed safe processing limit');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('safe processing limit')) {
        throw err;
      }
    }
  }

  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file);
    try {
      if (!isImageDimensionSafe(bmp.width, bmp.height)) {
        throw new Error('Image dimensions exceed safe processing limit');
      }
      if (typeof OffscreenCanvas !== 'undefined') {
        const offscreen = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = offscreen.getContext('2d');
        if (ctx) {
          ctx.drawImage(bmp, 0, 0);
          return await offscreen.convertToBlob({ type: mime });
        }
      }
    } finally {
      bmp.close();
    }
  }

  // Standard HTML5 Canvas fallback
  return new Promise<Blob | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!isImageDimensionSafe(w, h)) {
        resolve(null);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((blob) => resolve(blob), mime);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}
