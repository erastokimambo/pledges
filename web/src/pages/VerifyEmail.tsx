import { useState } from 'react';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { useAuth } from '../auth/AuthContext';

export default function VerifyEmail() {
  const { user, resendVerification, logout } = useAuth();
  const [sent, setSent] = useState(false);
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper sx={{ p: 4, width: '100%', maxWidth: 420 }}>
        <Typography variant="h5" sx={{ mb: 1 }}>Check your email</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          We sent a link to <b>{user?.email}</b>. Open it to confirm your email, then come back and reload this page.
        </Typography>
        {sent && <Alert severity="success" sx={{ mb: 2 }}>Sent again. Check spam too.</Alert>}
        <Stack direction="row" spacing={1}>
          <Button variant="contained" onClick={() => location.reload()}>I've confirmed it</Button>
          <Button onClick={async () => { await resendVerification(); setSent(true); }}>Send again</Button>
          <Button onClick={logout} sx={{ ml: 'auto' }}>Sign out</Button>
        </Stack>
      </Paper>
    </Box>
  );
}
