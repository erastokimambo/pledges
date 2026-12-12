// When a screen crashes, the person sees a plain page with a support reference and a way back, never a blank
// screen. The crash goes to Super admin → Errors under that reference (domain/errorReport.ts).
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { supportRef } from '../domain/errors';
import { report } from '../domain/errorReport';
import { CopyButton } from './actions';

interface State { error: Error | null; ref: string }

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, ref: '' };

  static getDerivedStateFromError(error: Error): State {
    return { error, ref: supportRef() };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[pledges] support ref ${this.state.ref}`, error, info.componentStack);
    // The first lines of the component stack say which screen it was.
    const where = (info.componentStack ?? '').split('\n').map((l) => l.trim().replace(/^at /, '')).filter(Boolean).slice(0, 3).join(' < ');
    report({ kind: 'crash', message: `The page broke: ${error?.message ?? error}`, action: where.slice(0, 160), ref: this.state.ref });
    (error as { reported?: boolean }).reported = true;
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <Crashed refCode={this.state.ref} onRetry={() => this.setState({ error: null, ref: '' })} />;
  }
}

function Crashed({ refCode, onRetry }: { refCode: string; onRetry(): void }) {
  const { t } = useTranslation();
  return (
    <Box role="alert" sx={{ minHeight: '60vh', display: 'grid', placeItems: 'center', p: 3 }}>
      <Stack spacing={2} sx={{ maxWidth: 440, textAlign: 'center', alignItems: 'center' }}>
        <Typography variant="h5" component="h1">{t('crash.title')}</Typography>
        <Typography color="text.secondary">{t('crash.body')}</Typography>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="body2">{t('crash.ref', { ref: refCode })}</Typography>
          <CopyButton value={refCode} label={t('crash.copyRef')} />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          <Button variant="contained" onClick={() => location.reload()} sx={{ minHeight: 44 }}>{t('crash.reload')}</Button>
          <Button onClick={onRetry} sx={{ minHeight: 44 }}>{t('crash.tryAgain')}</Button>
          <Button href="/events" sx={{ minHeight: 44 }}>{t('crash.home')}</Button>
        </Stack>
      </Stack>
    </Box>
  );
}
