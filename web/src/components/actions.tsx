// Buttons and dialogs with fixed behaviour: Save can't post twice, offline taps don't post, Ctrl/⌘+S presses Save,
// copy says "Copied" only when it worked, and a dialog with typing in it doesn't close on a stray tap.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography, type ButtonProps } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopyOutlined';
import Check from '@mui/icons-material/Check';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useFeedback } from './feedback';

/** Opens a page's "+ New" dialog from a ?new=1 link (and the ⌘K palette), then takes the flag off the address. */
export function useNewParam(open: () => void) {
  const [params, setParams] = useSearchParams();
  const flag = params.get('new') === '1';
  useEffect(() => {
    if (!flag) return;
    open();
    setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flag]);
}

export const shake = (el: HTMLElement | null) => {
  if (!el) return;
  el.classList.remove('pledges-shake');
  void el.offsetWidth;
  el.classList.add('pledges-shake');
};

type Run = () => unknown | Promise<unknown>;

/**
 * A button that runs an action once at a time: shows a spinner and a busy word while it runs, can't be pressed
 * twice, refuses to post when offline (nudge + message), and shows failures as a plain toast.
 * kind="save" says "Saving…" and is the button Ctrl/⌘+S presses.
 */
export function ActionButton({ run, kind, busyLabel, children, disabled, ...rest }: Omit<ButtonProps, 'onClick'> & { run: Run; kind?: 'save' | 'send' | 'action'; busyLabel?: string }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => () => { live.current = false; }, []);
  const word = busyLabel ?? (kind === 'save' ? t('ui.saving') : kind === 'send' ? t('ui.sending') : t('ui.working'));

  return (
    <Button
      {...rest}
      ref={ref}
      data-save={kind === 'save' ? '' : undefined}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={async () => {
        if (busy) return;
        if (!fb.online()) { shake(ref.current); return; }
        setBusy(true);
        try { await run(); } catch (e) { fb.fail(e, ref.current?.textContent?.trim() || undefined); } finally { if (live.current) setBusy(false); }
      }}
      startIcon={busy ? <CircularProgress size={16} color="inherit" /> : rest.startIcon}
    >
      {busy ? word : children}
    </Button>
  );
}

export type NewWhat = 'pledge' | 'contact' | 'payment' | 'budgetItem' | 'event' | 'meeting' | 'member';

/** "+ New pledge": add buttons always say what they add, never a bare +. */
export function NewButton({ what, ...rest }: ButtonProps & { what: NewWhat }) {
  const { t } = useTranslation();
  return <Button variant="contained" {...rest}>{t(`ui.new.${what}`)}</Button>;
}

/** Ctrl/⌘+S presses the visible Save button (the top-most dialog's first). Pages without one keep the browser's own Save. */
export function useSaveShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || e.shiftKey || e.altKey) return;
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
      const scope: ParentNode = dialogs[dialogs.length - 1] ?? document;
      const btn = Array.from(scope.querySelectorAll<HTMLButtonElement>('[data-save]')).find((b) => !b.disabled && b.offsetParent !== null);
      if (!btn) return;
      e.preventDefault();
      btn.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Copies text; true only if it really reached the clipboard. Falls back to the old method on insecure pages and old phones. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (window.isSecureContext && navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through to the old way */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

export const copyKeys = () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘+C' : 'Ctrl+C');

/** One-click copy. Says "Copied" for 1.5 s only when it worked; otherwise selects `selectEl` and says how to copy. */
export function CopyButton({ value, label, selectEl, ...rest }: ButtonProps & { value: string; label?: string; selectEl?: () => HTMLElement | null }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const id = setTimeout(() => setDone(false), 1500); return () => clearTimeout(id); }, [done]);
  return (
    <Button
      size="small" variant="outlined" {...rest}
      startIcon={done ? <Check fontSize="small" /> : <ContentCopy fontSize="small" />}
      onClick={async () => {
        if (await copyText(value)) { setDone(true); return; }
        const el = selectEl?.();
        if (el) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); }
        fb.toast({ kind: 'warning', text: t('ui.copyFailed', { keys: copyKeys() }) });
      }}
    >
      {done ? t('ui.copied') : label ?? t('ui.copy')}
    </Button>
  );
}

/**
 * The one edit dialog: a tap on the backdrop closes it unless something was typed (then Esc or Cancel asks
 * "Discard your changes?" inside the button bar), Save is an ActionButton (no double posts, Ctrl/⌘+S),
 * and an optional left-side action (Delete) sits apart. On phones it opens as a bottom sheet (theme).
 */
export function FormDialog({
  open, title, dirty, onClose, onSave, saveLabel, saveDisabled, left, children, maxWidth = 'xs',
}: {
  open: boolean; title: ReactNode; dirty: boolean; onClose(): void; onSave(): unknown | Promise<unknown>;
  saveLabel?: string; saveDisabled?: boolean; left?: ReactNode; children: ReactNode; maxWidth?: 'xs' | 'sm' | 'md';
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (!open) setAsking(false); }, [open]);
  const tryClose = (reason?: string) => {
    if (!dirty) { onClose(); return; }
    if (reason === 'backdropClick') return; // a stray tap doesn't lose typing
    setAsking(true);
  };
  return (
    <Dialog open={open} onClose={(_, reason) => tryClose(reason)} fullWidth maxWidth={maxWidth}>
      <Box component="form" onSubmit={(e) => { e.preventDefault(); (e.currentTarget.querySelector('[data-save]') as HTMLButtonElement | null)?.click(); }}>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>{children}</DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
          {asking ? (
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1, width: '100%', justifyContent: 'flex-end', flexWrap: 'wrap' }} role="alert">
              <Typography variant="body2" sx={{ mr: 'auto', fontWeight: 600 }}>{t('ui.discardAsk')}</Typography>
              <Button autoFocus onClick={() => setAsking(false)}>{t('ui.keepEditing')}</Button>
              <Button color="error" variant="contained" onClick={onClose}>{t('ui.discard')}</Button>
            </Stack>
          ) : (
            <>
              {left && <Box sx={{ mr: 'auto' }}>{left}</Box>}
              <Button onClick={() => tryClose()}>{t('common.cancel')}</Button>
              <ActionButton kind="save" variant="contained" run={onSave} disabled={saveDisabled} type="button">{saveLabel ?? t('common.save')}</ActionButton>
            </>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** True once `value` differs from what the dialog opened with. */
export function useDirty<T>(value: T, open: boolean): boolean {
  const now = JSON.stringify(value ?? null);
  const [first, setFirst] = useState<string | null>(null);
  // Adjusting state while rendering (React's pattern for "reset when a prop changes").
  if (open && first == null) setFirst(now);
  if (!open && first != null) setFirst(null);
  return open && first != null && first !== now;
}
