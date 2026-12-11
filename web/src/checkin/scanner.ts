// QR scanning behind one small interface, so the Android app can swap in a native scanner.
//
// Web: the phone camera through getUserMedia, decoded with the browser's BarcodeDetector where it
// exists (Chrome on Android) and with jsQR everywhere else (iPhone Safari, desktop).
// Native: if the app wrapper sets window.PledgesNative.scanQr, the page uses that instead and shows
// no video. It must resolve with the QR text, or null when the usher cancels.

import jsQR from 'jsqr';

declare global {
  interface Window {
    PledgesNative?: { scanQr?: () => Promise<string | null> };
  }
}

/** A native scanner provided by the app wrapper, if any. */
export const nativeScanQr = (): (() => Promise<string | null>) | null =>
  (typeof window !== 'undefined' && window.PledgesNative?.scanQr) || null;

export const cameraSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

async function makeDetector(): Promise<Detector | null> {
  const BD = (globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (!BD) return null;
  try {
    const formats = (await BD.getSupportedFormats?.()) ?? ['qr_code'];
    return formats.includes('qr_code') ? new BD({ formats: ['qr_code'] }) : null;
  } catch { return null; }
}

/**
 * Starts the back camera in `video` and calls onText for each QR it reads (the same text at most once
 * every 2.5 s, so holding a card still does not scan it ten times). Returns a function that stops the camera.
 */
export async function startCameraScanner(video: HTMLVideoElement, onText: (text: string) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', 'true'); // iPhone: play inside the page, not full screen
  video.muted = true;
  await video.play();

  const detector = await makeDetector();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let stopped = false;
  let last = { text: '', at: 0 };
  let timer: ReturnType<typeof setTimeout>;

  const emit = (text: string) => {
    const now = Date.now();
    if (text === last.text && now - last.at < 2500) return;
    last = { text, at: now };
    onText(text);
  };

  const tick = async () => {
    if (stopped) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        if (detector) {
          const found = await detector.detect(video);
          if (found[0]?.rawValue) emit(found[0].rawValue);
        } else if (ctx) {
          // Decode a centred square, scaled down: fast enough on a cheap Android phone.
          const side = Math.min(video.videoWidth, video.videoHeight);
          const size = Math.min(side, 640);
          canvas.width = size; canvas.height = size;
          ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
          const img = ctx.getImageData(0, 0, size, size);
          const code = jsQR(img.data, size, size, { inversionAttempts: 'dontInvert' });
          if (code?.data) emit(code.data);
        }
      }
    } catch { /* a bad frame; try the next one */ }
    timer = setTimeout(tick, 150);
  };
  void tick();

  return () => {
    stopped = true;
    clearTimeout(timer);
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
}
