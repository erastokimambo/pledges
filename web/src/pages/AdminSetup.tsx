import { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, Paper, Stack, Table, TableBody, TableCell, TableRow, TextField, Typography,
} from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import VerifiedUserOutlined from '@mui/icons-material/VerifiedUserOutlined';
import MailOutlined from '@mui/icons-material/MailOutlined';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { adminApi } from '../data/adminApi';
import { FormDialog, useDirty, CopyButton, ActionButton } from '../components/actions';
import { OtpInput } from '../components/OtpInput';
import { useFeedback } from '../components/feedback';

// Super admin setup that used to need the Supabase dashboard, laid out like Integration keys:
// - Authenticator app: three numbered steps the first time (install, scan, type a code to check it works);
// - Email sending (SMTP): a settings list with one "Edit" dialog. The password never comes back.
// Every save asks for the 6-digit code inside its dialog, and sends at the 6th digit.

type Smtp = { host?: string; port?: string; user?: string; adminEmail?: string; senderName?: string; set?: boolean };
const SMTP_FIELDS = ['host', 'port', 'user', 'pass', 'adminEmail', 'senderName'] as const;
type SmtpField = typeof SMTP_FIELDS[number];
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

/** The 6 code boxes with a clear title; at the 6th digit it presses the dialog's Save. */
function CodeStep({ code, setCode, error, autoSave = true }: { code: string; setCode(v: string): void; error?: string; autoSave?: boolean }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  return (
    <Box ref={ref} sx={{ mt: 3, pt: 2, borderTop: 1, borderColor: 'divider' }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.secrets.codeTitle')}</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{t('admin.secrets.codeHint')}</Typography>
      <OtpInput label={t('admin.otp')} value={code} onChange={setCode} error={!!error} autoSubmit={autoSave}
        onComplete={() => setTimeout(() => (ref.current?.closest('form')?.querySelector('[data-save]') as HTMLButtonElement | null)?.click(), 0)} />
      {error && <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>{error}</Typography>}
    </Box>
  );
}

function Card({ icon, title, status, intro, action, children, id }: {
  icon: React.ReactNode; title: string; status?: React.ReactNode; intro: React.ReactNode; action?: React.ReactNode; children?: React.ReactNode; id: string;
}) {
  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden' }} component="section" aria-labelledby={id}>
      <Stack direction="row" sx={{ alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap', px: 2.5, py: 2 }}>
        <Box sx={{ color: 'text.secondary', pt: 0.25 }} aria-hidden>{icon}</Box>
        <Box sx={{ mr: 'auto', minWidth: 0, flex: 1 }}>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography id={id} variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>{title}</Typography>
            {status}
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{intro}</Typography>
        </Box>
        {action}
      </Stack>
      {children}
    </Paper>
  );
}

export default function AdminSetup() {
  return (
    <Stack spacing={3}>
      <Authenticator />
      <EmailSending />
    </Stack>
  );
}

function Authenticator() {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [qr, setQr] = useState<{ img: string; secret: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const [testing, setTesting] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | undefined>();

  useEffect(() => {
    adminApi<{ enrolled: boolean }>('/admin/2fa').then((r) => setEnrolled(r.enrolled)).catch(() => setEnrolled(null));
  }, []);

  async function start() {
    try {
      const r = await adminApi<{ otpauth: string; secret: string }>('/admin/2fa/setup', { method: 'POST' });
      setQr({ img: await QRCode.toDataURL(r.otpauth, { margin: 1, width: 200 }), secret: r.secret });
      setEnrolled(true);
    } catch (e) { fb.toast({ kind: 'error', text: (e as Error).message }); }
  }

  async function verify() {
    if (code.length !== 6) { setErr(t('admin.secrets.codeNeeded')); return; }
    try {
      await adminApi('/admin/2fa/verify', { method: 'POST' }, code);
      setChecked(true); setTesting(false); setCode(''); setErr(undefined);
      fb.toast({ kind: 'success', text: t('admin.setup.codeWorks') });
    } catch (e) { setCode(''); setErr((e as Error).message); }
  }

  const status = enrolled === null ? null
    : <Chip size="small" variant="outlined" color={enrolled ? 'success' : 'warning'} label={enrolled ? t('admin.setup.on') : t('admin.notSet')} />;

  return (
    <Card id="setup-2fa" icon={<VerifiedUserOutlined />} title={t('admin.setup.twoStep')} status={status}
      intro={enrolled ? t('admin.setup.enrolledShort') : t('admin.setup.twoStepHelp')}
      action={enrolled && !qr ? <Button variant="outlined" onClick={() => { setTesting(true); setCode(''); setErr(undefined); }}>{t('admin.setup.testCode')}</Button> : undefined}>
      {/* First time: three numbered steps. */}
      {(enrolled === false || qr) && (
        <Box component="ol" sx={{ m: 0, px: 2.5, pb: 2.5, pl: 6, '& > li': { py: 1.5, borderTop: 1, borderColor: 'divider' } }}>
          <li>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.setup.step1')}</Typography>
            <Typography variant="body2" color="text.secondary">{t('admin.setup.step1Help')}</Typography>
          </li>
          <li>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.setup.step2')}</Typography>
            {qr ? (
              <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2, mt: 1, alignItems: { sm: 'center' } }}>
                <Box component="img" src={qr.img} alt={t('admin.setup.qrAlt')} sx={{ width: 180, height: 180, bgcolor: '#fff', borderRadius: 1, border: 1, borderColor: 'divider' }} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" color="text.secondary">{t('admin.setup.manual')}</Typography>
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap', my: 0.5 }}>
                    <Typography variant="body2" sx={{ fontFamily: MONO, wordBreak: 'break-all' }}>{qr.secret}</Typography>
                    <CopyButton value={qr.secret} />
                  </Stack>
                  <Alert severity="warning" variant="outlined" sx={{ mt: 1 }}>{t('admin.setup.once')}</Alert>
                </Box>
              </Stack>
            ) : (
              <>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t('admin.setup.step2Help')}</Typography>
                <ActionButton variant="contained" kind="action" run={start}>{t('admin.setup.start')}</ActionButton>
              </>
            )}
          </li>
          <li>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.setup.step3')}</Typography>
            {checked ? (
              <Alert severity="success" variant="outlined" sx={{ mt: 1 }}>{t('admin.setup.codeWorks')}</Alert>
            ) : qr ? (
              <Box component="form" onSubmit={(e) => { e.preventDefault(); void verify(); }} sx={{ maxWidth: 420 }}>
                <CodeStep code={code} setCode={(v) => { setCode(v); setErr(undefined); }} error={err} />
                <ActionButton kind="save" busyLabel={t('admin.setup.checking')} variant="contained" run={verify} sx={{ mt: 1.5 }}>{t('admin.setup.check')}</ActionButton>
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">{t('admin.setup.step3Help')}</Typography>
            )}
          </li>
        </Box>
      )}
      <FormDialog open={testing} title={t('admin.setup.testCode')} dirty={false} onClose={() => setTesting(false)} saveLabel={t('admin.setup.check')} onSave={verify}>
        <Typography variant="body2" color="text.secondary">{t('admin.setup.testHelp')}</Typography>
        <CodeStep code={code} setCode={(v) => { setCode(v); setErr(undefined); }} error={err} />
      </FormDialog>
    </Card>
  );
}

