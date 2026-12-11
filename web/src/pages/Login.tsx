import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Box, Button, Paper, Stack, TextField, Typography, Alert, Link } from '@mui/material';
import { FirebaseError } from 'firebase/app';
import { useAuth } from '../auth/AuthContext';
import { MODE } from '../data';

type Mode = 'signin' | 'signup' | 'reset';

function message(e: unknown): string {
  const code = e instanceof FirebaseError ? e.code : '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Email or password is not correct.';
  if (code.includes('email-already-in-use')) return 'An account with this email already exists. Sign in instead.';
  if (code.includes('weak-password')) return 'Use a password of at least 8 characters.';
  if (code.includes('invalid-email')) return 'That email address does not look right.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a few minutes and try again.';
  return 'Something went wrong. Please try again.';
}

export default function Login() {
  const { user, signInEmail, signUp, resetPassword, signInDemo } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/events" replace />;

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
        setInfo('If that email has an account, a reset link is on its way.');
      }
    } catch (x) { setErr(message(x)); } finally { setBusy(false); }
  }

  const titles: Record<Mode, string> = { signin: 'Sign in', signup: 'Create an account', reset: 'Reset your password' };

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper sx={{ p: 4, width: '100%', maxWidth: 400 }}>
        <Typography variant="overline" color="secondary">Michango · Pledges</Typography>
        <Typography variant="h5" sx={{ mb: 0.5 }}>{titles[mode]}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>Pledges, payments, cards and budgets for your event.</Typography>
        {MODE === 'demo' ? (
          <Stack spacing={2}>
            <Alert severity="info" variant="outlined">Firebase is not set up here, so this runs on sample data kept in your browser.</Alert>
            <Button variant="contained" size="large" onClick={signInDemo}>Open the demo</Button>
          </Stack>
        ) : (
          <Stack spacing={2} component="form" onSubmit={submit}>
            {err && <Alert severity="error">{err}</Alert>}
            {info && <Alert severity="success">{info}</Alert>}
            {mode === 'signup' && <TextField label="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />}
            <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            {mode !== 'reset' && (
              <TextField label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required
                helperText={mode === 'signup' ? 'At least 8 characters' : ' '} />
            )}
            <Button type="submit" variant="contained" size="large" disabled={busy}>{mode === 'reset' ? 'Send reset link' : titles[mode]}</Button>
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              {mode === 'signin' ? (
                <>
                  <Link component="button" type="button" variant="body2" onClick={() => setMode('signup')}>Create an account</Link>
                  <Link component="button" type="button" variant="body2" onClick={() => setMode('reset')}>Forgot password?</Link>
                </>
              ) : (
                <Link component="button" type="button" variant="body2" onClick={() => setMode('signin')}>Back to sign in</Link>
              )}
            </Stack>
          </Stack>
        )}
      </Paper>
    </Box>
  );
}
