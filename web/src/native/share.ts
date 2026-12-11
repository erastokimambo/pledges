import { isNative } from './platform';

/**
 * Open the phone's share sheet (WhatsApp, SMS, Telegram...). Falls back to copying the link.
 * Returns 'shared' or 'copied'.
 */
export async function shareLink(opts: { title: string; text: string; url: string }): Promise<'shared' | 'copied'> {
  try {
    if (isNative) {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: opts.title, text: opts.text, url: opts.url, dialogTitle: opts.title });
      return 'shared';
    }
    if (navigator.share) { await navigator.share(opts); return 'shared'; }
  } catch {
    // Cancelled by the person: fall through to copying.
  }
  await navigator.clipboard?.writeText(`${opts.text} ${opts.url}`.trim());
  return 'copied';
}
