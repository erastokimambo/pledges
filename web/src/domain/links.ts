// Links that go out inside SMS and WhatsApp texts.

/**
 * Card link for a text message. Every character counts in an SMS (160 per part), so when a short
 * domain is set (VITE_SHORT_URL, e.g. "michango.co.tz") it is used as written, with or without
 * https://. Without one the full site address is used. QR codes keep the full https address.
 */
export function textCardLink(code: string, fullBase: string, shortBase?: string | null): string {
  const base = (shortBase?.trim() || fullBase).replace(/\/+$/, '');
  return `${base}/c/${code}`;
}
