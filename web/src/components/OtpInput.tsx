import { useEffect, useRef, useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import ContentPaste from '@mui/icons-material/ContentPasteOutlined';
import { useTranslation } from 'react-i18next';
import { cleanCode } from '../domain/codes';

// A 6-digit code box, ported from The Table's sign-in (one real input drawn as six boxes) with Mifumo's autofill:
// - one real <input autocomplete="one-time-code">, so iPhone's "From Messages" suggestion, Android's own fill
//   and a pasted code all land in one go;
// - Android Chrome reads the code straight from the text (WebOTP; the SMS ends "@this-site #123456");
// - a link ending in #123456 fills the box, and the code comes off the address bar.
// - pasting cleans the code ("089 219", "089219 is your code"); a Paste button shows where the browser allows it.
// onComplete runs once all six digits are in, unless autoSubmit is false (a choice still to make on the page).

interface Props {
  value: string;
  onChange(v: string): void;
  onComplete?(v: string): void;
  disabled?: boolean;
  error?: boolean;
  label: string;
  /** Send as soon as the last digit is in. Turn off when the page still has a choice to make. */
  autoSubmit?: boolean;
}

export function OtpInput({ value, onChange, onComplete, disabled, error, label, autoSubmit = true }: Props) {
  const { t } = useTranslation();
  const [pasteHelp, setPasteHelp] = useState('');
  const canRead = typeof navigator !== 'undefined' && !!navigator.clipboard?.readText && window.isSecureContext;
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(onComplete);
  useEffect(() => { done.current = onComplete; });

  const put = (raw: string) => {
    const v = cleanCode(raw);
    onChange(v);
    if (v.length === 6 && autoSubmit) done.current?.(v);
  };

  useEffect(() => {
    ref.current?.focus();
    const m = /^#(\d{6})$/.exec(location.hash);
    if (m) {
      history.replaceState(null, '', location.pathname + location.search);
      put(m[1]);
      return;
    }
    if (!('OTPCredential' in window) || !navigator.credentials) return;
    const stop = new AbortController();
    navigator.credentials
      .get({ otp: { transport: ['sms'] }, signal: stop.signal } as CredentialRequestOptions)
      .then((c) => { const code = (c as unknown as { code?: string } | null)?.code; if (code) put(code); })
      .catch(() => undefined);
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pasteNow = async () => {
    try { const x = await navigator.clipboard.readText(); put(x); ref.current?.focus(); setPasteHelp(''); }
    catch {
      const touch = matchMedia('(pointer: coarse)').matches;
      setPasteHelp(touch ? t('ui.pasteHelpTouch') : /Mac/.test(navigator.platform) ? t('ui.pasteHelpMac') : t('ui.pasteHelpPc'));
      ref.current?.focus();
    }
  };

  const active = Math.min(value.length, 5);
  return (
    <Stack spacing={1} sx={{ alignItems: 'center' }}>
    <Box sx={{ position: 'relative', display: 'flex', gap: 1, justifyContent: 'center' }} onClick={() => ref.current?.focus()}>
      {Array.from({ length: 6 }, (_, i) => (
        <Box key={i} aria-hidden sx={{
          width: 44, height: 52, borderRadius: 1.5, display: 'grid', placeItems: 'center',
          fontSize: 24, fontWeight: 600, fontVariantNumeric: 'tabular-nums',
          border: 1.5, borderStyle: 'solid',
          borderColor: error ? 'error.main' : i === active && !disabled ? 'primary.main' : 'divider',
          bgcolor: disabled ? 'action.hover' : 'background.paper',
          transition: 'border-color 120ms',
        }}>{value[i] ?? ''}</Box>
      ))}
      <input
        ref={ref}
        aria-label={label}
        value={value}
        onChange={(e) => put(e.target.value)}
        onPaste={(e) => { e.preventDefault(); put(e.clipboardData.getData('text')); }}
        disabled={disabled}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, fontSize: 16, cursor: 'text' }}
      />
    </Box>
    {!disabled && value.length < 6 && (canRead
      ? <Button size="small" startIcon={<ContentPaste fontSize="small" />} onClick={pasteNow}>{t('ui.paste')}</Button>
      : <Typography variant="caption" color="text.secondary">{matchMedia('(pointer: coarse)').matches ? t('ui.pasteHelpTouch') : /Mac/.test(navigator.platform) ? t('ui.pasteHelpMac') : t('ui.pasteHelpPc')}</Typography>)}
    {pasteHelp && <Typography variant="caption" color="text.secondary" role="status">{pasteHelp}</Typography>}
    </Stack>
  );
}
