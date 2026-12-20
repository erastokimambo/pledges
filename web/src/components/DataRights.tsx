// Data rights (PDPA): download a full copy and delete, for an account (profile menu → Your data) and for an
// event (Settings → Data and deletion). Deleting asks for a fresh 6-digit code; the database checks it again.
// Behaviour rules: one confirm that names the thing, no browser dialogs, codes auto-submit at the 6th digit.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Link, Paper, Stack, TextField, Typography,
} from '@mui/material';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import DeleteForeverOutlined from '@mui/icons-material/DeleteForeverOutlined';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { store } from '../data';
import { useAuth, confirmCode } from '../auth/AuthContext';
import { OtpError } from '../auth/backends';
import { isSuperAdminEmail } from '../auth/admins';
import { accountSheets, loadEventSnapshot, myEvents } from '../data/exportData';
import { csvZip, eventSheets, fileSlug, printableHtml, today, type Labels, type PrintLabels } from '../domain/exportData';
import { XLSX_MIME, downloadBytes, writeXlsx, type Sheet } from '../domain/xlsx';
import { formatDate } from '../domain/dates';
import { formatPhone } from '../domain/phone';
import type { EventDoc } from '../domain/types';
import { useFeedback } from './feedback';
import { OtpInput } from './OtpInput';

// ---------------------------------------------------------------- downloads

function useLabels() {
  const { t } = useTranslation();
  const labels: Labels = { sheet: (k) => t(`rights.sheets.${k}`), field: t('rights.field'), value: t('rights.value'), event: t('rights.sheets.event') };
  return { t, labels };
}

type Format = 'xlsx' | 'zip' | 'pdf';

function saveSheets(format: Exclude<Format, 'pdf'>, base: string, sheets: Sheet[], readme: string) {
  const name = `${base}-${today()}`;
  if (format === 'xlsx') downloadBytes(`${name}.xlsx`, writeXlsx(sheets), XLSX_MIME);
  else downloadBytes(`${name}.zip`, csvZip(sheets, readme), 'application/zip');
}

/** Three buttons: Excel, CSV zip, and (events only) a printable summary to save as PDF. */
function DownloadButtons({ build, pdf }: { build(format: Format, win: Window | null): Promise<void>; pdf?: boolean }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [busy, setBusy] = useState<Format | null>(null);
  const go = async (f: Format) => {
    if (busy || !fb.online()) return;
    // The summary window opens in the click itself, so pop-up blockers allow it; the page is written once ready.
    const win = f === 'pdf' ? window.open('', '_blank') : null;
    if (f === 'pdf' && !win) { fb.toast({ kind: 'warning', text: t('rights.popupBlocked') }); return; }
    setBusy(f);
    try { await build(f, win); if (f !== 'pdf') fb.toast({ kind: 'success', text: t('rights.downloaded') }); }
    catch (e) { win?.close(); fb.fail(e, t('rights.download')); }
    finally { setBusy(null); }
  };
  const btn = (f: Format, label: string) => (
    <Button variant="outlined" onClick={() => go(f)} disabled={!!busy} aria-busy={busy === f || undefined}
      startIcon={busy === f ? <CircularProgress size={16} color="inherit" /> : <FileDownloadOutlined />}>
      {busy === f ? t('rights.preparing') : label}
    </Button>
  );
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 1, flexWrap: 'wrap' }}>
      {btn('xlsx', t('rights.excel'))}
      {btn('zip', t('rights.csvZip'))}
      {pdf && btn('pdf', t('rights.pdf'))}
    </Stack>
  );
}

// ---------------------------------------------------------------- "confirm it's you" + delete

/**
 * One dialog for a destructive step: says what goes, sends a 6-digit code, and runs `action` once the code checks out.
 * Without a code backend (demo) it asks once and runs.
 */
