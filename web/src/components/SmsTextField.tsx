import { TextField, type TextFieldProps } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { smsCount } from '../domain/messages';

/**
 * Message box for SMS text. Shows "123/160 characters · 1 SMS" under the box, and once the text
 * needs more than one SMS (over 160 characters, or 70 with emoji/special letters) a pulsing red
 * ring warns that each message will cost more credits. Reduced motion: the ring stays still.
 */
export function SmsTextField({ sms, counted, helperText, sx, ...props }: TextFieldProps & {
  /** Count characters only for SMS; WhatsApp has no 160 limit. */
  sms: boolean;
  /** The text that will actually be sent (placeholders filled). Defaults to the box's value. */
  counted?: string;
}) {
  const { t } = useTranslation();
  const c = sms ? smsCount(counted ?? String(props.value ?? '')) : null;
  const over = !!c && c.parts > 1;
  const counter = c && (
    <span style={{ display: 'block', fontVariantNumeric: 'tabular-nums' }} aria-live="polite">
      {t('messages.charCount', { used: c.used, limit: c.limit, count: c.parts })}
    </span>
  );
  return (
    <TextField
      {...props}
      helperText={<>{helperText}{counter}</>}
      slotProps={{ ...props.slotProps, formHelperText: { sx: over ? { color: 'error.main', fontWeight: 600 } : undefined } }}
      sx={[
        over && {
          '@keyframes pledges-sms-ring': {
            '0%, 100%': { boxShadow: '0 0 0 2px rgba(211, 47, 47, 0.9)' },
            '50%': { boxShadow: '0 0 0 6px rgba(211, 47, 47, 0.25)' },
          },
          '& .MuiOutlinedInput-root': { borderRadius: 1, animation: 'pledges-sms-ring 1.4s ease-in-out infinite' },
          '& .MuiOutlinedInput-notchedOutline': { borderColor: 'error.main' },
          '@media (prefers-reduced-motion: reduce)': {
            '& .MuiOutlinedInput-root': { animation: 'none', boxShadow: '0 0 0 3px rgba(211, 47, 47, 0.9)' },
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
