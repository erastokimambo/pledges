import { useEffect, useState } from 'react';
import { Navigate, Link as RouterLink } from 'react-router-dom';
import { Box, Button, Paper, Stack, TextField, Typography, Alert, Link, Divider, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { FirebaseError } from 'firebase/app';
import { useTranslation } from 'react-i18next';
import { useAuth, OtpError, PHONE_SIGNIN } from '../auth/AuthContext';
import { MODE } from '../data';
import { setLang } from '../i18n';
import { formatPhone } from '../domain/phone';
import { OtpInput } from '../components/OtpInput';

type Mode = 'signin' | 'signup' | 'reset';
type Step = 'number' | 'code' | 'name';
const PENDING = 'epp-otp-phone';
const RESEND_S = 60;

function emailError(e: unknown): string {
  const code = e instanceof FirebaseError ? e.code : '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'invalid-credential';
  for (const k of ['email-already-in-use', 'weak-password', 'invalid-email', 'too-many-requests']) if (code.includes(k)) return k;
  return 'other';
}

export default function Login() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [method, setMethod] = useState<'phone' | 'email'>(PHONE_SIGNIN ? 'phone' : 'email');
  const [naming, setNaming] = useState(false);
  const [holding, setHolding] = useState(false);
  if (user && !naming && !holding) return <Navigate to="/events" replace />;

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Paper sx={{ p: 4, width: '100%', maxWidth: 420 }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="overline" color="secondary">Michango · Pledges</Typography>
          <ToggleButtonGroup size="small" exclusive value={i18n.language.startsWith('sw') ? 'sw' : 'en'} onChange={(_, v) => v && setLang(v)}>
            <ToggleButton value="sw" sx={{ py: 0.25 }}>SW</ToggleButton>
            <ToggleButton value="en" sx={{ py: 0.25 }}>EN</ToggleButton>
          </ToggleButtonGroup>
        </Stack>
        {MODE === 'demo' ? <Demo /> : (
          <>
            <Box sx={{ mt: 2 }}>
              {method === 'phone' && PHONE_SIGNIN
                ? <PhoneSignIn onNaming={setNaming} onHolding={setHolding} />
                : <EmailSignIn />}
            </Box>
            {/* Phone is the main way in (sign in and sign up); email is the fallback. */}
            {PHONE_SIGNIN && !naming && (
              <>
                <Divider sx={{ my: 3, color: 'text.secondary', typography: 'body2' }}>{t('auth.or')}</Divider>
                <Button fullWidth variant="outlined" onClick={() => setMethod(method === 'phone' ? 'email' : 'phone')}>
                  {method === 'phone' ? t('auth.useEmail') : t('auth.usePhone')}
                </Button>
              </>
            )}
          </>
        )}
      </Paper>
      <Link component={RouterLink} to="/home" variant="body2" color="text.secondary" sx={{ mt: 2 }}>← {t('auth.home')}</Link>
    </Box>
  );
}

