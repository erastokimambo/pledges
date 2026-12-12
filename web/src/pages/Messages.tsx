import { useMemo, useRef, useState } from 'react';
import { Box, Button, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useFeedback } from '../components/feedback';
import { ActionButton } from '../components/actions';
import { useEventData, audit } from '../data/event';
import { MODE } from '../data';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import { RSVP_REMINDER, TEMPLATES, fillTemplate, messageCredits } from '../domain/messages';
import { SmsTextField } from '../components/SmsTextField';
import { cardTextUrl } from './Cards';
import type { Channel, MessageKind } from '../domain/types';

type Audience = 'balance' | 'all' | 'no_pledge' | 'cards' | 'rsvp_pending';
const KINDS: MessageKind[] = ['pledge_request', 'reminder', 'card', 'thank_you', 'other'];
const AUDIENCES: Audience[] = ['balance', 'no_pledge', 'cards', 'rsvp_pending', 'all'];
const FILLS = ['name', 'event', 'date', 'pledged', 'paid', 'balance', 'link'];

import { useUpgrade } from '../components/Upgrade';

export default function Messages() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, contacts, pledges, paid, cards } = useEventData();
  const { rows: sent } = useCollection('messages', eventId);
  // ?preset=rsvp (from the report's Guests card): remind guests who haven't answered their card.
  const [params] = useSearchParams();
  const rsvp = params.get('preset') === 'rsvp';
  const [kind, setKind] = useState<MessageKind>(rsvp ? 'card' : 'reminder');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [audience, setAudience] = useState<Audience>(rsvp ? 'rsvp_pending' : 'balance');
  const lang = i18n.language === 'sw' ? 'sw' : 'en';
  const [body, setBody] = useState(rsvp ? RSVP_REMINDER[lang] : TEMPLATES.reminder[lang]);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const touched = useRef(false);
  const addFill = (f: string) => {
    const el = bodyRef.current;
    const tag = `{${f}}`;
    // A textarea keeps its cursor after the click moves focus away; before the first click in it, add at the end.
    const at = el && touched.current ? el.selectionStart : body.length;
    const end = el && touched.current ? el.selectionEnd : body.length;
    const before = body.slice(0, at);
    const pad = before && !/\s$/.test(before) ? ' ' : '';
    setBody(before + pad + tag + body.slice(end));
    const caret = at + pad.length + tag.length;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
  };
  const fb = useFeedback();

  const recipients = useMemo(() => {
    const byContact = new Map<string, { pledged: number; paid: number }>();
    pledges.forEach((p) => {
      const cur = byContact.get(p.contactId) ?? { pledged: 0, paid: 0 };
      byContact.set(p.contactId, { pledged: cur.pledged + p.amount, paid: cur.paid + (paid.get(p.id) ?? 0) });
    });
    return contacts
      .filter((c) => !c.optedOut)
      .filter((c) => {
        const s = byContact.get(c.id);
        if (audience === 'balance') return !!s && s.pledged > s.paid;
        if (audience === 'no_pledge') return !s;
        if (audience === 'cards') return cards.some((k) => k.contactId === c.id);
        if (audience === 'rsvp_pending') return cards.some((k) => k.contactId === c.id && (!k.rsvp || k.rsvp === 'pending'));
        return true;
      })
      .map((c) => ({ c, s: byContact.get(c.id) ?? { pledged: 0, paid: 0 }, card: cards.find((k) => k.contactId === c.id) }));
  }, [contacts, pledges, paid, cards, audience]);

  const chName = t(`more.${channel}`);
  const up = useUpgrade(event);
  const credits = channel === 'sms' ? event?.smsCredits ?? 0 : event?.whatsappCredits ?? 0;
  const fill = (r: (typeof recipients)[number]) =>
    fillTemplate(body, {
      name: r.c.name, event: event?.name ?? '', date: date(event?.date), pledged: r.s.pledged, paid: r.s.paid,
      link: r.card ? cardTextUrl(r.card.code) : '',
    }, channel);

  const needed = recipients.reduce((n, r) => n + messageCredits(channel, fill(r)), 0);
  const [busy, setBusy] = useState(false);

  async function queue() {
    if (needed > credits) { fb.toast({ kind: 'warning', text: t('messages.notEnough', { channel: chName, needed, left: credits }) }); return; }
    setBusy(true);
    try {
      const spent = await store.queueMessages(eventId, channel, kind, recipients.map((r) => ({ contactId: r.c.id, body: fill(r) })));
      // On Supabase, queue_messages writes the audit entry itself.
      if (MODE !== 'supabase') await audit(eventId, user!.uid, 'queue_messages', `${recipients.length} ${channel} ${kind}`);
      fb.toast({ kind: 'success', text: t('messages.queued', { count: recipients.length, spent, channel: chName }) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('nav.messages')} subtitle={t('messages.subtitle')}
        actions={<Button variant="outlined" onClick={() => up.buySms()}>{t('messages.buySms')}</Button>} />
      {up.dialog}
      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField select label={t('messages.message')} value={kind} onChange={(e) => { const k = e.target.value as MessageKind; setKind(k); setBody(TEMPLATES[k][lang]); touched.current = false; }}>
              {KINDS.map((k) => <MenuItem key={k} value={k}>{t(`messages.kinds.${k}`)}</MenuItem>)}
            </TextField>
            <TextField select label={t('messages.sendTo')} value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
              {AUDIENCES.map((a) => <MenuItem key={a} value={a}>{t(`messages.audiences.${a}`)}</MenuItem>)}
            </TextField>
            <ToggleButtonGroup exclusive size="small" value={channel} onChange={(_, v) => v && setChannel(v)}>
              <ToggleButton value="whatsapp">WhatsApp</ToggleButton>
              <ToggleButton value="sms">SMS</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          <SmsTextField sms={channel === 'sms'} counted={recipients[0] ? fill(recipients[0]) : undefined} multiline minRows={3} label={t('messages.text')} value={body} onChange={(e) => setBody(e.target.value)} inputRef={bodyRef} onFocus={() => { touched.current = true; }} />
          {/* Each fill-in is a button: it goes in where the cursor is (or at the end), and the cursor lands after it. */}
          <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center', mt: -1 }}>
            <Typography variant="body2" color="text.secondary">{t('messages.fills')}</Typography>
            {FILLS.map((f) => (
              <Button key={f} size="small" variant="outlined" onClick={() => addFill(f)} title={`{${f}}`}
                aria-label={t('messages.addFill', { what: t(`messages.fillNames.${f}`) })} sx={{ minHeight: 36 }}>+ {t(`messages.fillNames.${f}`)}</Button>
            ))}
          </Stack>
          {recipients[0] && (
            <Box sx={{ bgcolor: 'var(--pl-soft)', p: 2, borderRadius: 1 }}>
              <Typography variant="caption" color="text.secondary">{t('messages.previewFor', { name: recipients[0].c.name })}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{fill(recipients[0])}</Typography>
            </Box>
          )}
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <ActionButton kind="send" variant="contained" run={queue} disabled={busy || !recipients.length || !body.trim()}>{t('messages.send', { count: recipients.length })}</ActionButton>
            <Typography variant="body2" color="text.secondary">
              {t('messages.uses', { needed, count: credits, channel: chName })}
              {channel === 'sms' && recipients[0] && messageCredits('sms', fill(recipients[0])) > 1 ? t('messages.longNote') : ''}
            </Typography>
          </Stack>
        </Stack>
      </Paper>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('messages.sentTitle')}</Typography>
      <DataTable
        rows={sent.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
        columns={[
          { key: 'd', label: t('common.date'), render: (m) => date(m.createdAt) },
          { key: 'to', label: t('messages.to'), render: (m) => contacts.find((c) => c.id === m.contactId)?.name ?? '—', text: (m) => contacts.find((c) => c.id === m.contactId)?.name ?? '' },
          { key: 'ch', label: t('messages.channel'), render: (m) => t(`more.${m.channel}`) },
          { key: 'b', label: t('messages.text'), render: (m) => m.body, text: (m) => m.body },
          { key: 's', label: t('common.status'), render: (m) => {
            const s = t(`messages.statuses.${m.status}`, { defaultValue: m.status });
            if (m.status === 'failed' && m.error) return `${s}: ${m.error}`;
            // Which SMS gateway sent it (set by the send job; may differ from the one in use after a failover).
            return m.status === 'sent' && m.providerRef ? `${s} ${t('messages.via', { name: t(`admin.gateway.${m.providerRef}`, { defaultValue: m.providerRef }) })}` : s;
          } },
        ]}
      />
    </>
  );
}
