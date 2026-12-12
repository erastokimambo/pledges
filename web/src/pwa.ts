import { isNative } from './native/platform';

// Android app: the hardware back button goes back a page, and closes the app on the first screen.
export async function setupNative() {
  if (!isNative) return;
  // Seam used by the event-day Check-in page (web/src/checkin/scanner.ts): native scanner instead of the web camera.
  const { scanQr } = await import('./native/scanner');
  (window as unknown as { PledgesNative: { scanQr: () => Promise<string | null> } }).PledgesNative = {
    scanQr: async () => { const r = await scanQr(); return r.status === 'ok' ? r.value : null; },
  };
  const { App } = await import('@capacitor/app');
  App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) history.back();
    else App.exitApp();
  });
}

// Website only: register the offline worker. Inside the Android app the files are already local.
export async function registerPwa() {
  if (isNative || !('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const { registerSW } = await import('virtual:pwa-register');
  registerSW({ immediate: true });
}
