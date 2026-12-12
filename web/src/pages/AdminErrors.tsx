// Super admin → Errors: the errors people actually saw (like The Table's "Visitor errors"). Who it was (when known),
// what they were doing, what they saw, the device and the support reference they were given. Repeats from one
// person within 30 minutes are counted on one row. Mark one handled (with a note), or delete handled ones.
// Below: who gets a text when something breaks. Rules: supabase/migrations/20261216000000_app_errors.sql.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, FormControlLabel, Paper, Stack, Switch, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { supabase } from '../data';
import { DataTable, date } from '../components/ui';
import { useFeedback } from '../components/feedback';
import { ActionButton, CopyButton } from '../components/actions';
import { PhoneField } from '../components/fields';
import { normalizePhone } from '../domain/phone';

export type ErrorKind = 'crash' | 'failed' | 'signin' | 'server' | 'answer';
export interface ErrorRow {
  id: string;
  kind: ErrorKind;
  source: 'web' | 'android' | 'server';
  message: string;
  action: string;
  page: string;
  status: number | null;
  ref: string | null;
  raw: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  event_id: string | null;
  device: string;
  count: number;
  alert: boolean;
  alerted_at: string | null;
  created_at: string;
  last_at: string;
  handled_at: string | null;
  note: string;
}
type Show = 'open' | 'handled' | 'all';
const KINDS: ErrorKind[] = ['crash', 'failed', 'signin', 'server', 'answer'];
const KIND_COLOR: Record<ErrorKind, 'error' | 'warning' | 'default' | 'info'> = { crash: 'error', server: 'error', failed: 'warning', signin: 'warning', answer: 'default' };

