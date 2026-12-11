import { useEffect, useRef } from 'react';
import { Box } from '@mui/material';

// A 6-digit code box, ported from The Table's sign-in (one real input drawn as six boxes) with Mifumo's autofill:
// - one real <input autocomplete="one-time-code">, so iPhone's "From Messages" suggestion, Android's own fill
//   and a pasted code all land in one go;
// - Android Chrome reads the code straight from the text (WebOTP; the SMS ends "@this-site #123456");
// - a link ending in #123456 fills the box, and the code comes off the address bar.
// onComplete runs once all six digits are in.

interface Props {
  value: string;
  onChange(v: string): void;
  onComplete?(v: string): void;
  disabled?: boolean;
  error?: boolean;
  label: string;
}

export function OtpInput({ value, onChange, onComplete, disabled, error, label }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(onComplete);
  useEffect(() => { done.current = onComplete; });

  const put = (raw: string) => {
    const v = raw.replace(/\D/g, '').slice(0, 6);
    onChange(v);
    if (v.length === 6) done.current?.(v);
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

  const active = Math.min(value.length, 5);
  return (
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
        disabled={disabled}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        maxLength={6}
        style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, fontSize: 16, cursor: 'text' }}
      />
    </Box>
  );
}