function Demo() {
  const { t } = useTranslation();
  const { signInDemo } = useAuth();
  return (
    <>
      <Typography variant="h5" sx={{ mb: 0.5 }}>{t('auth.signin')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>{t('auth.tagline')}</Typography>
      <Stack spacing={2}>
        <Alert severity="info" variant="outlined">{t('auth.demoNote')}</Alert>
        <Button variant="contained" size="large" onClick={signInDemo}>{t('auth.openDemo')}</Button>
      </Stack>
    </>
  );
}

// ---- Phone: number → 6-digit code → name (first time only) ----
function PhoneSignIn({ onNaming, onHolding }: { onNaming(v: boolean): void; onHolding(v: boolean): void }) {
  const { t } = useTranslation();
  const { sendPhoneCode, verifyPhoneCode, setName } = useAuth();
  // A link from the text (…/login#123456) opened in this browser carries on with the number asked for here.
  const [phone, setPhone] = useState(() => sessionStorage.getItem(PENDING) ?? '');
  const [step, setStep] = useState<Step>(() => (sessionStorage.getItem(PENDING) && /^#\d{6}$/.test(location.hash) ? 'code' : 'number'));
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [name, setNameValue] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const say = (x: unknown) => {
    if (x instanceof OtpError) {
      if (x.code === 'wait' && x.wait) setWait(x.wait);
      setErr(t(`auth.otpErrors.${x.code}`, { s: x.wait ?? RESEND_S, defaultValue: t('auth.otpErrors.server') }));
    } else setErr(t('auth.otpErrors.server'));
  };

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setErr(''); setBusy(true);
    try {
      const p = await sendPhoneCode(step === 'number' ? typed : phone);
      setPhone(p); sessionStorage.setItem(PENDING, p);
      setCode(''); setStep('code'); setWait(RESEND_S);
    } catch (x) { say(x); } finally { setBusy(false); }
  }

  async function verify(c = code) {
    if (busy || c.length !== 6) return;
    setErr(''); setBusy(true); onHolding(true);
    try {
      const isNew = await verifyPhoneCode(phone, c);
      sessionStorage.removeItem(PENDING);
      if (isNew) { onNaming(true); setStep('name'); }
    } catch (x) { say(x); setCode(''); } finally { setBusy(false); onHolding(false); }
  }

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await setName(name); } catch { /* the name can be added later */ }
    onNaming(false);
  }

  if (step === 'name') return (
    <Stack spacing={2} component="form" onSubmit={saveName}>
      <Typography variant="h5">{t('auth.nameTitle')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('auth.nameNote')}</Typography>
      <TextField label={t('auth.name')} value={name} onChange={(e) => setNameValue(e.target.value)} autoComplete="name" required autoFocus />
      <Button type="submit" variant="contained" size="large" disabled={busy || !name.trim()}>{t('auth.continue')}</Button>
    </Stack>
  );

  if (step === 'code') return (
    <Stack spacing={2.5} component="form" onSubmit={(e) => { e.preventDefault(); verify(); }}>
      <Box>
        <Typography variant="h5" sx={{ mb: 0.5 }}>{t('auth.codeTitle')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('auth.codeSent', { phone: formatPhone(phone) })}</Typography>
      </Box>
      {err && <Alert severity="error">{err}</Alert>}
      <OtpInput label={t('auth.codeLabel')} value={code} onChange={setCode} onComplete={verify} disabled={busy} error={!!err} />
      <Button type="submit" variant="contained" size="large" disabled={busy || code.length !== 6}>{t('auth.verify')}</Button>
      <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
        <Link component="button" type="button" variant="body2" disabled={busy || wait > 0} onClick={() => send()}
          sx={wait > 0 ? { color: 'text.disabled', textDecoration: 'none', cursor: 'default' } : undefined}>
          {wait > 0 ? t('auth.resendIn', { s: wait }) : t('auth.resend')}
        </Link>
        <Link component="button" type="button" variant="body2" onClick={() => { setStep('number'); setErr(''); setTyped(formatPhone(phone)); }}>
          {t('auth.changeNumber')}
        </Link>
      </Stack>
    </Stack>
  );

  return (
    <Stack spacing={2} component="form" onSubmit={send}>
      <Box>
        <Typography variant="h5" sx={{ mb: 0.5 }}>{t('auth.phoneTitle')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('auth.phoneNote')}</Typography>
      </Box>
      {err && <Alert severity="error">{err}</Alert>}
      <TextField label={t('auth.phone')} value={typed} onChange={(e) => setTyped(e.target.value)} type="tel" inputMode="tel"
        autoComplete="tel-national" required autoFocus helperText={t('auth.phoneHint')} />
      <Button type="submit" variant="contained" size="large" disabled={busy || !typed.trim()}>{t('auth.sendCode')}</Button>
    </Stack>
  );
}

// ---- Email and password (unchanged flow, now translated) ----
function EmailSignIn() {
  const { t } = useTranslation();
  const { signInEmail, signUp, resetPassword } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setInfo(''); setBusy(true);
    try {
      if (mode === 'signin') await signInEmail(email, password);
      else if (mode === 'signup') {
        if (password.length < 8) throw new FirebaseError('auth/weak-password', '');
        await signUp(name, email, password);
      } else {
        await resetPassword(email);
        setInfo(t('auth.resetSent'));
      }
    } catch (x) { setErr(t(`auth.errors.${emailError(x)}`)); } finally { setBusy(false); }
  }

  return (
    <Stack spacing={2} component="form" onSubmit={submit}>
      <Box>
        <Typography variant="h5" sx={{ mb: 0.5 }}>{t(`auth.${mode}`)}</Typography>
        <Typography variant="body2" color="text.secondary">{t('auth.tagline')}</Typography>
      </Box>
      {err && <Alert severity="error">{err}</Alert>}
      {info && <Alert severity="success">{info}</Alert>}
      {mode === 'signup' && <TextField label={t('auth.name')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />}
      <TextField label={t('auth.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      {mode !== 'reset' && (
        <TextField label={t('auth.password')} type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required
          helperText={mode === 'signup' ? t('auth.passwordHint') : ' '} />
      )}
      <Button type="submit" variant="contained" size="large" disabled={busy}>{mode === 'reset' ? t('auth.sendReset') : t(`auth.${mode}`)}</Button>
      <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
        {mode === 'signin' ? (
          <>
            <Link component="button" type="button" variant="body2" onClick={() => setMode('signup')}>{t('auth.signup')}</Link>
            <Link component="button" type="button" variant="body2" onClick={() => setMode('reset')}>{t('auth.forgot')}</Link>
          </>
        ) : (
          <Link component="button" type="button" variant="body2" onClick={() => setMode('signin')}>{t('auth.back')}</Link>
        )}
      </Stack>
    </Stack>
  );
}