/** "12 Dec 2026, 14:05" in the person's own time. */
const when = (iso: string) => {
  const d = new Date(iso);
  return `${date(iso)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function AdminErrors() {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [show, setShow] = useState<Show>('open');
  const [kind, setKind] = useState<ErrorKind | 'all'>('all');
  const [rows, setRows] = useState<ErrorRow[] | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    let q = supabase.from('app_errors').select('*').order('last_at', { ascending: false }).limit(500);
    if (show === 'open') q = q.is('handled_at', null);
    if (show === 'handled') q = q.not('handled_at', 'is', null);
    const { data, error } = await q;
    if (error) { fb.fail(error, t('admin.errors.title')); return; }
    setRows((data ?? []).map((r) => ({ ...r, id: String(r.id) })) as ErrorRow[]);
  }, [show, fb, t]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => (rows ?? []).filter((r) => kind === 'all' || r.kind === kind), [rows, kind]);
  const counts = useMemo(() => Object.fromEntries(KINDS.map((k) => [k, (rows ?? []).filter((r) => r.kind === k).length])) as Record<ErrorKind, number>, [rows]);

  if (!supabase) return <Alert severity="info" variant="outlined">{t('admin.errors.notLive')}</Alert>;

  async function setHandled(r: ErrorRow, handled: boolean) {
    const { error } = await supabase!.from('app_errors').update({ handled_at: handled ? new Date().toISOString() : null }).eq('id', Number(r.id));
    if (error) throw error;
    fb.toast({ kind: 'success', text: t(handled ? 'admin.errors.markedHandled' : 'admin.errors.reopened') });
    await load();
  }
  async function editNote(r: ErrorRow) {
    const note = await fb.askReason({ title: t('admin.errors.noteTitle'), label: t('admin.errors.note'), confirmLabel: t('common.save'), defaultValue: r.note });
    if (note === null) return;
    const { error } = await supabase!.from('app_errors').update({ note: note.slice(0, 500) }).eq('id', Number(r.id));
    if (error) { fb.fail(error, t('admin.errors.noteTitle')); return; }
    fb.toast({ kind: 'success', text: t('ui.saved') });
    await load();
  }
  async function remove(r: ErrorRow) {
    if (!await fb.confirm({ title: t('admin.errors.deleteOne', { message: r.message.slice(0, 60) }), confirmLabel: t('common.delete'), destructive: true })) return;
    const { error } = await supabase!.from('app_errors').delete().eq('id', Number(r.id));
    if (error) { fb.fail(error, t('common.delete')); return; }
    fb.toast({ kind: 'success', text: t('ui.deleted') });
    await load();
  }
  async function handleAll() {
    const open = (rows ?? []).filter((r) => !r.handled_at).length;
    if (!open || !await fb.confirm({ title: t('admin.errors.handleAllAsk', { count: open }), confirmLabel: t('admin.errors.handleAll') })) return;
    const { error } = await supabase!.from('app_errors').update({ handled_at: new Date().toISOString() }).is('handled_at', null);
    if (error) throw error;
    fb.toast({ kind: 'success', text: t('admin.errors.handledAll', { count: open }) });
    await load();
  }
  async function deleteHandled() {
    if (!await fb.confirm({ title: t('admin.errors.deleteHandledAsk'), confirmLabel: t('admin.errors.deleteHandled'), destructive: true })) return;
    const { error } = await supabase!.from('app_errors').delete().not('handled_at', 'is', null);
    if (error) throw error;
    fb.toast({ kind: 'success', text: t('ui.deleted') });
    await load();
  }

  const who = (r: ErrorRow) => [r.name, r.phone, r.email].filter(Boolean).join(' · ');

  return (
    <Stack spacing={3}>
      <Typography color="text.secondary">{t('admin.errors.intro')}</Typography>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
        <ToggleButtonGroup exclusive size="small" value={show} onChange={(_, v: Show | null) => v && setShow(v)} aria-label={t('admin.errors.show')}>
          {(['open', 'handled', 'all'] as Show[]).map((s) => <ToggleButton key={s} value={s} sx={{ minHeight: 40, px: 2 }}>{t(`admin.errors.shows.${s}`)}</ToggleButton>)}
        </ToggleButtonGroup>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          {show !== 'handled' && <ActionButton variant="outlined" run={handleAll} disabled={!rows?.some((r) => !r.handled_at)}>{t('admin.errors.handleAll')}</ActionButton>}
          {show !== 'open' && <ActionButton color="error" run={deleteHandled} disabled={!rows?.some((r) => r.handled_at)}>{t('admin.errors.deleteHandled')}</ActionButton>}
        </Stack>
      </Stack>

      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }} role="group" aria-label={t('admin.errors.kind')}>
        <Chip label={`${t('more.all')} · ${rows?.length ?? 0}`} color={kind === 'all' ? 'primary' : 'default'} variant={kind === 'all' ? 'filled' : 'outlined'} onClick={() => setKind('all')} aria-pressed={kind === 'all'} />
        {KINDS.map((k) => (
          <Chip key={k} label={`${t(`admin.errors.kinds.${k}`)} · ${counts[k]}`} color={kind === k ? 'primary' : 'default'} variant={kind === k ? 'filled' : 'outlined'}
            onClick={() => setKind(k)} aria-pressed={kind === k} disabled={!counts[k] && kind !== k} />
        ))}
      </Stack>

      {rows === null ? <Typography color="text.secondary">{t('admin.errors.loading')}</Typography> : (
        <DataTable
          rows={shown}
          empty={t(show === 'open' ? 'admin.errors.noneOpen' : 'admin.errors.none')}
          columns={[
            {
              key: 'when', label: t('admin.errors.when'), sort: (r) => r.last_at,
              render: (r) => (
                <Box sx={{ whiteSpace: 'nowrap' }}>
                  {when(r.last_at)}
                  {r.count > 1 && <Typography variant="caption" color="text.secondary" component="div">{t('admin.errors.times', { count: r.count, first: when(r.created_at) })}</Typography>}
                </Box>
              ),
            },
            {
              key: 'what', label: t('admin.errors.what'), sort: (r) => r.kind,
              text: (r) => `${t(`admin.errors.kinds.${r.kind}`)} ${r.message} ${r.action} ${r.raw ?? ''}`,
              render: (r) => (
                <Box sx={{ minWidth: 240, maxWidth: 520 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                    <Chip size="small" color={KIND_COLOR[r.kind]} variant="outlined" label={t(`admin.errors.kinds.${r.kind}`)} />
                    {r.status ? <Typography variant="caption" color="text.secondary">{r.status}</Typography> : null}
                  </Stack>
                  <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{r.message}</Typography>
                  {r.action && <Typography variant="caption" color="text.secondary" component="div">{t('admin.errors.doing', { action: r.action })}</Typography>}
                  {r.raw && <Typography variant="caption" component="div" sx={{ fontFamily: 'monospace', color: 'text.secondary', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', maxHeight: 96, overflow: 'auto' }}>{r.raw}</Typography>}
                  {r.note && <Typography variant="caption" component="div" sx={{ mt: 0.5 }}>{t('admin.errors.noteShown', { note: r.note })}</Typography>}
                </Box>
              ),
            },
            {
              key: 'who', label: t('admin.errors.who'), text: (r) => `${who(r)} ${r.device}`, sort: (r) => who(r),
              render: (r) => (
                <Box sx={{ minWidth: 140 }}>
                  <Typography variant="body2">{who(r) || t('admin.errors.unknown')}</Typography>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {[r.device || (r.source === 'server' ? t('admin.errors.sources.server') : ''), r.page].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
              ),
            },
            {
              key: 'ref', label: t('admin.errors.ref'), text: (r) => r.ref ?? '', sort: (r) => r.ref ?? '',
              render: (r) => r.ref ? <CopyButton value={r.ref} label={r.ref} size="small" variant="text" sx={{ fontFamily: 'monospace' }} /> : '',
            },
            {
              key: 'x', label: t('admin.errors.actions'), noSort: true,
              render: (r) => (
                <Stack direction="row" useFlexGap spacing={0.5} sx={{ flexWrap: 'wrap' }}>
                  {r.handled_at
                    ? <ActionButton size="small" run={() => setHandled(r, false)}>{t('admin.errors.reopen')}</ActionButton>
                    : <ActionButton size="small" variant="outlined" run={() => setHandled(r, true)}>{t('admin.errors.markHandled')}</ActionButton>}
                  <Button size="small" onClick={() => editNote(r)}>{t(r.note ? 'admin.errors.editNote' : 'admin.errors.addNote')}</Button>
                  {r.handled_at && <Button size="small" color="error" onClick={() => remove(r)}>{t('common.delete')}</Button>}
                </Stack>
              ),
            },
          ]}
        />
      )}

      <AlertSettings />
    </Stack>
  );
}

/** Who gets a text when something breaks. */
function AlertSettings() {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [on, setOn] = useState(true);
  const [phone, setPhone] = useState('');
  const [lastText, setLastText] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    supabase?.from('error_alerts').select('*').maybeSingle().then(({ data, error }) => {
      if (error) { fb.fail(error, t('admin.errors.alertsTitle')); return; }
      if (data) { setOn(!!data.text_admin); setPhone(data.phone ?? ''); setLastText(data.last_text_at ?? null); }
    });
  }, [fb, t]);

  async function save() {
    const p = phone.trim() ? normalizePhone(phone) : '';
    if (p === null) { setErr(t('admin.errors.badPhone')); return; }
    if (on && !p) { setErr(t('admin.errors.needPhone')); return; }
    setErr('');
    const { error } = await supabase!.from('error_alerts').update({ text_admin: on, phone: p, updated_at: new Date().toISOString() }).eq('id', true);
    if (error) throw error;
    fb.toast({ kind: 'success', text: t('ui.saved') });
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} component="section" aria-labelledby="error-alerts-title">
      <Typography variant="h6" component="h2" id="error-alerts-title">{t('admin.errors.alertsTitle')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{t('admin.errors.alertsHelp')}</Typography>
      <Stack spacing={2} sx={{ maxWidth: 420 }}>
        <FormControlLabel control={<Switch checked={on} onChange={(e) => setOn(e.target.checked)} />} label={t('admin.errors.textMe')} />
        <PhoneField label={t('admin.errors.alertPhone')} value={phone} onChange={(v) => { setPhone(v); setErr(''); }}
          error={!!err} helperText={err || t('admin.errors.alertPhoneHelp')} slotProps={{ htmlInput: { 'aria-invalid': !!err || undefined } }} />
        {lastText && <Typography variant="caption" color="text.secondary">{t('admin.errors.lastText', { when: when(lastText) })}</Typography>}
        <Box><ActionButton variant="contained" kind="save" run={save}>{t('common.save')}</ActionButton></Box>
      </Stack>
    </Paper>
  );
}
