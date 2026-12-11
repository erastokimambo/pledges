import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Paper,
  Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { DataTable, PageHeader, date } from '../components/ui';
import { TEMPLATES, messageCredits } from '../domain/messages';
import { tzs } from '../domain/money';
import { thankYouDay, thankYouDue, thankYouKey, thankYouRecipients } from '../domain/thankYou';
import type { Channel, ThankYouPlanDoc } from '../domain/types';

const HOURS = Array.from({ length: 16 }, (_, i) => i + 6); // 06:00 to 21:00

type Draft = Pick<ThankYouPlanDoc, 'enabled' | 'channel' | 'sendOn' | 'sendHour' | 'includePaid' | 'includeGuests' | 'body'>;

/** Automatic thank-yous after the event: who, when, what, and a "Send now" button. */
export default function ThankYous() {
  const { t, i18n } = useTranslation();
  const { eventId, event, contacts, pledges, payments, cards } = useEventData();
  const plan = useCollection('thankYouPlans', eventId).rows[0];
  const { rows: messages } = useCollection('messages', eventId);
  const lang = i18n.language === 'sw' ? 'sw' : 'en';
  const locale = lang === 'sw' ? 'sw-TZ' : 'en-GB';

  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<{ severity: 'success' | 'info' | 'warning' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // What is on screen: unsaved edits, else the saved plan.
  const form: Draft | null = draft ?? plan ?? null;

  const data = { event, contacts, pledges, payments, cards };
  const recipients = useMemo(
    () => (form ? thankYouRecipients(form, data, date) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, event, contacts, pledges, payments, cards],
  );
  const counts = useMemo(() => ({
    paid: form ? thankYouRecipients({ ...form, includePaid: true, includeGuests: false }, data, date).length : 0,
    guests: form ? thankYouRecipients({ ...form, includePaid: false, includeGuests: true }, data, date).length : 0,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [form?.body, form?.channel, event, contacts, pledges, payments, cards]);
  const thanked = useMemo(() => new Set(messages.map((m) => m.dedupeKey).filter(Boolean)), [messages]);
  const fresh = recipients.filter((r) => !thanked.has(thankYouKey(r.contact.id)));

  const channel: Channel = form?.channel ?? 'sms';
  const left = channel === 'sms' ? event?.smsCredits ?? 0 : event?.whatsappCredits ?? 0;
  const credits = fresh.reduce((n, r) => n + messageCredits(channel, r.body), 0);
  const channelName = channel === 'sms' ? 'SMS' : 'WhatsApp';
  const due = form ? thankYouDue(form, event?.date) : null;
  const when = (d: Date) => d.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' });

  const set = (patch: Partial<Draft>) => setDraft({ ...(form as Draft), ...patch });

  async function setUp() {
    await store.create('thankYouPlans', {
      id: eventId, eventId, enabled: true, channel: 'sms', sendHour: 10, includePaid: true, includeGuests: false,
      body: TEMPLATES.thank_you[lang], status: 'waiting', queued: 0,
    });
  }

  async function save() {
    if (!draft || !plan) return;
    setBusy(true);
    try {
      // A cleared day is stored as null (= the day after the event).
      await store.update('thankYouPlans', plan.id, { ...draft, sendOn: (draft.sendOn || null) as unknown as string, status: plan.status === 'done' ? 'done' : 'waiting' });
      setDraft(null);
      setNote({ severity: 'success', text: t('thanks.saved') });
    } catch (e) {
      setNote({ severity: 'error', text: (e as Error).message });
    } finally { setBusy(false); }
  }

  async function sendNow() {
    setConfirm(false);
    setBusy(true);
    try {
      if (draft) await save();
      const r = await store.sendThankYousNow!(eventId);
      if (r.status === 'no_credits') setNote({ severity: 'warning', text: t('thanks.noCredits', { n: fresh.length, credits, left, channel: channelName }) });
      else setNote({ severity: 'success', text: r.queued ? t('thanks.sentNow', { n: r.queued }) : t('thanks.nothingNew') });
    } catch (e) {
      setNote({ severity: 'error', text: (e as Error).message });
    } finally { setBusy(false); }
  }

  if (!plan) {
    return (
      <>
        <PageHeader title={t('thanks.title')} subtitle={t('thanks.subtitle')} />
        <Paper sx={{ p: 3 }}>
          <Typography sx={{ mb: 2 }}>{t('thanks.intro')}</Typography>
          <Button variant="contained" onClick={setUp}>{t('thanks.setUp')}</Button>
        </Paper>
      </>
    );
  }

  const status = (() => {
    if (plan.status === 'no_credits' && fresh.length) return { severity: 'warning' as const, text: t('thanks.noCredits', { n: fresh.length, credits, left, channel: channelName }) };
    if (plan.status === 'done') return { severity: 'success' as const, text: t('thanks.done', { n: plan.queued }) };
    if (!form!.enabled) return { severity: 'info' as const, text: t('thanks.off') };
    if (!due) return { severity: 'warning' as const, text: t('thanks.noDate') };
    if (credits > left) return { severity: 'warning' as const, text: t('thanks.lowCredits', { credits, left }) };
    return { severity: 'info' as const, text: t('thanks.willSend', { when: when(due), n: fresh.length, credits, left }) };
  })();

  return (
    <>
      <PageHeader title={t('thanks.title')} subtitle={t('thanks.subtitle')}
        actions={<Button variant="outlined" disabled={busy || !fresh.length || !store.sendThankYousNow} onClick={() => setConfirm(true)}>{t('thanks.sendNow')}</Button>} />
      {note && <Alert severity={note.severity} onClose={() => setNote(null)} sx={{ mb: 2 }}>{note.text}</Alert>}
      <Alert severity={status.severity} sx={{ mb: 2 }}>{status.text}</Alert>

      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack spacing={2.5}>
          <FormControlLabel control={<Switch checked={form!.enabled} onChange={(e) => set({ enabled: e.target.checked })} />} label={t('thanks.enabled')} />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'flex-start' } }}>
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>{t('thanks.channel')}</Typography>
              <ToggleButtonGroup exclusive size="small" value={form!.channel} onChange={(_, v) => v && set({ channel: v })}>
                <ToggleButton value="sms">SMS</ToggleButton>
                <ToggleButton value="whatsapp">WhatsApp</ToggleButton>
              </ToggleButtonGroup>
            </Box>
            <TextField type="date" label={t('thanks.day')} helperText={t('thanks.dayHint')} value={form!.sendOn ?? ''}
              placeholder={thankYouDay({}, event?.date)} onChange={(e) => set({ sendOn: e.target.value || undefined })}
              slotProps={{ inputLabel: { shrink: true } }} sx={{ minWidth: 180 }} />
            <TextField select label={t('thanks.hour')} value={form!.sendHour} onChange={(e) => set({ sendHour: Number(e.target.value) })} sx={{ minWidth: 140 }}>
              {HOURS.map((h) => <MenuItem key={h} value={h}>{String(h).padStart(2, '0')}:00</MenuItem>)}
            </TextField>
          </Stack>
          {form!.channel === 'whatsapp' && <Typography variant="caption" color="text.secondary">{t('thanks.whatsappNote')}</Typography>}

          <Box>
            <Typography variant="subtitle2">{t('thanks.who')}</Typography>
            <FormControlLabel control={<Checkbox checked={form!.includePaid} disabled={form!.includePaid && !form!.includeGuests}
              onChange={(e) => set({ includePaid: e.target.checked })} />} label={t('thanks.paid', { n: counts.paid })} />
            <FormControlLabel control={<Checkbox checked={form!.includeGuests} disabled={form!.includeGuests && !form!.includePaid}
              onChange={(e) => set({ includeGuests: e.target.checked })} />} label={t('thanks.guests', { n: counts.guests })} />
          </Box>

          <TextField multiline minRows={3} label={t('thanks.text')} helperText={t('thanks.textHint')} value={form!.body}
            onChange={(e) => set({ body: e.target.value })} />
          {recipients[0] && (
            <Box sx={{ bgcolor: '#eef2f7', p: 2, borderRadius: 1 }}>
              <Typography variant="caption" color="text.secondary">{t('thanks.preview', { name: recipients[0].contact.name })}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{recipients[0].body}</Typography>
            </Box>
          )}

          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <Button variant="contained" disabled={!draft || busy || !form!.body.trim()} onClick={save}>{t('thanks.save')}</Button>
            {draft && <Button onClick={() => setDraft(null)}>{t('common.cancel')}</Button>}
            {plan.lastRunAt && (
              <Typography variant="caption" color="text.secondary">{t('thanks.lastRun', { when: when(new Date(plan.lastRunAt)) })}</Typography>
            )}
          </Stack>
        </Stack>
      </Paper>

      <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('thanks.recipients')} ({recipients.length})</Typography>
      <DataTable
        rows={recipients.map((r) => ({ ...r, id: r.contact.id }))}
        empty={t('thanks.none')}
        columns={[
          { key: 'n', label: t('common.name'), render: (r) => r.contact.name, text: (r) => r.contact.name },
          { key: 'p', label: t('totals.collected'), align: 'right', render: (r) => (r.paid ? tzs(r.paid) : '—') },
          { key: 'c', label: t('thanks.came'), render: (r) => (r.came ? '✓' : '') },
          { key: 't', label: t('thanks.thanked'), render: (r) => (thanked.has(thankYouKey(r.contact.id)) ? '✓' : '') },
        ]}
      />

      <Dialog open={confirm} onClose={() => setConfirm(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('thanks.confirmTitle')}</DialogTitle>
        <DialogContent>
          <Typography>{t('thanks.confirmBody', { n: fresh.length, credits, left, channel: channelName })}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(false)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={sendNow}>{t('thanks.confirm')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
