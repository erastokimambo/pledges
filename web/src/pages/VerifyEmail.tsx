import { useState } from 'react';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { Trans, useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';

export default function VerifyEmail() {
  const { t } = useTranslation();
  const { user, resendVerification, logout } = useAuth();
  const [sent, setSent] = useState(false);
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper sx={{ p: 4, width: '100%', maxWidth: 420 }}>
        <Typography variant="h5" sx={{ mb: 1 }}>{t('auth.verifyTitle')}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          <Trans i18nKey="auth.verifyBody" values={{ email: user?.email }} components={{ b: <b /> }} />
        </Typography>
        {sent && <Alert severity="success" sx={{ mb: 2 }}>{t('auth.verifySentAgain')}</Alert>}
        <Stack direction="row" spacing={1}>
          <Button variant="contained" onClick={() => location.reload()}>{t('auth.verifyDone')}</Button>
          <Button onClick={async () => { await resendVerification(); setSent(true); }}>{t('auth.verifyResend')}</Button>
          <Button onClick={logout} sx={{ ml: 'auto' }}>{t('common.signOut')}</Button>
        </Stack>
      </Paper>
    </Box>
  );
}
