import { IconButton, Stack, Tooltip } from '@mui/material';
import SmsOutlined from '@mui/icons-material/SmsOutlined';
import WhatsApp from '@mui/icons-material/WhatsApp';
import CallOutlined from '@mui/icons-material/CallOutlined';
import { useTranslation } from 'react-i18next';
import { normalizePhone } from '../domain/phone';

// SMS, WhatsApp and Call for one person, from the organiser's own phone (not the app's paid SMS).
// The message is typed in for them; they can change it before sending. Clicks don't open the row.

export function ContactActions({ phone, name, text, whatsapp = true }: { phone?: string; name: string; text?: string; whatsapp?: boolean }) {
  const { t } = useTranslation();
  const n = normalizePhone(phone);
  if (!n) return <>—</>;
  const body = text ? encodeURIComponent(text) : '';
  // iPhone wants "&body=", Android "?body="; "?&body=" works on both.
  const links = [
    { key: 'sms', href: `sms:${n}${body ? `?&body=${body}` : ''}`, label: t('contactActions.sms', { name }), icon: <SmsOutlined fontSize="small" /> },
    { key: 'wa', href: `https://wa.me/${n.slice(1)}${body ? `?text=${body}` : ''}`, label: t('contactActions.whatsapp', { name }), icon: <WhatsApp fontSize="small" />, external: true },
    { key: 'call', href: `tel:${n}`, label: t('contactActions.call', { name }), icon: <CallOutlined fontSize="small" /> },
  ];
  const shown = whatsapp ? links : links.filter((l) => l.key !== 'wa');
  return (
    <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()} sx={{ ml: -1 }}>
      {shown.map((l) => (
        <Tooltip key={l.key} title={l.label}>
          <IconButton component="a" href={l.href} aria-label={l.label} size="small"
            {...(l.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            sx={{ width: 44, height: 44, color: l.key === 'wa' ? 'var(--pl-wa)' : 'text.secondary' }}>
            {l.icon}
          </IconButton>
        </Tooltip>
      ))}
    </Stack>
  );
}
