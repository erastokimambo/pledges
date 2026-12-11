import { useMemo, useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import { tzs } from '../domain/money';
import { cardUrl } from './Cards';
import type { Channel, MessageKind } from '../domain/types';

const TEMPLATES: Record<MessageKind, { sw: string; en: string }> = {
  pledge_request: {
    sw: 'Habari {name}, unakaribishwa kuchangia {event}, tarehe {date}. Tafadhali tujulishe ahadi yako. Asante!',
    en: 'Hello {name}, you are invited to contribute to {event} on {date}. Please let us know your pledge. Thank you!',
  },
  reminder: {
    sw: 'Habari {name}, tunakukumbusha ahadi yako ya {event}: uliahidi {pledged}, umeshalipa {paid}, salio ni {balance}. Asante!',
    en: 'Hello {name}, a reminder for {event}: pledged {pledged}, paid {paid}, balance {balance}. Thank you!',
  },
  card: { sw: 'Habari {name}, karibu {event}! Hii ni kadi yako ya mwaliko: {link}', en: 'Welcome {name}! Your invitation card for {event}: {link}' },
  thank_you: { sw: 'Asante sana {name} kwa mchango wako wa {paid} kwa {event}. Mungu akubariki!', en: 'Thank you {name} for your contribution of {paid} to {event}.' },
  other: { sw: '', en: '' },
};

type Audience = 'balance' | 'all' | 'no_pledge' | 'cards';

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

  const credits = channel === 'sms' ? event?.smsCredits ?? 0 : event?.whatsappCredits ?? 0;
  const fill = (r: (typeof recipients)[number]) =>
    body
      .replaceAll('{name}', r.c.name.split(' ')[0])
      .replaceAll('{event}', event?.name ?? '')
      .replaceAll('{date}', date(event?.date))
      .replaceAll('{pledged}', tzs(r.s.pledged))
      .replaceAll('{paid}', tzs(r.s.paid))
      .replaceAll('{balance}', tzs(Math.max(0, r.s.pledged - r.s.paid)))
      .replaceAll('{link}', r.card ? cardUrl(r.card.code) : '') + (channel === 'sms' ? ' STOP kujiondoa' : '');

  async function queue() {
    if (recipients.length > credits) { setMsg(`Not enough ${channel === 'sms' ? 'SMS' : 'WhatsApp'} credits: ${recipients.length} needed, ${credits} left.`); return; }
    await store.createMany('messages', recipients.map((r) => ({ eventId, contactId: r.c.id, channel, kind, body: fill(r), status: 'queued' as const })));
    await store.update('events', eventId, channel === 'sms' ? { smsCredits: credits - recipients.length } : { whatsappCredits: credits - recipients.length });
    await audit(eventId, user!.uid, 'queue_messages', `${recipients.length} ${channel} ${kind}`);
    setMsg(`${recipients.length} messages queued. They go out once the SMS/WhatsApp provider keys are set in Super admin.`);
  }

  return (
    <>
      <PageHeader title={t('nav.messages')} subtitle="Pledge requests, reminders and cards by SMS or WhatsApp. Each message uses one prepaid credit." />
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
            <Button variant="contained" onClick={queue} disabled={!recipients.length || !body.trim()}>Send to {recipients.length}</Button>
            <Typography variant="body2" color="text.secondary">{credits} {channel === 'sms' ? 'SMS' : 'WhatsApp'} credits left</Typography>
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
          { key: 's', label: 'Status', render: (m) => m.status },
        ]}
      />
    </>
  );
}
