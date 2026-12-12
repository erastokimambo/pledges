import { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { adminApi } from '../data/adminApi';

type Msg = { sev: 'success' | 'error' | 'info'; text: string } | null;
type Smtp = { host?: string; port?: string; user?: string; adminEmail?: string; senderName?: string; set?: boolean };
const SMTP_FIELDS = ['host', 'port', 'user', 'pass', 'adminEmail', 'senderName'] as const;

/**
 * Super admin setup that used to need the Supabase dashboard:
 * - the authenticator app (two-step codes) for this account, first time only;
 * - email sending (SMTP) for sign-up confirmations and password resets.
 */
export default function AdminSetup({ otp, onMessage }: { otp: string; onMessage: (m: Msg) => void }) {
  const { t } = useTranslation();
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [qr, setQr] = useState<{ img: string; secret: string } | null>(null);
  const [smtp, setSmtp] = useState<Smtp | null>(null);
  const [smtpError, setSmtpError] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminApi<{ enrolled: boolean }>('/admin/2fa').then((r) => setEnrolled(r.enrolled)).catch(() => setEnrolled(null));
    adminApi<Smtp>('/admin/smtp').then(setSmtp).catch((e) => setSmtpError((e as Error).message));
  }, []);

  async function setup2fa() {
    setBusy(true);
    try {
      const r = await adminApi<{ otpauth: string; secret: string }>('/admin/2fa/setup', { method: 'POST' });
      setQr({ img: await QRCode.toDataURL(r.otpauth, { margin: 1, width: 200 }), secret: r.secret });
      setEnrolled(true);
    } catch (e) {
      onMessage({ sev: 'error', text: (e as Error).message });
    } finally { setBusy(false); }
  }

  async function saveSmtp() {
    setBusy(true);
    try {
      await adminApi('/admin/smtp', { method: 'PUT', body: JSON.stringify(draft) }, otp);
      setSmtp({ ...smtp, ...Object.fromEntries(Object.entries(draft).filter(([k, v]) => k !== 'pass' && v)), set: true });
      setDraft({});
      onMessage({ sev: 'success', text: t('admin.setup.smtpSaved') });
    } catch (e) {
      onMessage({ sev: 'error', text: (e as Error).message });
    } finally { setBusy(false); }
  }

  return (
    <>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('admin.setup.title')}</Typography>
      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack spacing={3}>
          <Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.setup.twoStep')}</Typography>
              {enrolled !== null && <Chip label={enrolled ? t('admin.setup.on') : t('admin.notSet')} color={enrolled ? 'success' : 'default'} variant="outlined" />}
            </Stack>
            {qr ? (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
                <Box component="img" src={qr.img} alt={t('admin.setup.qrAlt')} sx={{ width: 200, height: 200, bgcolor: '#fff', borderRadius: 1 }} />
                <Box>
                  <Typography variant="body2" sx={{ mb: 1 }}>{t('admin.setup.scan')}</Typography>
                  <Typography variant="body2" color="text.secondary">{t('admin.setup.manual')}</Typography>
                  <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{qr.secret}</Typography>
                  <Alert severity="warning" variant="outlined" sx={{ mt: 1.5 }}>{t('admin.setup.once')}</Alert>
                </Box>
              </Stack>
            ) : enrolled ? (
              <Typography variant="body2" color="text.secondary">{t('admin.setup.enrolled')}</Typography>
            ) : (
              <>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t('admin.setup.twoStepHelp')}</Typography>
                <Button variant="contained" disabled={busy || enrolled === null} onClick={setup2fa}>{t('admin.setup.start')}</Button>
              </>
            )}
          </Box>

          <Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.setup.email')}</Typography>
              {smtp && <Chip label={smtp.set ? t('admin.connected') : t('admin.notSet')} color={smtp.set ? 'success' : 'default'} variant="outlined" />}
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t('admin.setup.emailHelp')}</Typography>
            {smtpError && <Alert severity="info" variant="outlined" sx={{ mb: 1.5 }}>{smtpError}</Alert>}
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 1.5 }}>
              {SMTP_FIELDS.map((f) => (
                <TextField key={f} label={t(`admin.setup.smtp.${f}`)} type={f === 'pass' ? 'password' : 'text'} autoComplete="off"
                  placeholder={f === 'pass' ? (smtp?.set ? '••••' : '') : smtp?.[f] ?? (f === 'port' ? '465' : '')}
                  value={draft[f] ?? ''} disabled={!!smtpError} onChange={(e) => setDraft({ ...draft, [f]: e.target.value })} />
              ))}
              <Button variant="contained" disabled={busy || !!smtpError || otp.length !== 6 || !Object.values(draft).some(Boolean)} onClick={saveSmtp}>
                {t('common.save')}
              </Button>
            </Stack>
            {otp.length !== 6 && <Typography variant="caption" color="text.secondary">{t('admin.setup.needsCode')}</Typography>}
          </Box>
        </Stack>
      </Paper>
    </>
  );
}
