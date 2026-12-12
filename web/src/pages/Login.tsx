import { useEffect, useRef, useState } from 'react';
import { Navigate, Link as RouterLink } from 'react-router-dom';
import { Box, Button, CircularProgress, Paper, Stack, TextField, Typography, Alert, Link, Divider, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import { useAuth, OtpError, AuthFailure, PHONE_SIGNIN, passkeys } from '../auth/AuthContext';
import { usePasskeyMessage } from '../components/Passkeys';
import { MODE } from '../data';
import { setLang } from '../i18n';
import { formatPhone } from '../domain/phone';
import { OtpInput } from '../components/OtpInput';
import { report } from '../domain/errorReport';
import { PasswordField, PhoneField } from '../components/fields';

/** A refused attempt gives the form a small shake (none under reduced motion: the CSS turns it off). */
function shake(el: HTMLElement | null) {
  if (!el) return;
  el.classList.remove('pledges-shake');
  void el.offsetWidth;
  el.classList.add('pledges-shake');
}

/** Submit button that turns into a spinner and can't be pressed twice. */
function Submit({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" variant="contained" size="large" disabled={busy || disabled} aria-busy={busy || undefined}
      startIcon={busy ? <CircularProgress size={18} color="inherit" /> : undefined}>{children}</Button>
  );
}

type Mode = 'signin' | 'signup' | 'reset';
type Step = 'number' | 'code' | 'name';
const PENDING = 'epp-otp-phone';
const RESEND_S = 60;

function emailError(e: unknown): string {
  const code = e instanceof AuthFailure ? e.code : '';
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
            {passkeys && !naming && <PasskeySignIn spaced={PHONE_SIGNIN} onHolding={setHolding} />}
          </>
        )}
      </Paper>
      <Link component={RouterLink} to="/home" variant="body2" color="text.secondary" sx={{ mt: 2 }}>← {t('auth.home')}</Link>
    </Box>
  );
}