function EmailSending() {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [smtp, setSmtp] = useState<Smtp | null>(null);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<Record<SmtpField, string>>>({});
  const [code, setCode] = useState('');
  const [err, setErr] = useState<{ code?: string; form?: string }>({});
  const dirty = useDirty(draft, open);

  useEffect(() => {
    adminApi<Smtp>('/admin/smtp').then(setSmtp).catch((e) => setLoadError((e as Error).message));
  }, []);

  const openEdit = () => {
    setDraft({ host: smtp?.host ?? '', port: smtp?.port ?? '465', user: smtp?.user ?? '', pass: '', adminEmail: smtp?.adminEmail ?? '', senderName: smtp?.senderName ?? 'Velaro Events' });
    setCode(''); setErr({}); setOpen(true);
  };

  async function save() {
    if (code.length !== 6) { setErr({ code: t('admin.secrets.codeNeeded') }); return; }
    // Only send what changed (an empty password keeps the saved one).
    const body = Object.fromEntries(Object.entries(draft).filter(([k, v]) => v && (k === 'pass' || v !== smtp?.[k as keyof Smtp])));
    if (!Object.keys(body).length) { setOpen(false); return; }
    try {
      await adminApi('/admin/smtp', { method: 'PUT', body: JSON.stringify(body) }, code);
      setSmtp({ ...smtp, ...Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'pass')), set: true });
      setOpen(false);
      fb.toast({ kind: 'success', text: t('admin.setup.smtpSaved') });
    } catch (e) {
      const m = (e as Error).message;
      if (/authenticator|2FA/i.test(m)) { setCode(''); setErr({ code: m }); } else setErr({ form: m });
    }
  }

  const value = (f: SmtpField) => {
    if (f === 'pass') return smtp?.set ? '••••••••' : null;
    return smtp?.[f] || null;
  };
  const status = smtp && <Chip size="small" variant="outlined" color={smtp.set ? 'success' : 'warning'} label={smtp.set ? t('admin.connected') : t('admin.notSet')} />;

  return (
    <Card id="setup-smtp" icon={<MailOutlined />} title={t('admin.setup.email')} status={status} intro={t('admin.setup.emailHelp')}
      action={<Button variant="contained" startIcon={<EditOutlined />} disabled={!smtp} onClick={openEdit}>{smtp?.set ? t('admin.setup.edit') : t('admin.setup.setUp')}</Button>}>
      {loadError && <Alert severity="info" variant="outlined" sx={{ mx: 2.5, mb: 2 }}>{loadError}</Alert>}
      {smtp && (
        <Table size="small" sx={{ '& td': { py: 1.25 } }}>
          <TableBody>
            {SMTP_FIELDS.map((f) => (
              <TableRow key={f}>
                <TableCell sx={{ width: { xs: '45%', sm: 220 }, color: 'text.secondary', whiteSpace: 'normal' }}>{t(`admin.setup.smtp.${f}`)}</TableCell>
                <TableCell sx={{ fontFamily: f === 'senderName' ? undefined : MONO, whiteSpace: 'normal', maxWidth: 'none', overflowWrap: 'anywhere' }}>
                  {value(f) ?? <Typography variant="body2" color="text.secondary" component="span">—</Typography>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <FormDialog open={open} title={t('admin.setup.email')} dirty={dirty} onClose={() => setOpen(false)} onSave={save} maxWidth="sm">
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography variant="caption" color="text.secondary">{t('admin.setup.preset')}</Typography>
            <Chip size="small" label="Hostinger" onClick={() => setDraft((d) => ({ ...d, host: 'smtp.hostinger.com', port: '465' }))} />
            <Chip size="small" label="Gmail" onClick={() => setDraft((d) => ({ ...d, host: 'smtp.gmail.com', port: '465' }))} />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
            <TextField label={t('admin.setup.smtp.host')} value={draft.host ?? ''} onChange={(e) => setDraft({ ...draft, host: e.target.value.trim() })} fullWidth autoComplete="off" />
            <TextField label={t('admin.setup.smtp.port')} value={draft.port ?? ''} onChange={(e) => setDraft({ ...draft, port: e.target.value.replace(/\D/g, '').slice(0, 5) })}
              sx={{ width: { sm: 120 } }} slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
          </Stack>
          <TextField label={t('admin.setup.smtp.user')} value={draft.user ?? ''} onChange={(e) => setDraft({ ...draft, user: e.target.value.trim() })} fullWidth autoComplete="off" />
          <TextField label={t('admin.setup.smtp.pass')} type="password" value={draft.pass ?? ''} onChange={(e) => setDraft({ ...draft, pass: e.target.value })} fullWidth autoComplete="new-password"
            helperText={smtp?.set ? t('admin.setup.passKeep') : undefined} />
          <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
            <TextField label={t('admin.setup.smtp.adminEmail')} type="email" value={draft.adminEmail ?? ''} onChange={(e) => setDraft({ ...draft, adminEmail: e.target.value.trim() })} fullWidth />
            <TextField label={t('admin.setup.smtp.senderName')} value={draft.senderName ?? ''} onChange={(e) => setDraft({ ...draft, senderName: e.target.value })} fullWidth />
          </Stack>
          {err.form && <Alert severity="error" variant="outlined">{err.form}</Alert>}
        </Stack>
        <CodeStep code={code} setCode={(v) => { setCode(v); setErr({}); }} error={err.code} />
      </FormDialog>
    </Card>
  );
}
