// Toasts, in-page confirm and reason dialogs, and the online/offline state: one place for every outcome message.
//
// Toasts: one region (bottom right on laptops, full width at the bottom on phones). "Saved" closes after 5 s,
// information after 8 s plus 1 s per 15 extra words; warnings, errors and toasts with a button stay until closed.
// Timers pause on hover, focus and while the tab is hidden. At most 3 show (1 on a phone), older ones fold into
// "N more"; errors always show. A repeat shows ×2 instead of a new toast. F6 moves into the toasts, Esc closes one,
// a sideways swipe closes one on a phone. Field mistakes never come here: they stay under the field.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography, useMediaQuery } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import CloudOffOutlined from '@mui/icons-material/CloudOffOutlined';
import CloudDoneOutlined from '@mui/icons-material/CloudDoneOutlined';
import { useTranslation } from 'react-i18next';
import { classifyError, refOf, supportRef } from '../domain/errors';
import { report } from '../domain/errorReport';
import { PHONE_QUERY } from '../theme';

export type ToastKind = 'success' | 'info' | 'warning' | 'error';
export interface ToastInput { kind?: ToastKind; text: string; action?: { label: string; onClick(): void } }
interface Toast extends Required<Pick<ToastInput, 'kind' | 'text'>> { id: number; count: number; action?: ToastInput['action']; at: number }

interface FeedbackApi {
  toast(t: ToastInput | string): void;
  /**
   * Shows a failure as a plain answer with a support reference; the full error goes to the console and to
   * Super admin → Errors under that reference. `action`: what the person was doing ("Save pledge").
   */
  fail(e: unknown, action?: string): void;
  confirm(o: ConfirmOptions): Promise<boolean>;
  askReason(o: ReasonOptions): Promise<string | null>;
  /** False (and a nudge) when offline: call before any post. */
  online(): boolean;
}

export interface ConfirmOptions { title: string; body?: ReactNode; confirmLabel: string; destructive?: boolean }
export interface ReasonOptions { title: string; label?: string; confirmLabel: string; defaultValue?: string; destructive?: boolean }

const Ctx = createContext<FeedbackApi | null>(null);

export function useFeedback(): FeedbackApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useFeedback outside FeedbackProvider');
  return c;
}

export const timeoutFor = (t: Pick<Toast, 'kind' | 'text' | 'action'>): number | null => {
  if (t.kind === 'warning' || t.kind === 'error' || t.action) return null;
  const words = t.text.trim().split(/\s+/).length;
  const extra = Math.floor(Math.max(0, words - 15) / 15) * 1000;
  return (t.kind === 'success' ? 5000 : 8000) + extra;
};

let nextId = 1;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirm] = useState<(ConfirmOptions & { resolve(v: boolean): void }) | null>(null);
  const [reasonState, setReason] = useState<(ReasonOptions & { resolve(v: string | null): void }) | null>(null);

  const toast = useCallback((input: ToastInput | string) => {
    const x = typeof input === 'string' ? { text: input } : input;
    const kind = x.kind ?? 'info';
    setToasts((list) => {
      const same = list.find((o) => o.kind === kind && o.text === x.text);
      if (same) return list.map((o) => (o === same ? { ...o, count: o.count + 1, at: Date.now() } : o));
      return [...list, { id: nextId++, kind, text: x.text, action: x.action, count: 1, at: Date.now() }];
    });
  }, []);

  const fail = useCallback((e: unknown, action?: string) => {
    const { kind, text } = classifyError(e);
    const status = (e as { status?: number } | null)?.status ?? null;
    // The person's own connection and duplicates are not problems to chase. A plain answer from the server, or a
    // refusal, is listed (not texted): a button shown to a role that can't use it is still worth fixing.
    if (kind === 'message' || kind === 'denied') report({ kind: 'answer', message: text, action, status, ref: refOf(e) });
    if (kind === 'message') { toast({ kind: 'error', text }); return; }
    const ref = refOf(e) ?? supportRef();
    console.error(`[pledges] support ref ${ref}`, e);
    if (kind === 'generic') report({ kind: 'failed', message: text || 'Unknown error', action, status, ref });
    toast({ kind: 'error', text: `${t(`ui.errors.${kind === 'generic' ? 'generic' : kind}`)} ${kind === 'generic' ? t('ui.errorRef', { ref }) : ''}`.trim() });
  }, [t, toast]);

  const online = useCallback(() => {
    if (typeof navigator === 'undefined' || navigator.onLine !== false) return true;
    toast({ kind: 'warning', text: t('ui.offline') });
    return false;
  }, [t, toast]);

  const api = useMemo<FeedbackApi>(() => ({
    toast, fail, online,
    confirm: (o) => new Promise((resolve) => setConfirm({ ...o, resolve })),
    askReason: (o) => new Promise((resolve) => setReason({ ...o, resolve })),
  }), [toast, fail, online]);

  const close = useCallback((id: number) => setToasts((l) => l.filter((x) => x.id !== id)), []);

  return (
    <Ctx.Provider value={api}>
      {children}
      <ToastRegion toasts={toasts} onClose={close} />
      <ConfirmDialog state={confirmState} onDone={(v) => { confirmState?.resolve(v); setConfirm(null); }} />
      <ReasonDialog state={reasonState} onDone={(v) => { reasonState?.resolve(v); setReason(null); }} />
    </Ctx.Provider>
  );
}

