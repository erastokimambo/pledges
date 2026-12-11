import { Capacitor } from '@capacitor/core';

/** True inside the Android app, false on the website. */
export const isNative = Capacitor.isNativePlatform();

/**
 * The public website address. In the Android app location.origin is https://localhost,
 * which is useless in a link sent to a guest, so links always point at the website.
 */
export function publicOrigin(): string {
  if (!isNative) return location.origin;
  return String(import.meta.env.VITE_PUBLIC_URL || 'https://pledges-8xs.pages.dev').replace(/\/$/, '');
}
