/**
 * PinnPointt — Hardware-Accelerated & Universal Camera QR Scanner
 * Uses native BarcodeDetector API when available, falling back to pure jsQR.
 */

type JsQRFn = (typeof import('jsqr'))['default'];
let jsQRPromise: Promise<JsQRFn> | null = null;
let cachedJsQR: JsQRFn | null = null;

const MAX_SCAN_EDGE = 512;

async function loadJsQR(): Promise<JsQRFn> {
  if (cachedJsQR) return cachedJsQR;
  if (!jsQRPromise) {
    jsQRPromise = import('jsqr')
      .then((mod) => {
        cachedJsQR = (mod.default ?? mod) as unknown as JsQRFn;
        return cachedJsQR;
      })
      .catch((err) => {
        jsQRPromise = null;
        throw err;
      });
  }
  return jsQRPromise;
}

export interface RoomInvite {
  code: string;
  secret?: string;
}

const INVITE_SECRET_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Extracts both the room code and optional out-of-band #k= invite secret from
 * a QR payload, invite URL, or raw room code string.
 */
export function extractRoomInvite(raw: string): RoomInvite | null {
  if (!raw) return null;
  const str = raw.trim();

  // Reject explicit dangerous/non-HTTP URI schemes immediately (no regex fallthrough).
  const schemeMatch = str.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    const isInvitePrefix = scheme === 'room' || scheme === 'pin' || scheme === 'pinnpointt';
    if (!isInvitePrefix && scheme !== 'http' && scheme !== 'https') {
      return null;
    }
  }

  // 1. Direct URL check: URL with room query parameter and optional #k= fragment secret
  try {
    const url = new URL(str, window.location.origin);
    const hash = url.hash.replace(/^#/, '');
    const hashParams = new URLSearchParams(hash);
    const rawSecret = hashParams.get('k')?.trim() || '';
    const secret = INVITE_SECRET_PATTERN.test(rawSecret) ? rawSecret : undefined;

    const roomParam = url.searchParams.get('room');
    if (roomParam && /^[A-Za-z0-9]{6,8}$/.test(roomParam.trim())) {
      return { code: roomParam.trim().toUpperCase(), secret };
    }
    const hashRoom = hashParams.get('room');
    if (hashRoom && /^[A-Za-z0-9]{6,8}$/.test(hashRoom.trim())) {
      return { code: hashRoom.trim().toUpperCase(), secret };
    }
    const pathMatch = url.pathname.match(/\/([A-Za-z0-9]{6})$/);
    if (pathMatch) return { code: pathMatch[1].toUpperCase(), secret };
  } catch {
    // not a valid full URL
  }

  // 2. Query param string like "room=ABC234#k=..."
  const paramMatch = str.match(/[?&#]room=([A-Za-z0-9]{6,8})/i);
  if (paramMatch) {
    const secretMatch = str.match(/[#&]k=([A-Za-z0-9_-]{16,64})/i);
    return {
      code: paramMatch[1].toUpperCase(),
      secret: secretMatch ? secretMatch[1] : undefined,
    };
  }

  // 3. Prefix like "ROOM:ABC234" or "PIN:ABC234"
  const prefixMatch = str.match(/^(?:ROOM|PIN|PINNPOINTT):?\s*([A-Za-z0-9]{6,8})$/i);
  if (prefixMatch) return { code: prefixMatch[1].toUpperCase() };

  // 4. Raw 6-character code
  if (/^[A-Za-z0-9]{6}$/.test(str)) {
    return { code: str.toUpperCase() };
  }

  return null;
}

export function extractRoomCode(raw: string): string | null {
  return extractRoomInvite(raw)?.code ?? null;
}

export interface QRScannerSession {
  stop: () => void;
}

export async function startCameraQRScanner(
  videoEl: HTMLVideoElement,
  onDetected: (code: string, secret?: string) => void,
  onError: (err: Error) => void,
  isAborted?: () => boolean,
): Promise<QRScannerSession> {
  let stream: MediaStream | null = null;
  let isRunning = true;
  let animFrameId: number | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let barcodeDetectorFailures = 0;
  let emptyNativeFrames = 0;
  let jsQRFailures = 0;

  try {
    // Request environment camera for mobile scanning, fallback to default camera
    const constraints: MediaStreamConstraints = {
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    };

    stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (!isRunning || isAborted?.()) {
      stop();
      return { stop };
    }
    videoEl.srcObject = stream;
    videoEl.setAttribute('playsinline', 'true');
    await videoEl.play();

    // Check for native BarcodeDetector
    const hasBarcodeDetector = 'BarcodeDetector' in window;
    let barcodeDetector: any = null;
    if (hasBarcodeDetector) {
      try {
        barcodeDetector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        barcodeDetector = null;
      }
    }
    if (!barcodeDetector) {
      void loadJsQR().catch(() => {});
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const scanFrame = async () => {
      if (!isRunning) return;

      if (videoEl.readyState >= videoEl.HAVE_CURRENT_DATA && videoEl.videoWidth > 0) {
        let detectedRaw: string | null = null;

        if (barcodeDetector) {
          try {
            const barcodes = await barcodeDetector.detect(videoEl);
            barcodeDetectorFailures = 0;
            if (barcodes && barcodes.length > 0) {
              emptyNativeFrames = 0;
              detectedRaw = barcodes[0].rawValue || barcodes[0].data || null;
            } else {
              emptyNativeFrames += 1;
            }
          } catch {
            barcodeDetectorFailures += 1;
          }
        }

        // Load/run software jsQR when native BarcodeDetector is absent, throwing,
        // or returning empty results repeatedly (guards broken/stub native backends).
        const shouldUseJsQR =
          !barcodeDetector ||
          barcodeDetectorFailures >= 3 ||
          (emptyNativeFrames >= 5 && (emptyNativeFrames - 5) % 3 === 0);
        if (!detectedRaw && shouldUseJsQR && ctx && jsQRFailures < 5) {
          try {
            const decode = await loadJsQR();
            if (!isRunning) return;
            const vw = videoEl.videoWidth;
            const vh = videoEl.videoHeight;
            const longest = Math.max(vw, vh);
            const scale = longest > MAX_SCAN_EDGE ? MAX_SCAN_EDGE / longest : 1;
            const targetW = Math.max(1, Math.round(vw * scale));
            const targetH = Math.max(1, Math.round(vh * scale));
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            ctx.drawImage(videoEl, 0, 0, targetW, targetH);
            const imgData = ctx.getImageData(0, 0, targetW, targetH);
            const qr = decode(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: 'dontInvert',
            });
            jsQRFailures = 0;
            if (qr && qr.data) {
              detectedRaw = qr.data;
            }
          } catch {
            jsQRFailures += 1;
            if (jsQRFailures >= 5) {
              onError(new Error('QR decoder failed to initialize. Try reloading or entering the code manually.'));
            }
          }
        }

        if (detectedRaw) {
          const invite = extractRoomInvite(detectedRaw);
          if (invite) {
            isRunning = false;
            stop();
            onDetected(invite.code, invite.secret);
            return;
          }
        }
      }

      if (isRunning) {
        animFrameId = requestAnimationFrame(() => {
          if (!isRunning) return;
          timeoutId = setTimeout(() => {
            timeoutId = null;
            void scanFrame().catch(() => {});
          }, 80);
        });
      }
    };

    void scanFrame().catch(() => {});
  } catch (err) {
    isRunning = false;
    stop();
    onError(err instanceof Error ? err : new Error(String(err)));
  }

  function stop() {
    isRunning = false;
    if (animFrameId !== null) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    videoEl.srcObject = null;
  }

  return { stop };
}