export function DeleteWithCode({ open, onClose, title, body, action }: {
  open: boolean; onClose(): void; title: string; body: ReactNode; action(): Promise<void>;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const fb = useFeedback();
  const [step, setStep] = useState<'ask' | 'code'>('ask');
  const [to, setTo] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setStep('ask'); setCode(''); setErr(''); setBusy(false); } }, [open]);
  const target = user?.phone ? formatPhone(user.phone) : user?.email ?? '';
  const otpText = (e: unknown) => {
    if (e instanceof OtpError) return t(`auth.otpErrors.${e.code}`, { s: e.wait ?? 60, defaultValue: t('auth.otpErrors.wrong_code') });
    const m = String((e as Error)?.message ?? '');
    return m.includes('code_required') ? t('rights.needCode') : '';
  };

  const send = async () => {
    if (busy || !fb.online()) return;
    setErr(''); setBusy(true);
    try {
      if (!confirmCode) { await action(); onClose(); return; }
      const r = await confirmCode.send();
      setTo(r.via === 'sms' ? formatPhone(r.to) : r.to);
      setStep('code');
    } catch (e) { const m = otpText(e); if (m) setErr(m); else fb.fail(e, title); } finally { setBusy(false); }
  };
  const verify = async (v = code) => {
    if (busy || v.length !== 6 || !confirmCode) return;
    setErr(''); setBusy(true);
    try {
      await confirmCode.verify(v);
      await action();
      onClose();
    } catch (e) {
      const m = otpText(e);
      if (m) { setErr(m); setCode(''); } else fb.fail(e, title);
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={() => !busy && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>{step === 'ask' ? title : t('rights.codeTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {step === 'ask' ? (
            <>
              {body}
              {confirmCode && target && <Typography variant="body2" color="text.secondary">{t('rights.codeIntro', { to: target })}</Typography>}
            </>
          ) : (
            <>
              <Typography variant="body2">{t('rights.codeSent', { to })}</Typography>
              <OtpInput label={t('rights.code')} value={code} onChange={(v) => { setCode(v); if (err) setErr(''); }} onComplete={verify} disabled={busy} error={!!err} />
              <Link component="button" type="button" variant="body2" sx={{ alignSelf: 'flex-start' }} disabled={busy} onClick={send}>{t('rights.resend')}</Link>
            </>
          )}
          {err && <Alert severity="error">{err}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        {step === 'ask' ? (
          <Button color="error" variant="contained" onClick={send} disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
            {confirmCode ? t('rights.sendCode') : t('rights.confirmDelete')}
          </Button>
        ) : (
          <Button color="error" variant="contained" onClick={() => verify()} disabled={busy || code.length !== 6}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <DeleteForeverOutlined />}>
            {t('rights.confirmDelete')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

// ---------------------------------------------------------------- account: Your data

function useAccountDownload() {
  const { t, labels } = useLabels();
  const { user } = useAuth();
  return useCallback(async (format: Format) => {
    if (!user || format === 'pdf') return;
    const sheets = await accountSheets(user, {
      ...labels, account: t('rights.account'), events: t('rights.events'), role: t('rights.role'), owner: t('rights.owner'), member: t('rights.member'),
      myCommittee: t('rights.myCommittee'), myActions: t('rights.myActions'),
    });
    saveSheets(format, `velaro-events-${fileSlug(user.name) || 'account'}`, sheets, t('rights.readme', { date: today() }));
  }, [user, labels, t]);
}

/** Profile menu → Your data: download everything, or delete the account (30-day grace). */
export function YourDataDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const fb = useFeedback();
  const download = useAccountDownload();
  const [owned, setOwned] = useState<EventDoc[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (!open || !user) return;
    setOwned(null); setReason('');
    myEvents(user).then((ev) => setOwned(ev.filter((e) => e.ownerId === user.uid))).catch(() => setOwned([]));
  }, [open, user]);
  if (!user) return null;
  const canDelete = !!store.requestAccountDeletion;
  const ownerAccount = user.emailVerified && isSuperAdminEmail(user.email);

  return (
    <>
      <Dialog open={open && !asking} onClose={onClose} fullWidth maxWidth="sm">
        <DialogTitle>{t('rights.accountTitle')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">{t('rights.accountIntro')}</Typography>
            <DownloadButtons build={(f) => download(f)} />
            <Divider />
            <Typography variant="subtitle2">{t('rights.deleteAccount')}</Typography>
            <Typography variant="body2" color="text.secondary">{t('rights.deleteAccountBody')}</Typography>
            {!canDelete ? <Alert severity="info">{t('rights.notHere')}</Alert>
              : ownerAccount ? <Alert severity="info">{t('rights.ownerAccount')}</Alert>
              : (
                <Box>
                  <Button color="error" variant="outlined" startIcon={<DeleteForeverOutlined />} disabled={owned === null} onClick={() => setAsking(true)}>
                    {t('rights.deleteAccount')}
                  </Button>
                </Box>
              )}
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={onClose}>{t('common.close')}</Button></DialogActions>
      </Dialog>
      <DeleteWithCode
        open={asking}
        onClose={() => setAsking(false)}
        title={t('rights.deleteAccountTitle')}
        body={(
          <>
            <Typography variant="body2">{t('rights.deleteAccountBody')}</Typography>
            {owned && owned.length > 0 ? (
              <Alert severity="warning">
                {t('rights.ownedWarning', { count: owned.length })}
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>{owned.map((e) => <li key={e.id}>{e.name}</li>)}</Box>
              </Alert>
            ) : <Typography variant="body2" color="text.secondary">{t('rights.noOwned')}</Typography>}
            <Typography variant="body2" color="text.secondary">{t('rights.downloadFirst')}</Typography>
            <TextField label={t('rights.reason')} value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
          </>
        )}
        action={async () => {
          const due = await store.requestAccountDeletion!(reason.trim());
          onClose();
          fb.toast({ kind: 'info', text: t('rights.closed', { date: formatDate(due.slice(0, 10)) }) });
          notifyDeletion();
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------- the account-closing screen

const listeners = new Set<() => void>();
const notifyDeletion = () => listeners.forEach((l) => l());

/**
 * Wraps the signed-in app. While a deletion is pending the account is closed: only this screen shows,
 * with "Keep my account", a download and sign out.
 */
export function AccountClosingGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const fb = useFeedback();
  const nav = useNavigate();
  const download = useAccountDownload();
  const [pending, setPending] = useState<{ purgeAfter: string; requestedAt: string } | null | undefined>(store.accountDeletion ? undefined : null);
  const uid = user?.uid;
  useEffect(() => {
    if (!store.accountDeletion || !uid) { setPending(null); return; }
    const load = () => { store.accountDeletion!().then(setPending).catch(() => setPending(null)); };
    load();
    listeners.add(load);
    return () => { listeners.delete(load); };
  }, [uid]);

  if (pending === undefined) return null;
  if (!pending) return children;
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper sx={{ p: 4, maxWidth: 480, width: '100%' }}>
        <Stack spacing={2}>
          <Typography variant="h5" component="h1">{t('rights.closingTitle')}</Typography>
          <Typography>{t('rights.closingBody', { asked: formatDate(pending.requestedAt.slice(0, 10)), date: formatDate(pending.purgeAfter.slice(0, 10)) })}</Typography>
          <Typography variant="body2" color="text.secondary">{t('rights.closingHelp')}</Typography>
          <Button variant="contained" size="large" onClick={async () => {
            try { await store.cancelAccountDeletion!(); fb.toast({ kind: 'success', text: t('rights.kept') }); setPending(null); }
            catch (e) { fb.fail(e, t('rights.keep')); }
          }}>{t('rights.keep')}</Button>
          <Divider />
          <Typography variant="subtitle2">{t('rights.download')}</Typography>
          <DownloadButtons build={(f) => download(f)} />
          <Divider />
          <Button onClick={async () => { await logout(); nav('/login'); }}>{t('common.signOut')}</Button>
        </Stack>
      </Paper>
    </Box>
  );
}

// ---------------------------------------------------------------- event: Settings → Data and deletion

export function EventDataPanel({ event }: { event: EventDoc }) {
  const { t, labels } = useLabels();
  const { user } = useAuth();
  const fb = useFeedback();
  const nav = useNavigate();
  const { i18n } = useTranslation();
  const [asking, setAsking] = useState(false);
  const owner = !!user && (event.ownerId === user.uid || user.superAdmin);

  const build = async (format: Format, win: Window | null) => {
    const snap = await loadEventSnapshot(event.id);
    if (format !== 'pdf') { saveSheets(format, `velaro-events-${fileSlug(event.name) || event.id}`, eventSheets(snap, labels), t('rights.readme', { date: today() })); return; }
    const p = (k: string) => t(`rights.print.${k}`);
    const l = Object.fromEntries(PRINT_KEYS.map((k) => [k, p(k)])) as unknown as PrintLabels;
    win!.document.open();
    win!.document.write(printableHtml(snap, l, i18n.language));
    win!.document.close();
  };

  if (!owner) return <Alert severity="info">{t('rights.ownerOnly')}</Alert>;
  return (
    <Stack spacing={2.5} sx={{ maxWidth: 640 }}>
      <Paper sx={{ p: 2.5 }}>
        <Stack spacing={1.5}>
          <Typography variant="subtitle1" component="h2">{t('rights.download')}</Typography>
          <Typography variant="body2" color="text.secondary">{t('rights.eventIntro')}</Typography>
          <DownloadButtons build={build} pdf />
        </Stack>
      </Paper>
      {store.deleteEvent && (
        <Paper sx={{ p: 2.5, borderColor: 'error.main' }}>
          <Stack spacing={1.5}>
            <Typography variant="subtitle1" component="h2" color="error">{t('rights.deleteEvent')}</Typography>
            <Typography variant="body2" color="text.secondary">{t('rights.deleteEventBody')}</Typography>
            <Box><Button color="error" variant="outlined" startIcon={<DeleteForeverOutlined />} onClick={() => setAsking(true)}>{t('rights.deleteEvent')}</Button></Box>
          </Stack>
        </Paper>
      )}
      <DeleteWithCode
        open={asking}
        onClose={() => setAsking(false)}
        title={t('rights.deleteEventTitle', { name: event.name })}
        body={<><Typography variant="body2">{t('rights.deleteEventBody')}</Typography><Typography variant="body2" color="text.secondary">{t('rights.downloadFirst')}</Typography></>}
        action={async () => {
          await store.deleteEvent!(event.id);
          fb.toast({ kind: 'success', text: t('rights.eventDeleted', { name: event.name }) });
          nav('/events', { replace: true });
        }}
      />
    </Stack>
  );
}

const PRINT_KEYS = [
  'title', 'generated', 'date', 'venue', 'pledged', 'collected', 'outstanding', 'budget', 'spent', 'contributors', 'name', 'phone',
  'pledge', 'paid', 'balance', 'payments', 'when', 'amount', 'method', 'reference', 'payer', 'budgetItems', 'item', 'vendor', 'agreed', 'total', 'none',
] as const satisfies readonly (keyof PrintLabels)[];