function ToastRegion({ toasts, onClose }: { toasts: Toast[]; onClose(id: number): void }) {
  const { t } = useTranslation();
  const phone = useMediaQuery(PHONE_QUERY);
  const [expanded, setExpanded] = useState(false);
  const regionRef = useRef<HTMLDivElement>(null);
  const max = phone ? 1 : 3;
  // Newest last. Errors always show; the rest fill up to `max`.
  const errors = toasts.filter((x) => x.kind === 'error');
  const others = toasts.filter((x) => x.kind !== 'error');
  const room = Math.max(0, max - errors.length);
  const shownOthers = expanded ? others : others.slice(Math.max(0, others.length - room));
  const hidden = others.length - shownOthers.length;
  const shown = [...shownOthers, ...errors].sort((a, b) => a.id - b.id);

  useEffect(() => { if (!toasts.length) setExpanded(false); }, [toasts.length]);

  // F6 moves focus into the toasts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F6' || !toasts.length) return;
      const first = regionRef.current?.querySelector<HTMLElement>('[data-toast]');
      if (first && !regionRef.current?.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toasts.length]);

  return (
    <Box ref={regionRef} aria-live="polite" aria-relevant="additions" sx={{
      position: 'fixed', zIndex: (th) => th.zIndex.snackbar, display: 'flex', flexDirection: 'column', gap: 1, pointerEvents: 'none',
      right: { xs: 0, sm: 24 }, left: { xs: 0, sm: 'auto' }, bottom: { xs: 0, sm: 24 }, p: { xs: 1, sm: 0 }, width: { sm: 380 },
      pb: { xs: 'calc(8px + env(safe-area-inset-bottom))', sm: 0 },
    }}>
      {hidden > 0 && (
        <Chip label={t('ui.more', { count: hidden })} onClick={() => setExpanded(true)} sx={{ alignSelf: 'flex-end', pointerEvents: 'auto', bgcolor: 'background.paper', border: 1, borderColor: 'divider' }} />
      )}
      {shown.map((x) => <ToastItem key={x.id} toast={x} onClose={() => onClose(x.id)} />)}
    </Box>
  );
}

