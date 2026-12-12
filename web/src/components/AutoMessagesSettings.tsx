// Settings → Automatic messages: pledge reminders on a schedule, a thank-you when a payment is matched,
// and a daily summary to one phone. Saved on the event; the database sends them (hourly job + payments trigger).

import { useEffect, useMemo, useState } from 'react';
import { SmsTextField } from './SmsTextField';
import { Alert, Box, Button, FormControlLabel, MenuItem, Paper, Stack, Switch, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store, MODE } from '../data';
import { useAuth } from '../auth/AuthContext';
import { ActionButton } from './actions';
import { useFeedback } from './feedback';
import { PhoneField } from './fields';
import { date } from './ui';
import { fillTemplate, messageCredits, NotEnoughCredits } from '../domain/messages';
import { normalizePhone } from '../domain/phone';
import { defaultAutoMessages, nextReminderDay, summaryText, tzDay } from '../domain/autoMessages';
import type { AutoMessagesDoc, Channel, ReminderMode } from '../domain/types';

const HOURS = Array.from({ length: 16 }, (_, i) => i + 6); // 06:00 to 21:00
type Draft = Omit<AutoMessagesDoc, 'createdAt'>;

function Section({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <Paper sx={{ p: 2.5 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{intro}</Typography>
      <Stack spacing={2}>{children}</Stack>
    </Paper>
  );
}

export function AutoMessagesSettings() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'sw' ? 'sw' : 'en';
  const { user } = useAuth();
  const fb = useFeedback();
  const { eventId, event, pledges, payments, cards, contacts, paid } = useEventData();
  const saved = useCollection('autoMessages', eventId).rows[0];
  const base: Draft = useMemo(() => ({ ...defaultAutoMessages(eventId, lang), ...(saved ?? {}) }), [saved, eventId, lang]);
  const [form, setForm] = useState<Draft>(base);
  useEffect(() => { setForm(base); }, [JSON.stringify(base)]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<Draft>) => setForm((f) => ({ ...f, ...patch }));
  const changed = JSON.stringify(form) !== JSON.stringify(base);
  const phone = form.summaryPhone ? normalizePhone(form.summaryPhone) : null;
  const phoneErr = form.summaryEnabled && !phone ? t('auto.phoneNeeded') : '';

  // Previews use a real contributor who still owes, else a made-up one.
  const sample = useMemo(() => {
    const p = pledges.find((x) => (paid.get(x.id) ?? 0) < x.amount) ?? pledges[0];
    const c = p ? contacts.find((k) => k.id === p.contactId) : undefined;
    return { name: c?.name ?? 'Asha', pledged: p?.amount ?? 100000, paid: p ? paid.get(p.id) ?? 0 : 60000 };
  }, [pledges, contacts, paid]);
  const fill = (body: string, ch: Channel, amount = 20000) => fillTemplate(body.replaceAll('{amount}', `TZS ${amount.toLocaleString('en-US')}`), { ...sample, event: event?.name ?? '', date: date(event?.date) }, ch);
  const owing = useMemo(() => {
    const by = new Map<string, number>();
    pledges.forEach((p) => by.set(p.contactId, (by.get(p.contactId) ?? 0) + p.amount - (paid.get(p.id) ?? 0)));
    return contacts.filter((c) => !c.optedOut && c.phone && (by.get(c.id) ?? 0) > 0).length;
  }, [pledges, contacts, paid]);
  const reminderPreview = fill(form.reminderBody, form.reminderChannel);
  const today = tzDay(new Date());
  const next = nextReminderDay(form, event?.date, today);
  const summary = summaryText({ event, pledges, payments, cards }, new Date());
  const left = (ch: Channel) => (ch === 'sms' ? event?.smsCredits ?? 0 : event?.whatsappCredits ?? 0);
  const chName = (ch: Channel) => t(`more.${ch}`);

  async function save() {
    const doc = { ...form, summaryPhone: phone ?? '' };
    if (saved) await store.update('autoMessages', eventId, doc);
    else await store.create('autoMessages', { ...doc, id: eventId });
    await audit(eventId, user!.uid, 'auto_messages', [form.reminderMode !== 'off' && 'reminders', form.ackEnabled && 'ack', form.summaryEnabled && 'summary'].filter(Boolean).join(', ') || 'off');
    fb.toast({ kind: 'success', text: t('ui.saved') });
  }

  async function testSummary() {
    if (!store.sendSummaryNow) return;
    try {
      if (changed) await save();
      await store.sendSummaryNow(eventId);
      fb.toast({ kind: 'success', text: t('auto.testSent', { phone: phone ?? '' }) });
    } catch (e) {
      if (e instanceof NotEnoughCredits) fb.toast({ kind: 'warning', text: t('messages.notEnough', { channel: chName(form.summaryChannel), needed: e.needed, left: e.left }) });
      else fb.fail(e, t('auto.test'));
    }
  }

  const channelPick = (value: Channel, onChange: (c: Channel) => void) => (
    <TextField select fullWidth={false} label={t('auto.channel')} value={value} onChange={(e) => onChange(e.target.value as Channel)} sx={{ minWidth: 160 }}>
      <MenuItem value="sms">SMS</MenuItem>
      <MenuItem value="whatsapp">WhatsApp</MenuItem>
    </TextField>
  );
  const hourPick = (value: number, onChange: (h: number) => void) => (
    <TextField select fullWidth={false} label={t('auto.hour')} value={value} onChange={(e) => onChange(Number(e.target.value))} sx={{ minWidth: 140 }}>
      {HOURS.map((h) => <MenuItem key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</MenuItem>)}
    </TextField>
  );
  const preview = (text: string, ch: Channel) => (
    <Box sx={{ bgcolor: 'var(--pl-soft)', borderRadius: 1, p: 1.5 }}>
      <Typography variant="caption" color="text.secondary">{t('auto.preview', { credits: messageCredits(ch, text), channel: chName(ch) })}</Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{text}</Typography>
    </Box>
  );

  return (
    <Stack spacing={2} sx={{ maxWidth: 720 }}>
      <Typography variant="body2" color="text.secondary">{t('auto.intro')}</Typography>
      {MODE === 'demo' && <Alert severity="info">{t('auto.demo')}</Alert>}
      {saved?.lastNote && <Alert severity={/not|waiting|Could/i.test(saved.lastNote) ? 'warning' : 'info'}>{t('auto.lastNote', { note: saved.lastNote, when: saved.lastRunAt ? new Date(saved.lastRunAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '' })}</Alert>}
      {(form.reminderChannel === 'whatsapp' || form.ackChannel === 'whatsapp' || form.summaryChannel === 'whatsapp') && <Alert severity="info">{t('auto.whatsappNote')}</Alert>}

      <Section title={t('auto.reminders')} intro={t('auto.remindersIntro')}>
        <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>
          <TextField select fullWidth={false} label={t('auto.mode')} value={form.reminderMode} onChange={(e) => set({ reminderMode: e.target.value as ReminderMode })} sx={{ minWidth: 180 }}>
            {(['off', 'weekly', 'every_3_days'] as const).map((m) => <MenuItem key={m} value={m}>{t(`auto.modes.${m}`)}</MenuItem>)}
          </TextField>
          {channelPick(form.reminderChannel, (c) => set({ reminderChannel: c }))}
          {hourPick(form.reminderHour, (h) => set({ reminderHour: h }))}
        </Stack>
        {form.reminderMode !== 'off' && <>
          <SmsTextField sms={form.reminderChannel === 'sms'} counted={reminderPreview} multiline minRows={3} label={t('auto.text')} helperText={t('auto.fills')} value={form.reminderBody} onChange={(e) => set({ reminderBody: e.target.value })} />
          {preview(reminderPreview, form.reminderChannel)}
          <Typography variant="body2" color={next ? 'text.secondary' : 'warning.main'}>
            {next ? t('auto.nextReminder', { day: date(next), hour: `${String(form.reminderHour).padStart(2, '0')}:00`, n: owing, credits: owing * messageCredits(form.reminderChannel, reminderPreview), left: left(form.reminderChannel), channel: chName(form.reminderChannel) }) : t('auto.afterEvent')}
          </Typography>
        </>}
      </Section>

      <Section title={t('auto.ack')} intro={t('auto.ackIntro')}>
        <FormControlLabel control={<Switch checked={form.ackEnabled} onChange={(e) => set({ ackEnabled: e.target.checked })} />} label={t('auto.ackOn')} />
        {form.ackEnabled && <>
          {channelPick(form.ackChannel, (c) => set({ ackChannel: c }))}
          <SmsTextField sms={form.ackChannel === 'sms'} counted={fill(form.ackBody, form.ackChannel)} multiline minRows={3} label={t('auto.text')} helperText={t('auto.ackFills')} value={form.ackBody} onChange={(e) => set({ ackBody: e.target.value })} />
          {preview(fill(form.ackBody, form.ackChannel), form.ackChannel)}
        </>}
      </Section>

      <Section title={t('auto.summary')} intro={t('auto.summaryIntro')}>
        <FormControlLabel control={<Switch checked={form.summaryEnabled} onChange={(e) => set({ summaryEnabled: e.target.checked })} />} label={t('auto.summaryOn')} />
        {form.summaryEnabled && <>
          <PhoneField label={t('auto.summaryPhone')} value={form.summaryPhone} onChange={(v) => set({ summaryPhone: v })} error={!!phoneErr} helperText={phoneErr || t('auto.summaryPhoneHint')} />
          <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>
            {channelPick(form.summaryChannel, (c) => set({ summaryChannel: c }))}
            {hourPick(form.summaryHour, (h) => set({ summaryHour: h }))}
          </Stack>
          {preview(summary, form.summaryChannel)}
          {store.sendSummaryNow && <Box><Button variant="outlined" disabled={!phone} onClick={testSummary}>{t('auto.test')}</Button></Box>}
        </>}
      </Section>

      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', position: 'sticky', bottom: 0, py: 1, bgcolor: 'background.default' }}>
        {changed && <Button onClick={() => setForm(base)}>{t('common.cancel')}</Button>}
        <ActionButton kind="save" variant="contained" disabled={!changed || !!phoneErr} run={save}>{t('common.save')}</ActionButton>
      </Stack>
    </Stack>
  );
}
