import { useEffect, useRef, useState } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { CODE_LENGTH, cleanCardCode } from '../domain/cardCode';
import { parseCardCode } from '../domain/checkin';
import { shake } from './actions';

// The card code drawn as 8 boxes in two groups (K7QM 4RTX), like the 6-digit sign-in code:
// one real input underneath, so typing, pasting a code or the card's whole link all land in one go.
// onComplete runs at the 8th character. The page passes `error` back to turn the boxes red with the reason under them.

interface Props {
  value: string;
  onChange(v: string): void;
  onComplete(v: string): void;
  error?: string;
  label: string;
  disabled?: boolean;
}

export function CardCodeInput({ value, onChange, onComplete, error, label, disabled }: Props) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [dropped, setDropped] = useState(false);
  const done = useRef(onComplete);
  useEffect(() => { done.current = onComplete; });
  useEffect(() => { if (error) shake(wrap.current); }, [error]);

  const put = (raw: string) => {
    const fromLink = /\/c\//.test(raw) ? parseCardCode(raw) : null;
    const v = fromLink ?? cleanCardCode(raw);
    // Say so when a character was dropped (0, O, 1 and I are never in a code).
    const typed = raw.replace(/[\s-]/g, '');
    setDropped(!fromLink && typed.length > v.length && typed.length <= CODE_LENGTH + 1);
    onChange(v.slice(0, CODE_LENGTH));
    if (v.length >= CODE_LENGTH) done.current(v.slice(0, CODE_LENGTH));
  };

  const active = Math.min(value.length, CODE_LENGTH - 1);
  const box = (i: number) => (
    <Box key={i} aria-hidden sx={{
      width: { xs: 34, sm: 44 }, height: { xs: 46, sm: 52 }, borderRadius: 1.5, display: 'grid', placeItems: 'center',
      fontSize: { xs: 20, sm: 24 }, fontWeight: 600, fontFamily: 'monospace',
      border: 1.5, borderStyle: 'solid',
      borderColor: error ? 'error.main' : i === active && !disabled ? 'primary.main' : 'divider',
      bgcolor: error ? 'rgba(211,47,47,0.04)' : disabled ? 'action.hover' : 'background.paper',
      transition: 'border-color 120ms',
    }}>{value[i] ?? ''}</Box>
  );
  const msgId = 'card-code-msg';
  return (
    <Stack spacing={1} sx={{ alignItems: 'center' }}>
      <Typography component="label" htmlFor="card-code" variant="body2" color="text.secondary">{label}</Typography>
      <Box ref={wrap} sx={{ position: 'relative', display: 'flex', gap: { xs: 0.5, sm: 1 }, justifyContent: 'center' }} onClick={() => ref.current?.focus()}>
        {[0, 1, 2, 3].map(box)}
        <Box aria-hidden sx={{ width: { xs: 8, sm: 16 } }} />
        {[4, 5, 6, 7].map(box)}
        <input
          id="card-code"
          ref={ref}
          value={value}
          onChange={(e) => put(e.target.value)}
          onPaste={(e) => { e.preventDefault(); put(e.clipboardData.getData('text')); }}
          disabled={disabled}
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error || undefined}
          aria-describedby={msgId}
          style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, fontSize: 16, cursor: 'text' }}
        />
      </Box>
      <Typography id={msgId} variant="caption" role={error ? 'alert' : undefined} color={error ? 'error' : 'text.secondary'} sx={{ textAlign: 'center', minHeight: 20 }}>
        {error || (dropped ? t('checkin.noConfusables') : t('checkin.codeHint'))}
      </Typography>
    </Stack>
  );
}