/** "Sign in with a passkey": Face ID, fingerprint or screen lock, for people who added one from their profile. */
function PasskeySignIn({ spaced, onHolding }: { spaced: boolean; onHolding(v: boolean): void }) {
  const { t } = useTranslation();
  const message = usePasskeyMessage();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function go() {
    if (busy) return;
    setErr(''); setBusy(true); onHolding(true);
    try { await passkeys!.signIn(); } catch (x) { setErr(message(x)); } finally { setBusy(false); onHolding(false); }
  }
  return (
    <Stack spacing={1.5} sx={{ mt: spaced ? 1.5 : 3 }}>
      {!spaced && <Divider sx={{ color: 'text.secondary', typography: 'body2' }}>{t('auth.or')}</Divider>}
      {err && <Alert severity="error">{err}</Alert>}
      <Button fullWidth variant="outlined" onClick={go} disabled={busy} aria-busy={busy || undefined}
        startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <KeyOutlined />}>
        {busy ? t('passkeys.waiting') : t('passkeys.signIn')}
      </Button>
    </Stack>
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
  const formRef = useRef<HTMLFormElement>(null);
  // Going Back to this page clears a stuck spinner.
  useEffect(() => { const f = () => setBusy(false); window.addEventListener('pageshow', f); return () => window.removeEventListener('pageshow', f); }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const say = (x: unknown) => {
    // Failures that aren't the person's to fix go to Super admin → Errors (a wrong code or a wait don't).
    if (!(x instanceof OtpError) || x.code === 'send_failed' || x.code === 'server') {
      report({ kind: 'signin', message: x instanceof OtpError ? (x.code === 'send_failed' ? "The sign-in code text didn't go out" : 'Sign-in code: server error') : String((x as Error)?.message ?? x), action: step === 'number' ? 'Send sign-in code' : 'Check sign-in code' });
    }
    if (x instanceof OtpError) {
      if (x.code === 'wait' && x.wait) setWait(x.wait);
      setErr(t(`auth.otpErrors.${x.code}`, { s: x.wait ?? RESEND_S, defaultValue: t('auth.otpErrors.server') }));
    } else setErr(t('auth.otpErrors.server'));
    shake(formRef.current);
  };

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (step === 'number' && !typed.trim()) { setErr(t('auth.otpErrors.bad_phone')); shake(formRef.current); return; }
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
    <Stack spacing={2} component="form" noValidate onSubmit={saveName}>
      <Typography variant="h5">{t('auth.nameTitle')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('auth.nameNote')}</Typography>
      <TextField label={t('auth.name')} value={name} onChange={(e) => setNameValue(e.target.value)} autoComplete="name" required autoFocus />
      <Submit busy={busy} disabled={!name.trim()}>{t('auth.continue')}</Submit>
    </Stack>
  );

  if (step === 'code') return (
    <Stack spacing={2.5} component="form" noValidate ref={formRef} onSubmit={(e) => { e.preventDefault(); verify(); }}>
      <Box>
        <Typography variant="h5" sx={{ mb: 0.5 }}>{t('auth.codeTitle')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('auth.codeSent', { phone: formatPhone(phone) })}</Typography>
      </Box>
      {err && <Alert severity="error">{err}</Alert>}
      {/* The red clears as soon as the code is retyped. */}
      <OtpInput label={t('auth.codeLabel')} value={code} onChange={(v) => { setCode(v); if (err) setErr(''); }} onComplete={verify} disabled={busy} error={!!err} />
      <Submit busy={busy} disabled={code.length !== 6}>{t('auth.verify')}</Submit>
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
    <Stack spacing={2} component="form" noValidate ref={formRef} onSubmit={send}>
      <Box>
        <Typography variant="h5" sx={{ mb: 0.5 }}>{t('auth.phoneTitle')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('auth.phoneNote')}</Typography>
      </Box>
      {err && <Alert severity="error">{err}</Alert>}
      <PhoneField label={t('auth.phone')} value={typed} onChange={(v) => { setTyped(v); if (err) setErr(''); }} required autoFocus helperText={t('auth.phoneHint')} error={!!err} />
      <Submit busy={busy} disabled={!typed.trim()}>{t('auth.sendCode')}</Submit>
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
  const [wrong, setWrong] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { const f = () => setBusy(false); window.addEventListener('pageshow', f); return () => window.removeEventListener('pageshow', f); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setInfo(''); setBusy(true);
    try {
      if (mode === 'signin') await signInEmail(email, password);
      else if (mode === 'signup') {
        if (password.length < 8) throw new AuthFailure('auth/weak-password');
        await signUp(name, email, password);
      } else {
        await resetPassword(email);
        setInfo(t('auth.resetSent'));
      }
    } catch (x) {
      const k = emailError(x);
      if (k === 'invalid-credential') setWrong((n) => n + 1);
      if (k === 'other') report({ kind: 'signin', message: String((x as Error)?.message ?? x), action: `Email ${mode}` });
      setErr(t(`auth.errors.${k}`));
      shake(formRef.current);
    } finally { setBusy(false); }
  }

  return (
    <Stack spacing={2} component="form" noValidate ref={formRef} onSubmit={submit}>
      <Box>
        <Typography variant="h5" sx={{ mb: 0.5 }}>{t(`auth.${mode}`)}</Typography>
        <Typography variant="body2" color="text.secondary">{t('auth.tagline')}</Typography>
      </Box>
      {err && <Alert severity="error">{err}</Alert>}
      {/* After repeated wrong tries, help comes before any lock-out. */}
      {mode === 'signin' && wrong >= 3 && (
        <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => { setMode('reset'); setErr(''); }}>{t('auth.forgot')}</Button>}>{t('ui.manyTries')}</Alert>
      )}
      {info && <Alert severity="success">{info}</Alert>}
      {mode === 'signup' && <TextField label={t('auth.name')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />}
      <TextField label={t('auth.email')} type="email" value={email} onChange={(e) => { setEmail(e.target.value); if (err) setErr(''); }} autoComplete="email" required
        error={!!err && mode !== 'signup'} />
      {mode !== 'reset' && (
        <PasswordField label={t('auth.password')} value={password} onChange={(v) => { setPassword(v); if (err) setErr(''); }}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required error={!!err && mode === 'signin'}
          helperText={mode === 'signup' ? t('auth.passwordHint') : ' '} />
      )}
      <Submit busy={busy}>{mode === 'reset' ? t('auth.sendReset') : t(`auth.${mode}`)}</Submit>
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
