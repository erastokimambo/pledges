import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Box, Button, Paper, Stack, TextField, Typography, Alert, Divider } from '@mui/material';
import { useAuth } from '../auth/AuthContext';
import { MODE } from '../data';

export default function Login() {
  const { user, signInEmail, signInGoogle, signInDemo } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  if (user) return <Navigate to="/events" replace />;

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper sx={{ p: 4, width: '100%', maxWidth: 400 }}>
        <Typography variant="overline" color="secondary">Michango · Pledges</Typography>
        <Typography variant="h5" sx={{ mb: 0.5 }}>Sign in</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>Pledges, payments, cards and budgets for your event.</Typography>
        {MODE === 'demo' ? (
          <Stack spacing={2}>
            <Alert severity="info" variant="outlined">Firebase is not set up yet, so this runs on sample data kept in your browser.</Alert>
            <Button variant="contained" size="large" onClick={signInDemo}>Open the demo</Button>
          </Stack>
        ) : (
          <Stack spacing={2} component="form" onSubmit={async (e) => {
            e.preventDefault(); setErr('');
            try { await signInEmail(email, password); } catch { setErr('Email or password is not correct.'); }
          }}>
            {err && <Alert severity="error">{err}</Alert>}
            <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            <TextField label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            <Button type="submit" variant="contained" size="large">Sign in</Button>
            <Divider>or</Divider>
            <Button variant="outlined" onClick={() => signInGoogle().catch(() => setErr('Google sign-in was cancelled.'))}>Continue with Google</Button>
          </Stack>
        )}
      </Paper>
    </Box>
  );
}