function ToastItem({ toast, onClose }: { toast: Toast; onClose(): void }) {
  const { t } = useTranslation();
  const ms = timeoutFor(toast);
  const [paused, setPaused] = useState(false);
  const [hiddenTab, setHiddenTab] = useState(typeof document !== 'undefined' && document.hidden);
  const left = useRef(ms ?? 0);
  const startX = useRef<number | null>(null);
  const [dx, setDx] = useState(0);

  useEffect(() => { left.current = ms ?? 0; }, [ms, toast.at]); // a repeat restarts the timer
  useEffect(() => {
    const onVis = () => setHiddenTab(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => {
    if (ms == null || paused || hiddenTab) return;
    const started = Date.now();
    const id = setTimeout(onClose, left.current);
    return () => { clearTimeout(id); left.current -= Date.now() - started; };
  }, [ms, paused, hiddenTab, onClose, toast.at]);

  return (
    <Box
      data-toast tabIndex={-1}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      onPointerDown={(e) => { if (e.pointerType === 'touch') startX.current = e.clientX; }}
      onPointerMove={(e) => { if (startX.current != null) setDx(e.clientX - startX.current); }}
      onPointerUp={() => { if (Math.abs(dx) > 80) onClose(); startX.current = null; setDx(0); }}
      onPointerCancel={() => { startX.current = null; setDx(0); }}
      sx={{
        pointerEvents: 'auto', outline: 'none', touchAction: 'pan-y',
        transform: dx ? `translateX(${dx}px)` : undefined, opacity: dx ? Math.max(0.3, 1 - Math.abs(dx) / 200) : 1,
        animation: 'pledges-toast-in 160ms ease-out',
        '@keyframes pledges-toast-in': { from: { transform: 'translateY(8px)', opacity: 0 }, to: { transform: 'none', opacity: 1 } },
        '&:focus-visible .MuiAlert-root': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
      }}
    >
      <Alert
        severity={toast.kind} variant="filled"
        sx={{ boxShadow: '0 6px 24px rgba(0,0,0,.18)', alignItems: 'center' }}
        action={
          <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
            {toast.action && <Button color="inherit" size="small" onClick={() => { toast.action!.onClick(); onClose(); }}>{toast.action.label}</Button>}
            <IconButton color="inherit" size="small" aria-label={t('ui.close')} onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
          </Stack>
        }
      >
        {toast.text}
        {toast.count > 1 && <Typography component="span" sx={{ ml: 1, fontWeight: 700, fontSize: 13, opacity: 0.85 }}>×{toast.count}</Typography>}
      </Alert>
    </Box>
  );
}

function ConfirmDialog({ state, onDone }: { state: (ConfirmOptions & { resolve(v: boolean): void }) | null; onDone(v: boolean): void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={!!state} onClose={() => onDone(false)} maxWidth="xs" fullWidth aria-labelledby="pledges-confirm-title">
      <DialogTitle id="pledges-confirm-title">{state?.title}</DialogTitle>
      {state?.body && <DialogContent><Typography variant="body2" color="text.secondary" component="div">{state.body}</Typography></DialogContent>}
      <DialogActions>
        <Button onClick={() => onDone(false)}>{t('common.cancel')}</Button>
        {/* Focus starts on the confirm button. */}
        <Button autoFocus variant="contained" color={state?.destructive ? 'error' : 'primary'} onClick={() => onDone(true)}>{state?.confirmLabel}</Button>
      </DialogActions>
    </Dialog>
  );
}

function ReasonDialog({ state, onDone }: { state: (ReasonOptions & { resolve(v: string | null): void }) | null; onDone(v: string | null): void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [err, setErr] = useState(false);
  useEffect(() => { if (state) { setText(state.defaultValue ?? ''); setErr(false); } }, [state]);
  const submit = () => (text.trim() ? onDone(text.trim()) : setErr(true));
  return (
    <Dialog open={!!state} onClose={() => onDone(null)} maxWidth="xs" fullWidth>
      <Box component="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <DialogTitle>{state?.title}</DialogTitle>
        <DialogContent>
          <TextField autoFocus multiline minRows={2} sx={{ mt: 1 }} label={state?.label ?? t('ui.reason')} value={text}
            onChange={(e) => { setText(e.target.value); setErr(false); }} error={err} helperText={err ? t('ui.reasonRequired') : ' '}
            slotProps={{ htmlInput: { 'aria-invalid': err || undefined } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => onDone(null)}>{t('common.cancel')}</Button>
          <Button type="submit" variant="contained" color={state?.destructive ? 'error' : 'primary'}>{state?.confirmLabel}</Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** True while the browser has a network. */
export function useOnline(): boolean {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}

/** Top-bar chip: an offline icon while the network is down, a green one for a few seconds when it's back. */
export function NetworkChip() {
  const { t } = useTranslation();
  const on = useOnline();
  const [back, setBack] = useState(false);
  const was = useRef(on);
  useEffect(() => {
    if (on && !was.current) { setBack(true); const id = setTimeout(() => setBack(false), 3000); was.current = on; return () => clearTimeout(id); }
    was.current = on;
  }, [on]);
  if (!on) return <Chip icon={<CloudOffOutlined />} label={t('ui.offlineChip')} color="warning" variant="outlined" role="status" />;
  if (back) return <Chip icon={<CloudDoneOutlined />} label={t('ui.backOnline')} color="success" variant="outlined" role="status" />;
  return null;
}
