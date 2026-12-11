import { useMemo, useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import { TEMPLATES, fillTemplate } from '../domain/messages';
import { cardUrl } from './Cards';
import type { Channel, MessageKind } from '../domain/types';

type Audience = 'balance' | 'all' | 'no_pledge' | 'cards';
const KINDS: MessageKind[] = ['pledge_request', 'reminder', 'card', 'thank_you', 'other'];
const AUDIENCES: Audience[] = ['balance', 'no_pledge', 'cards', 'all'];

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

  const chName = t(`more.${channel}`);
  const credits = channel === 'sms' ? event?.smsCredits ?? 0 : event?.whatsappCredits ?? 0;
  const fill = (r: (typeof recipients)[number]) =>
    fillTemplate(body, {
      name: r.c.name, event: event?.name ?? '', date: date(event?.date), pledged: r.s.pledged, paid: r.s.paid,
      link: r.card ? cardUrl(r.card.code) : '',
    }, channel);

  async function queue() {
    if (recipients.length > credits) { setMsg(t('messages.notEnough', { channel: chName, needed: recipients.length, left: credits })); return; }
    await store.createMany('messages', recipients.map((r) => ({ eventId, contactId: r.c.id, channel, kind, body: fill(r), status: 'queued' as const })));
    await store.update('events', eventId, channel === 'sms' ? { smsCredits: credits - recipients.length } : { whatsappCredits: credits - recipients.length });
    await audit(eventId, user!.uid, 'queue_messages', `${recipients.length} ${channel} ${kind}`);
    setMsg(t('messages.queued', { count: recipients.length }));
  }

  return (
    <>
      <PageHeader title={t('nav.messages')} subtitle={t('messages.subtitle')} />
      {msg && <Alert severity="info" onClose={() => setMsg('')} sx={{ mb: 2 }}>{msg}</Alert>}
      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField select label={t('messages.message')} value={kind} onChange={(e) => { const k = e.target.value as MessageKind; setKind(k); setBody(TEMPLATES[k][lang]); }}>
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
          <TextField multiline minRows={3} label={t('messages.text')} value={body} onChange={(e) => setBody(e.target.value)}
            helperText={t('messages.fills')} />
          {recipients[0] && (
            <Box sx={{ bgcolor: '#eef2f7', p: 2, borderRadius: 1 }}>
              <Typography variant="caption" color="text.secondary">{t('messages.previewFor', { name: recipients[0].c.name })}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{fill(recipients[0])}</Typography>
            </Box>
          )}
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <Button variant="contained" onClick={queue} disabled={!recipients.length || !body.trim()}>{t('messages.send', { count: recipients.length })}</Button>
            <Typography variant="body2" color="text.secondary">{t('messages.creditsLeft', { count: credits, channel: chName })}</Typography>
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
          { key: 's', label: t('common.status'), render: (m) => t(`messages.statuses.${m.status}`, { defaultValue: m.status }) },
        ]}
      />
    </>
  );
}
