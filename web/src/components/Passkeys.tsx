// Passkeys: sign in with Face ID, fingerprint or the screen lock instead of a text code or password.
// Opened from the profile menu: lists this person's passkeys, adds one for this device, renames and removes.
// Super admin actions still ask for the authenticator code; a passkey only replaces the sign-in step.
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import AddOutlined from '@mui/icons-material/AddOutlined';
import { useTranslation } from 'react-i18next';
import { passkeys, PasskeyError, type Passkey } from '../auth/AuthContext';
import { formatDate } from '../domain/dates';
import { useFeedback } from './feedback';
import { ActionButton } from './actions';

/** The translated message for a passkey failure, or '' when the person just closed the browser's prompt. */
export function usePasskeyMessage() {
  const { t } = useTranslation();
  return useCallback((e: unknown) => {
    const code = e instanceof PasskeyError ? e.code : 'other';
    return code === 'cancelled' ? '' : t(`passkeys.errors.${code}`, { defaultValue: t('passkeys.errors.other') });
  }, [t]);
}

export function PasskeysDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const message = usePasskeyMessage();
  const [rows, setRows] = useState<Passkey[] | null>(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    if (!passkeys) return;
    try { setRows(await passkeys.list()); setErr(''); } catch (e) { setRows([]); setErr(message(e) || t('passkeys.errors.other')); }
  }, [message, t]);
  useEffect(() => { if (open) { setRows(null); setEditing(null); void load(); } }, [open, load]);

  const say = (e: unknown) => { const m = message(e); if (m) fb.toast({ kind: 'error', text: m }); };

  async function add() {
    try {
      await passkeys!.add();
      fb.toast({ kind: 'success', text: t('passkeys.added') });
      await load();
    } catch (e) { say(e); }
  }

  async function saveName() {
    if (!editing) return;
    const name = editing.name.trim();
    try {
      if (name) await passkeys!.rename(editing.id, name);
      setEditing(null);
      await load();
    } catch (e) { say(e); }
  }

  async function remove(p: Passkey) {
    const ok = await fb.confirm({
      title: t('passkeys.removeTitle'), body: t('passkeys.removeBody', { name: p.name || t('passkeys.unnamed') }),
      confirmLabel: t('more.remove'), destructive: true,
    });
    if (!ok) return;
    try {
      await passkeys!.remove(p.id);
      fb.toast({ kind: 'success', text: t('passkeys.removed') });
      await load();
    } catch (e) { say(e); }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('passkeys.title')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{t('passkeys.intro')}</Typography>
        {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
        {rows === null ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }} aria-busy><CircularProgress size={24} /></Box>
        ) : rows.length === 0 ? (
          <Typography variant="body2" sx={{ py: 1 }}>{t('passkeys.none')}</Typography>
        ) : (
          <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0, gap: 1 }} aria-label={t('passkeys.title')}>
            {rows.map((p) => (
              <Stack component="li" key={p.id} direction="row" sx={{ alignItems: 'center', gap: 1.5, p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                <KeyOutlined fontSize="small" color="action" />
                {editing?.id === p.id ? (
                  <Box component="form" sx={{ flex: 1, display: 'flex', gap: 1, alignItems: 'center' }} onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
                    <TextField size="small" autoFocus fullWidth label={t('passkeys.name')} value={editing.name} slotProps={{ htmlInput: { maxLength: 120 } }}
                      onChange={(e) => setEditing({ id: p.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); } }} />
                    <ActionButton kind="save" size="small" type="submit" run={saveName}>{t('common.save')}</ActionButton>
                  </Box>
                ) : (
                  <>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>{p.name || t('passkeys.unnamed')}</Typography>
                      <Typography variant="caption" color="text.secondary" component="div">
                        {t('passkeys.addedOn', { date: formatDate(p.createdAt.slice(0, 10)) })}
                        {' · '}
                        {p.lastUsedAt ? t('passkeys.lastUsed', { date: formatDate(p.lastUsedAt.slice(0, 10)) }) : t('passkeys.neverUsed')}
                      </Typography>
                    </Box>
                    <Tooltip title={t('passkeys.rename')}>
                      <IconButton size="small" aria-label={t('passkeys.renameNamed', { name: p.name || t('passkeys.unnamed') })} onClick={() => setEditing({ id: p.id, name: p.name })}>
                        <EditOutlined fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t('more.remove')}>
                      <IconButton size="small" aria-label={t('passkeys.removeNamed', { name: p.name || t('passkeys.unnamed') })} onClick={() => void remove(p)}>
                        <DeleteOutlined fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </>
                )}
              </Stack>
            ))}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <ActionButton variant="contained" startIcon={<AddOutlined />} run={add} busyLabel={t('passkeys.waiting')} sx={{ mr: 'auto' }}>
          {t('passkeys.add')}
        </ActionButton>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
