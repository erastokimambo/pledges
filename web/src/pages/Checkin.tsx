import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, List, ListItem, ListItemButton, ListItemText,
  Paper, Stack, TextField, Typography,
} from '@mui/material';
import QrCodeScanner from '@mui/icons-material/QrCodeScanner';
import CloudDoneOutlined from '@mui/icons-material/CloudDoneOutlined';
import CloudQueueOutlined from '@mui/icons-material/CloudQueueOutlined';
import Remove from '@mui/icons-material/Remove';
import Add from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { CardCodeInput } from '../components/CardCodeInput';
import { cardCodeOk, formatCardCode } from '../domain/cardCode';
import { useFeedback } from '../components/feedback';
import { useEventData } from '../data/event';
import { store } from '../data';
import { PageHeader } from '../components/ui';
import PersonSearchOutlined from '@mui/icons-material/PersonSearchOutlined';
import { bySize, findGuests } from '../domain/guests';
import { formatPhone } from '../domain/phone';
import { arrivals, insideCount, newOpId, parseCardCode, verdict, type DoneScan, type GuestEntry, type PendingScan, type ScanVerdict } from '../domain/checkin';
import { cameraSupported, nativeScanQr, startCameraScanner } from '../checkin/scanner';
import { flushQueue, loadGuests, loadPending, loadRecent, saveGuests, savePending, saveRecent, toGuest } from '../checkin/offline';

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Venue check-in: scan a guest card, admit the people on it, keep a live headcount. Works offline. */
export default function Checkin() {
  const { t } = useTranslation();
  const { eventId, cards, contactById } = useEventData();

  // Guest list: live from the backend when there is signal, else the copy saved on this phone.
  const [cached] = useState(() => loadGuests(eventId));
  // Counts the backend just returned, kept only until the next live list arrives (which already has them).
  const [fresh, setFresh] = useState<{ cards: unknown; counts: Record<string, number> }>({ cards: null, counts: {} });
  const serverCounts = useMemo(() => (fresh.cards === cards ? fresh.counts : {}), [fresh, cards]);
  const cardsRef = useRef(cards);
  useEffect(() => { cardsRef.current = cards; }, [cards]);
  const setServerCounts = useCallback((fn: (c: Record<string, number>) => Record<string, number>) =>
    setFresh((f) => ({ cards: cardsRef.current, counts: fn(f.cards === cardsRef.current ? f.counts : {}) })), []);
  const live = useMemo(() => cards.map((c) => toGuest(c, contactById.get(c.contactId)?.phone)), [cards, contactById]);
  useEffect(() => { if (live.length) saveGuests(eventId, live); }, [eventId, live]);
  const usingCache = !live.length && cached.length > 0;
  const guestList: GuestEntry[] = useMemo(() => {
    const base = live.length ? live : cached;
    // A count the backend just told us about can be newer than the list (realtime catches up a moment later).
    return base.map((g) => (serverCounts[g.code] !== undefined ? { ...g, checkedIn: serverCounts[g.code] } : g));
  }, [live, cached, serverCounts]);
  const guests = useMemo(() => new Map(guestList.map((g) => [g.code, g])), [guestList]);

  const [pending, setPending] = useState<PendingScan[]>(() => loadPending(eventId));
  const [recent, setRecent] = useState<DoneScan[]>(() => loadRecent(eventId));
  const [online, setOnline] = useState(() => navigator.onLine);
  const fb = useFeedback();
  const toastRef = useRef(fb.toast);
  toastRef.current = fb.toast;
  const setNote = useCallback((n: { severity: 'info' | 'warning' | 'error'; text: string }) => toastRef.current({ kind: n.severity, text: n.text }), []);
  const [current, setCurrent] = useState<ScanVerdict | null>(null);
  const [people, setPeople] = useState(1);
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState('');
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const stopCamera = useRef<(() => void) | null>(null);
  const flushing = useRef(false);

  const stats = arrivals(guestList, pending);
  // Guests who forgot their card: find them by name or phone (works offline, from the list on this phone).
  const [find, setFind] = useState('');
  const found = useMemo(() => findGuests(guestList, find), [guestList, find]);
  const sizes = useMemo(() => bySize(guestList.map((g) => ({ ...g, checkedIn: insideCount(g, pending) }))), [guestList, pending]);

  const updateRecent = useCallback((fn: (r: DoneScan[]) => DoneScan[]) => {
    setRecent((prev) => { const next = fn(prev); saveRecent(eventId, next); return next; });
  }, [eventId]);

  const sync = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      const r = await flushQueue(store, eventId, (scan, checkedIn) => {
        if (checkedIn !== undefined) setServerCounts((s) => ({ ...s, [scan.code]: checkedIn }));
        updateRecent((rs) => rs.map((x) => (x.id === scan.id ? { ...x, synced: true } : x)));
      });
      setOnline(!r.offline && navigator.onLine);
      if (r.refused.length) setNote({ severity: 'error', text: t('checkin.refused', { reason: r.refused[0] }) });
    } finally {
      flushing.current = false;
      setPending(loadPending(eventId));
    }
  }, [eventId, t, updateRecent, setServerCounts, setNote]);

  // Send queued scans now, whenever the signal comes back, and every 20 s just in case.
  useEffect(() => {
    void sync();
    const on = () => { setOnline(true); void sync(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const timer = setInterval(() => void sync(), 20000);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(timer); };
  }, [sync]);

  useEffect(() => () => stopCamera.current?.(), []);

  const look = useCallback((text: string) => {
    const c = parseCardCode(text);
    const v: ScanVerdict = c ? verdict(c, guests, loadPending(eventId)) : { kind: 'unknown', code: text.slice(0, 40) };
    setPeople(v.kind === 'ok' ? v.left : 1);
    setCurrent(v);
    if (navigator.vibrate) navigator.vibrate(v.kind === 'ok' ? 60 : [60, 80, 60]);
  }, [guests, eventId]);

  // While a result is open, ignore the camera so one card is not read again behind the dialog.
  const lookRef = useRef(look);
  const openRef = useRef(false);
  useEffect(() => { lookRef.current = look; openRef.current = !!current; }, [look, current]);

  async function startScan() {
    setCameraError('');
    const native = nativeScanQr();
    if (native) {
      const text = await native().catch(() => null);
      if (text) look(text);
      return;
    }
    if (!cameraSupported()) { setCameraError(t('checkin.noCamera')); return; }
    setScanning(true);
    // Wait a tick for the <video> to mount.
    await new Promise((r) => setTimeout(r, 0));
    try {
      stopCamera.current = await startCameraScanner(video.current!, (text) => { if (!openRef.current) lookRef.current(text); });
    } catch {
      setScanning(false);
      setCameraError(t('checkin.cameraError'));
    }
  }

  function stopScan() {
    stopCamera.current?.();
    stopCamera.current = null;
    setScanning(false);
  }

  function admit() {
    if (!current || current.kind === 'unknown') return;
    const scan: PendingScan = { id: newOpId(), code: current.guest.code, people, at: new Date().toISOString() };
    const queue = [...loadPending(eventId), scan];
    savePending(eventId, queue);
    setPending(queue);
    updateRecent((rs) => [{ ...scan, guestName: current.guest.guestName, synced: false }, ...rs]);
    setCurrent(null);
    void sync();
  }

  async function undo(scan: DoneScan) {
    const queued = loadPending(eventId);
    if (queued.some((p) => p.id === scan.id)) {
      savePending(eventId, queued.filter((p) => p.id !== scan.id));
      setPending(loadPending(eventId));
    } else {
      try {
        const total = await store.undoCheckIn!(scan.id);
        if (total !== null) setServerCounts((s) => ({ ...s, [scan.code]: total }));
      } catch {
        setNote({ severity: 'warning', text: t('checkin.undoOffline') });
        return;
      }
    }
    updateRecent((rs) => rs.filter((x) => x.id !== scan.id));
    setNote({ severity: 'info', text: t('checkin.undone') });
  }

  const typeLabel = (g: GuestEntry) => (g.headcount === 1 ? t('checkin.single') : t('checkin.many', { n: g.headcount }));

  return (
    <>
      <PageHeader title={t('checkin.title')} subtitle={t('checkin.subtitle')} />

      <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap', rowGap: 1.5 }}>
        <Paper sx={{ p: 2, flex: '1 1 140px' }}>
          <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10 }}>{t('checkin.inside')}</Typography>
          <Typography variant="h4" sx={{ fontVariantNumeric: 'tabular-nums' }}>{stats.inside}</Typography>
        </Paper>
        <Paper sx={{ p: 2, flex: '1 1 140px' }}>
          <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10 }}>{t('checkin.expected')}</Typography>
          <Typography variant="h4" sx={{ fontVariantNumeric: 'tabular-nums' }}>{stats.expected}</Typography>
          <Typography variant="caption" color="text.secondary">{t('checkin.cardsUsed', { used: stats.cardsUsed, cards: stats.cards })}</Typography>
        </Paper>
        {sizes.length > 0 && (
          <Paper sx={{ p: 2, flex: '1 1 200px' }}>
            <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10 }}>{t('checkin.bySize')}</Typography>
            {sizes.map((z) => (
              <Stack key={z.size} direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2">{z.size === 1 ? t('checkin.single') : t('checkin.many', { n: z.size })}</Typography>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{t('checkin.sizeIn', { inside: z.inside, seats: z.seats, cards: z.cards })}</Typography>
              </Stack>
            ))}
          </Paper>
        )}
      </Stack>

      <Stack direction="row" spacing={1} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        {online && !pending.length && <Chip size="small" icon={<CloudDoneOutlined />} label={t('checkin.online')} color="success" variant="outlined" />}
        {online && pending.length > 0 && <Chip size="small" icon={<CloudQueueOutlined />} label={t('checkin.waiting', { n: pending.length })} color="warning" variant="outlined" />}
        {!online && <Chip size="small" icon={<CloudQueueOutlined />} label={t('checkin.offline', { n: pending.length })} color="warning" />}
        {usingCache && <Typography variant="caption" color="text.secondary">{t('checkin.cachedNote')}</Typography>}
      </Stack>

      {!guestList.length && (
        <Alert severity="info" sx={{ mb: 2 }}
          action={<Button color="inherit" size="small" component={RouterLink} to={`/e/${eventId}/cards`}>{t('checkin.openCards')}</Button>}>
          {t('checkin.noGuests')}
        </Alert>
      )}

      <Paper sx={{ p: 2, mb: 3 }}>
        <Stack spacing={2}>
          {scanning ? (
            <>
              <Box sx={{ position: 'relative', width: '100%', maxWidth: 420, mx: 'auto', aspectRatio: '1 / 1', bgcolor: '#000', borderRadius: 1, overflow: 'hidden' }}>
                <Box component="video" ref={video} muted playsInline sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <Box sx={{ position: 'absolute', inset: '15%', border: '3px solid rgba(255,255,255,0.85)', borderRadius: 2, pointerEvents: 'none' }} />
              </Box>
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>{t('checkin.cameraHint')}</Typography>
              <Button variant="outlined" onClick={stopScan}>{t('checkin.stopCamera')}</Button>
            </>
          ) : (
            <Button variant="contained" size="large" startIcon={<QrCodeScanner />} onClick={startScan} disabled={!guestList.length} sx={{ py: 1.5 }}>
              {t('checkin.startCamera')}
            </Button>
          )}
          {cameraError && <Alert severity="warning">{cameraError}</Alert>}
          {/* Typed codes: 8 boxes like the sign-in code. The last character is a check character (like a bank card number),
              so a typo turns the boxes red at once, before any lookup. */}
          <CardCodeInput label={t('checkin.codeLabel')} value={code} error={codeErr}
            onChange={(v) => { setCode(v); if (codeErr) setCodeErr(''); }}
            onComplete={(c) => {
              // Older codes made before the check character still work if they are on the guest list.
              if (!guests.has(c) && !cardCodeOk(c)) { setCodeErr(t('checkin.typo')); return; }
              look(c); setCode('');
            }} />
          <TextField label={t('checkin.findLabel')} placeholder={t('checkin.findHint')} value={find} onChange={(e) => setFind(e.target.value)}
            disabled={!guestList.length} autoComplete="off"
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><PersonSearchOutlined /></InputAdornment> }, htmlInput: { enterKeyHint: 'search' } }} />
          {find.trim().length >= 2 && (found.length ? (
            <List dense disablePadding sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
              {found.map((g) => {
                const inside = insideCount(g, pending);
                return (
                  <ListItemButton key={g.code} onClick={() => { look(g.code); setFind(''); }} sx={{ minHeight: 48 }}>
                    <ListItemText primary={g.guestName || g.code} secondary={`${formatCardCode(g.code)} · ${typeLabel(g)}${g.phone ? ` · ${formatPhone(g.phone)}` : ''}`} />
                    <Chip size="small" label={t('checkin.inOf', { inside, headcount: g.headcount })} color={inside >= g.headcount ? 'warning' : inside > 0 ? 'success' : 'default'} variant="outlined" />
                  </ListItemButton>
                );
              })}
            </List>
          ) : <Typography variant="body2" color="text.secondary">{t('checkin.findNone')}</Typography>)}
        </Stack>
      </Paper>

      <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('checkin.recent')}</Typography>
      <Paper>
        {recent.length ? (
          <List dense>
            {recent.slice(0, 20).map((r) => (
              <ListItem key={r.id} secondaryAction={<Button size="small" onClick={() => undo(r)}>{t('checkin.undo')}</Button>}>
                <Box sx={{ mr: 1.5, display: 'flex' }} title={r.synced ? t('checkin.synced') : t('checkin.notSynced')}>
                  {r.synced ? <CloudDoneOutlined fontSize="small" color="success" /> : <CloudQueueOutlined fontSize="small" color="warning" />}
                </Box>
                <ListItemText primary={`${r.guestName || r.code} · ${r.people}`} secondary={time(r.at)} />
              </ListItem>
            ))}
          </List>
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>{t('checkin.recentEmpty')}</Typography>
        )}
      </Paper>

      <Dialog open={!!current} onClose={() => setCurrent(null)} fullWidth maxWidth="xs">
        {current?.kind === 'unknown' && (
          <>
            <DialogTitle sx={{ bgcolor: 'var(--pl-bad-bg)', color: 'var(--pl-bad)' }}>{t('checkin.unknown')}</DialogTitle>
            <DialogContent sx={{ pt: '16px !important' }}><Typography>{t('checkin.unknownBody', { code: formatCardCode(current.code) })}</Typography></DialogContent>
            <DialogActions><Button variant="contained" onClick={() => setCurrent(null)}>{t('common.close')}</Button></DialogActions>
          </>
        )}
        {current && current.kind !== 'unknown' && (
          <>
            <DialogTitle sx={current.kind === 'ok' ? { bgcolor: 'var(--pl-good-bg)', color: 'var(--pl-good)' } : { bgcolor: 'var(--pl-warn-bg)', color: 'var(--pl-warn)' }}>
              {current.kind === 'ok' ? t('checkin.ok') : t('checkin.full')}
            </DialogTitle>
            <DialogContent sx={{ pt: '16px !important' }}>
              <Typography variant="h5">{current.guest.guestName || current.guest.code}</Typography>
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                {current.kind === 'ok'
                  ? t('checkin.okBody', { type: typeLabel(current.guest), inside: current.inside, headcount: current.guest.headcount })
                  : t('checkin.fullBody', { inside: current.inside, headcount: current.guest.headcount })}
              </Typography>
              <Typography variant="overline" color="text.secondary">{t('checkin.people')}</Typography>
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <IconButton aria-label="-" onClick={() => setPeople((p) => Math.max(1, p - 1))} disabled={people <= 1}><Remove /></IconButton>
                <Typography variant="h4" sx={{ minWidth: 40, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{people}</Typography>
                <IconButton aria-label="+" onClick={() => setPeople((p) => Math.min(50, p + 1))}><Add /></IconButton>
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setCurrent(null)}>{t('common.cancel')}</Button>
              <Button variant="contained" color={current.kind === 'ok' ? 'primary' : 'warning'} onClick={admit}>
                {current.kind === 'ok' ? t('checkin.admit', { n: people }) : t('checkin.admitAnyway')}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </>
  );
}
