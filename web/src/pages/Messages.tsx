import { useMemo, useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { MODE } from '../data';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import { TEMPLATES, fillTemplate, messageCredits } from '../domain/messages';
import { cardUrl } from './Cards';
import type { Channel, MessageKind } from '../domain/types';

type Audience = 'balance' | 'all' | 'no_pledge' | 'cards';

import { useUpgrade } from '../components/Upgrade';

export default function Messages() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, contacts, pledges, paid, cards } = useEventData();
  const { rows: sent } = useCollection('messages', eventId);
  const [kind, setKind] = useState<MessageKind>('reminder');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [audience, setAudience] = useState<Audience>('balance');
  const lang = i18n.language === 'sw' ? 'sw' : 'en';
  const [body, setBody] = useState(TEMPLATES.reminder[lang]);
  const [msg, setMsg] = useState('');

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
        return true;
      })
      .map((c) => ({ c, s: byContact.get(c.id) ?? { pledged: 0, paid: 0 }, card: cards.find((k) => k.contactId === c.id) }));
  }, [contacts, pledges, paid, cards, audience]);

  const up = useUpgrade(event);
  const credits = channel === 'sms' ? event?.smsCredits ?? 0 : event?.whatsappCredits ?? 0;
  const fill = (r: (typeof recipients)[number]) =>
    fillTemplate(body, {
      name: r.c.name, event: event?.name ?? '', date: date(event?.date), pledged: r.s.pledged, paid: r.s.paid,
      link: r.card ? cardUrl(r.card.code) : '',
    }, channel);

  const needed = recipients.reduce((n, r) => n + messageCredits(channel, fill(r)), 0);
  const [busy, setBusy] = useState(false);

  async function queue() {
    if (needed > credits) { setMsg(`Not enough ${channel === 'sms' ? 'SMS' : 'WhatsApp'} credits: ${needed} needed, ${credits} left.`); return; }
    setBusy(true);
    try {
      const spent = await store.queueMessages(eventId, channel, kind, recipients.map((r) => ({ contactId: r.c.id, body: fill(r) })));
      // On Supabase, queue_messages writes the audit entry itself.
      if (MODE !== 'supabase') await audit(eventId, user!.uid, 'queue_messages', `${recipients.length} ${channel} ${kind}`);
      setMsg(`${recipients.length} messages queued (${spent} credits). They go out within a minute or two once the ${channel === 'sms' ? 'SMS' : 'WhatsApp'} provider keys are set in Super admin.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('nav.messages')} subtitle="Pledge requests, reminders and cards by SMS or WhatsApp. Each message uses prepaid credits: one per WhatsApp message, one per SMS part (160 characters)."
        actions={<Button variant="outlined" onClick={() => up.buySms()}>Buy SMS</Button>} />
      {up.dialog}
      {msg && <Alert severity="info" onClose={() => setMsg('')} sx={{ mb: 2 }}>{msg}</Alert>}
      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField select label="Message" value={kind} onChange={(e) => { const k = e.target.value as MessageKind; setKind(k); setBody(TEMPLATES[k][lang]); }}>
              <MenuItem value="pledge_request">Pledge request</MenuItem>
              <MenuItem value="reminder">Reminder</MenuItem>
              <MenuItem value="card">Invitation card</MenuItem>
              <MenuItem value="thank_you">Thank you</MenuItem>
              <MenuItem value="other">Custom</MenuItem>
            </TextField>
            <TextField select label="Send to" value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
              <MenuItem value="balance">People with a balance</MenuItem>
              <MenuItem value="no_pledge">People who have not pledged</MenuItem>
              <MenuItem value="cards">Everyone with a card</MenuItem>
              <MenuItem value="all">Everyone</MenuItem>
            </TextField>
            <ToggleButtonGroup exclusive size="small" value={channel} onChange={(_, v) => v && setChannel(v)}>
              <ToggleButton value="whatsapp">WhatsApp</ToggleButton>
              <ToggleButton value="sms">SMS</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          <TextField multiline minRows={3} label="Text" value={body} onChange={(e) => setBody(e.target.value)}
            helperText="Fills in: {name} {event} {date} {pledged} {paid} {balance} {link}" />
          {recipients[0] && (
            <Box sx={{ bgcolor: '#eef2f7', p: 2, borderRadius: 1 }}>
              <Typography variant="caption" color="text.secondary">Preview for {recipients[0].c.name}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{fill(recipients[0])}</Typography>
            </Box>
          )}
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <Button variant="contained" onClick={queue} disabled={busy || !recipients.length || !body.trim()}>Send to {recipients.length}</Button>
            <Typography variant="body2" color="text.secondary">
              Uses {needed} of {credits} {channel === 'sms' ? 'SMS' : 'WhatsApp'} credits
              {channel === 'sms' && recipients[0] && messageCredits('sms', fill(recipients[0])) > 1 ? ' (long messages count as several SMS)' : ''}
            </Typography>
          </Stack>
        </Stack>
      </Paper>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>Sent and queued</Typography>
      <DataTable
        rows={sent.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
        columns={[
          { key: 'd', label: 'Date', render: (m) => date(m.createdAt) },
          { key: 'to', label: 'To', render: (m) => contacts.find((c) => c.id === m.contactId)?.name ?? '—', text: (m) => contacts.find((c) => c.id === m.contactId)?.name ?? '' },
          { key: 'ch', label: 'Channel', render: (m) => (m.channel === 'sms' ? 'SMS' : 'WhatsApp') },
          { key: 'b', label: 'Text', render: (m) => m.body, text: (m) => m.body },
          { key: 's', label: 'Status', render: (m) => (m.status === 'failed' && m.error ? `failed: ${m.error}` : m.status) },
        ]}
      />
    </>
  );
}
