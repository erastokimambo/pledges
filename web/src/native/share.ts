import { isNative } from './platform';
import { copyText } from '../components/actions';

/**
 * Open the phone's share sheet (WhatsApp, SMS, Telegram...). Falls back to copying the link.
 * Returns 'shared', 'copied', or 'failed' when even copying was blocked (never claim a copy that didn't happen).
 */
export async function shareLink(opts: { title: string; text: string; url: string }): Promise<'shared' | 'copied' | 'failed'> {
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
  return (await copyText(`${opts.text} ${opts.url}`.trim())) ? 'copied' : 'failed';
}
