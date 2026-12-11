import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import QRCode from 'qrcode';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { shortCode } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import { downloadText, toCsv } from '../domain/csv';
import type { CardDoc, CardType, EventDoc } from '../domain/types';
import { cardCodeFrom, nativeScanner, publicOrigin, scanQr, shareLink } from '../native';

export const cardUrl = (code: string) => `${publicOrigin()}/c/${code}`;
const TYPES: [CardType, string, number][] = [['single', 'Single', 1], ['double', 'Double (plus one)', 2], ['family', 'Family', 4]];

import { Locked, useUpgrade } from '../components/Upgrade';
import { usePlan } from '../site/pricing';

export default function Cards() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, cards, contacts, contactById } = useEventData();
  const [bulk, setBulk] = useState<{ type: CardType; headcount: number; side: 'ours' | 'in_laws' } | null>(null);
  const [view, setView] = useState<CardDoc | null>(null);
  const [edit, setEdit] = useState<CardDoc | null>(null);
  const [note, setNote] = useState('');
  const { limits } = usePlan(event);
  const up = useUpgrade(event);

  const without = useMemo(() => contacts.filter((c) => !cards.some((k) => k.contactId === c.id)), [contacts, cards]);
  const seats = cards.reduce((s, c) => s + c.headcount, 0);

  async function createBulk() {
    await store.createMany('cards', without.map((c) => {
      const code = shortCode();
      return {
        id: code, code, eventId, contactId: c.id, type: bulk!.type, headcount: bulk!.headcount,
        side: c.group === 'in_laws' ? 'in_laws' as const : bulk!.side, rsvp: 'pending' as const, checkedIn: 0,
        guestName: c.name, eventName: event?.name, eventDate: event?.date, venue: event?.venue,
      };
    }));
    await audit(eventId, user!.uid, 'create_cards', `${without.length} cards`);
    setBulk(null);
  }

  // Android app: scan a guest's card QR to open it.
  async function scan() {
    const r = await scanQr();
    if (r.status === 'unsupported') { setNote('The scanner is getting ready on this phone. Try again in a moment.'); return; }
    if (r.status !== 'ok') return;
    const code = cardCodeFrom(r.value);
    const card = cards.find((c) => c.code === code);
    if (card) setView(card); else setNote(`No card with code ${code} in this event.`);
  }

  async function share(c: CardDoc) {
    const how = await shareLink({ title: 'Kadi ya mwaliko', text: 'Karibu! Kadi yako ya mwaliko:', url: cardUrl(c.code) });
    if (how === 'copied') setNote('Link copied.');
  }

  return (
    <>
      <PageHeader
        title={t('nav.cards')}
        subtitle={`${cards.length} cards · ${seats} seats in total`}
        actions={<>
          {nativeScanner && <Button variant="outlined" onClick={scan}>Scan card</Button>}
          <Button variant="outlined" onClick={() => downloadText('guest-list.csv', toCsv(cards.map((c) => ({ Name: contactById.get(c.contactId)?.name, Type: c.type, Headcount: c.headcount, Side: c.side, RSVP: c.rsvp, Link: cardUrl(c.code) }))))}>Export guest list</Button>
          <Button variant="contained" disabled={!without.length || !limits.cards} onClick={() => setBulk({ type: 'double', headcount: 2, side: 'ours' })}>Create cards ({without.length})</Button>
        </>}
      />
      {note && <Alert severity="info" onClose={() => setNote('')} sx={{ mb: 2 }}>{note}</Alert>}
      {!limits.cards && <Locked gate="cards" onUpgrade={() => up.upgrade('cards')} />}
      {up.dialog}
      <DataTable
        rows={cards}
        onRowClick={setView}
        columns={[
          { key: 'name', label: 'Guest', render: (c) => contactById.get(c.contactId)?.name ?? '—', text: (c) => contactById.get(c.contactId)?.name ?? '' },
          { key: 'type', label: 'Card', render: (c) => TYPES.find((x) => x[0] === c.type)?.[1] },
          { key: 'hc', label: 'Headcount', align: 'right', render: (c) => c.headcount },
          { key: 'side', label: 'Side', render: (c) => (c.side === 'in_laws' ? "In-laws' side" : 'Our side') },
          { key: 'rsvp', label: 'RSVP', render: (c) => ({ yes: 'Coming', no: 'Not coming', pending: 'Waiting' })[c.rsvp ?? 'pending'] },
          { key: 'in', label: 'Checked in', align: 'right', render: (c) => (c.checkedIn ? `${c.checkedIn} / ${c.headcount}` : '—') },
          { key: 'code', label: 'Code', render: (c) => <Box component="span" sx={{ fontFamily: 'monospace' }}>{c.code}</Box>, text: (c) => c.code },
          { key: 'edit', label: '', render: (c) => <Button size="small" onClick={(e) => { e.stopPropagation(); setEdit(c); }}>Edit</Button> },
        ]}
      />

      <Dialog open={!!bulk} onClose={() => setBulk(null)} fullWidth maxWidth="xs">
        <DialogTitle>Create cards for {without.length} contacts</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField select label="Card type" value={bulk?.type ?? 'double'} onChange={(e) => { const tp = TYPES.find((x) => x[0] === e.target.value)!; setBulk({ ...bulk!, type: tp[0], headcount: tp[2] }); }}>
              {TYPES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            <TextField label="People allowed per card" type="number" value={bulk?.headcount ?? 2} onChange={(e) => setBulk({ ...bulk!, headcount: Math.max(1, Number(e.target.value)) })} />
            <Typography variant="caption" color="text.secondary">Contacts in the in-laws' group are marked as the in-laws' side automatically. You can change any card afterwards.</Typography>
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setBulk(null)}>Cancel</Button><Button variant="contained" onClick={createBulk}>Create</Button></DialogActions>
      </Dialog>

      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>Edit card</DialogTitle>
        <DialogContent>
          {edit && <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField select label="Card type" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as CardType })}>
              {TYPES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            <TextField label="People allowed" type="number" value={edit.headcount} onChange={(e) => setEdit({ ...edit, headcount: Math.max(1, Number(e.target.value)) })} />
            <TextField select label="Side" value={edit.side ?? 'ours'} onChange={(e) => setEdit({ ...edit, side: e.target.value as 'ours' | 'in_laws' })}>
              <MenuItem value="ours">Our side</MenuItem><MenuItem value="in_laws">In-laws' side</MenuItem>
            </TextField>
          </Stack>}
        </DialogContent>
        <DialogActions>
          <Button color="error" sx={{ mr: 'auto' }} onClick={async () => { await store.remove('cards', edit!.id); setEdit(null); }}>Delete</Button>
          <Button onClick={() => setEdit(null)}>Cancel</Button>
          <Button variant="contained" onClick={async () => { await store.update('cards', edit!.id, { type: edit!.type, headcount: edit!.headcount, side: edit!.side }); setEdit(null); }}>Save</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!view} onClose={() => setView(null)} maxWidth="sm">
        <DialogContent>{view && event && <CardPreview card={view} event={event} guest={contactById.get(view.contactId)?.name ?? ''} />}</DialogContent>
        <DialogActions>
          <Button onClick={() => share(view!)}>Share</Button>
          <Button onClick={() => window.open(`https://wa.me/${contactById.get(view!.contactId)?.phone.replace('+', '')}?text=${encodeURIComponent(`Karibu! Kadi yako ya mwaliko: ${cardUrl(view!.code)}`)}`, '_blank')}>Send on WhatsApp</Button>
          <Button variant="contained" onClick={() => setView(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export function CardPreview({ card, event, guest }: { card: CardDoc; event: EventDoc; guest: string }) {
  const [qr, setQr] = useState('');
  useEffect(() => { QRCode.toDataURL(cardUrl(card.code), { margin: 1, width: 360, color: { dark: '#0b2349', light: '#ffffff' } }).then(setQr); }, [card.code]);
  return (
    <Paper sx={{ p: 4, width: { xs: '100%', sm: 380 }, textAlign: 'center', bgcolor: '#f6f2ea', borderColor: '#0b2349' }}>
      <Typography variant="overline" color="secondary">Kadi ya mwaliko · Invitation</Typography>
      <Typography variant="h5" sx={{ my: 1 }}>{event.name}</Typography>
      <Typography variant="body2" color="text.secondary">{date(event.date)} · {event.venue}</Typography>
      <Typography variant="h6" sx={{ mt: 3 }}>{guest}</Typography>
      <Typography variant="body2">{card.type === 'single' ? 'Mtu 1 · 1 person' : `Watu ${card.headcount} · ${card.headcount} people`}</Typography>
      {qr && <Box component="img" src={qr} alt="QR code" sx={{ width: 180, height: 180, mt: 2, bgcolor: '#fff', p: 1 }} />}
      <Typography variant="caption" sx={{ display: 'block', fontFamily: 'monospace', mt: 1 }}>{card.code}</Typography>
      {card.checkedIn > 0 && <Alert severity="info" sx={{ mt: 2 }}>{card.checkedIn} of {card.headcount} checked in</Alert>}
    </Paper>
  );
}
