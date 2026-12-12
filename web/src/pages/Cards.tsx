import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import QRCode from 'qrcode';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { formatCardCode, makeCardCode } from '../domain/cardCode';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import { downloadText, toCsv } from '../domain/csv';
import type { CardDoc, CardType, EventDoc } from '../domain/types';
import { useFeedback } from '../components/feedback';
import { copyKeys } from '../components/actions';
import { cardCodeFrom, nativeScanner, publicOrigin, scanQr, shareLink } from '../native';
import { textCardLink } from '../domain/links';

export const cardUrl = (code: string) => `${publicOrigin()}/c/${code}`;
/** Card link for SMS/WhatsApp text: the short domain when VITE_SHORT_URL is set (fewer SMS parts). */
export const cardTextUrl = (code: string) => textCardLink(code, publicOrigin(), import.meta.env.VITE_SHORT_URL);
const TYPES: [CardType, number][] = [['single', 1], ['double', 2], ['family', 4]];

import { Locked, useUpgrade } from '../components/Upgrade';
import { usePlan } from '../site/pricing';

export default function Cards() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, cards, contacts, contactById } = useEventData();
  const [bulk, setBulk] = useState<{ type: CardType; headcount: number; side: 'ours' | 'in_laws' } | null>(null);
  const [view, setView] = useState<CardDoc | null>(null);
  const [edit, setEdit] = useState<CardDoc | null>(null);
  const fb = useFeedback();
  const setNote = (text: string) => fb.toast({ kind: 'info', text });
  const { limits } = usePlan(event);
  const up = useUpgrade(event);

  const without = useMemo(() => contacts.filter((c) => !cards.some((k) => k.contactId === c.id)), [contacts, cards]);
  const seats = cards.reduce((s, c) => s + c.headcount, 0);

  async function createBulk() {
    await store.createMany('cards', without.map((c) => {
      const code = makeCardCode();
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
    if (r.status === 'unsupported') { setNote(t('cards.scanPreparing')); return; }
    if (r.status !== 'ok') return;
    const code = cardCodeFrom(r.value);
    const card = cards.find((c) => c.code === code);
    if (card) setView(card); else setNote(t('cards.scanNotFound', { code }));
  }

  async function share(c: CardDoc) {
    const how = await shareLink({ title: 'Kadi ya mwaliko', text: 'Karibu! Kadi yako ya mwaliko:', url: cardUrl(c.code) });
    if (how === 'copied') fb.toast({ kind: 'success', text: t('cards.linkCopied') });
    if (how === 'failed') fb.toast({ kind: 'warning', text: t('ui.copyFailed', { keys: copyKeys() }) });
  }

  return (
    <>
      <PageHeader
        title={t('nav.cards')}
        subtitle={t('cards.subtitle', { cards: cards.length, seats })}
        actions={<>
          {nativeScanner && <Button variant="outlined" onClick={scan}>{t('cards.scan')}</Button>}
          <Button variant="outlined" onClick={() => downloadText('guest-list.csv', toCsv(cards.map((c) => ({ [t('common.name')]: contactById.get(c.contactId)?.name, [t('more.type')]: t(`cards.types.${c.type}`), [t('cards.headcount')]: c.headcount, [t('cards.side')]: t(`cards.sides.${c.side ?? 'ours'}`), [t('cards.rsvp')]: t(`cards.rsvps.${c.rsvp ?? 'pending'}`), Link: cardUrl(c.code) }))))}>{t('cards.exportGuests')}</Button>
          <Button variant="contained" disabled={!without.length || !limits.cards} onClick={() => setBulk({ type: 'double', headcount: 2, side: 'ours' })}>{t('cards.create', { count: without.length })}</Button>
        </>}
      />
      {!limits.cards && <Locked gate="cards" onUpgrade={() => up.upgrade('cards')} />}
      {up.dialog}
      <DataTable
        rows={cards}
        onRowClick={setView}
        columns={[
          { key: 'name', label: t('cards.guest'), render: (c) => contactById.get(c.contactId)?.name ?? '—', text: (c) => contactById.get(c.contactId)?.name ?? '' },
          { key: 'type', label: t('cards.card'), render: (c) => t(`cards.types.${c.type}`) },
          { key: 'hc', label: t('cards.headcount'), align: 'right', render: (c) => c.headcount },
          { key: 'side', label: t('cards.side'), render: (c) => t(`cards.sides.${c.side === 'in_laws' ? 'in_laws' : 'ours'}`) },
          { key: 'rsvp', label: t('cards.rsvp'), render: (c) => t(`cards.rsvps.${c.rsvp ?? 'pending'}`) },
          { key: 'in', label: t('reports.checkedIn'), align: 'right', render: (c) => (c.checkedIn ? `${c.checkedIn} / ${c.headcount}` : '—') },
          { key: 'code', label: t('cards.code'), render: (c) => <Box component="span" sx={{ fontFamily: 'monospace' }}>{formatCardCode(c.code)}</Box>, text: (c) => c.code + ' ' + formatCardCode(c.code) },
          { key: 'edit', label: '', render: (c) => <Button size="small" onClick={(e) => { e.stopPropagation(); setEdit(c); }}>{t('common.edit')}</Button> },
        ]}
      />

      <Dialog open={!!bulk} onClose={() => setBulk(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('cards.bulkTitle', { count: without.length })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField select label={t('cards.cardType')} value={bulk?.type ?? 'double'} onChange={(e) => { const tp = TYPES.find((x) => x[0] === e.target.value)!; setBulk({ ...bulk!, type: tp[0], headcount: tp[1] }); }}>
              {TYPES.map(([v]) => <MenuItem key={v} value={v}>{t(`cards.types.${v}`)}</MenuItem>)}
            </TextField>
            <TextField label={t('cards.perCard')} type="number" value={bulk?.headcount ?? 2} onChange={(e) => setBulk({ ...bulk!, headcount: Math.max(1, Number(e.target.value)) })} />
            <Typography variant="caption" color="text.secondary">{t('cards.inLawsNote')}</Typography>
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setBulk(null)}>{t('common.cancel')}</Button><Button variant="contained" onClick={createBulk}>{t('more.create')}</Button></DialogActions>
      </Dialog>

      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('cards.edit')}</DialogTitle>
        <DialogContent>
          {edit && <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField select label={t('cards.cardType')} value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as CardType })}>
              {TYPES.map(([v]) => <MenuItem key={v} value={v}>{t(`cards.types.${v}`)}</MenuItem>)}
            </TextField>
            <TextField label={t('cards.allowed')} type="number" value={edit.headcount} onChange={(e) => setEdit({ ...edit, headcount: Math.max(1, Number(e.target.value)) })} />
            <TextField select label={t('cards.side')} value={edit.side ?? 'ours'} onChange={(e) => setEdit({ ...edit, side: e.target.value as 'ours' | 'in_laws' })}>
              <MenuItem value="ours">{t('cards.sides.ours')}</MenuItem><MenuItem value="in_laws">{t('cards.sides.in_laws')}</MenuItem>
            </TextField>
          </Stack>}
        </DialogContent>
        <DialogActions>
          <Button color="error" sx={{ mr: 'auto' }} onClick={async () => { await store.remove('cards', edit!.id); setEdit(null); }}>{t('common.delete')}</Button>
          <Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={async () => { await store.update('cards', edit!.id, { type: edit!.type, headcount: edit!.headcount, side: edit!.side }); setEdit(null); }}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!view} onClose={() => setView(null)} maxWidth="sm">
        <DialogContent>{view && event && <CardPreview card={view} event={event} guest={contactById.get(view.contactId)?.name ?? ''} />}</DialogContent>
        <DialogActions>
          <Button onClick={() => share(view!)}>{t('more.share')}</Button>
          <Button onClick={() => window.open(`https://wa.me/${contactById.get(view!.contactId)?.phone.replace('+', '')}?text=${encodeURIComponent(`Karibu! Kadi yako ya mwaliko: ${cardTextUrl(view!.code)}`)}`, '_blank')}>{t('cards.sendWhatsapp')}</Button>
          <Button variant="contained" onClick={() => setView(null)}>{t('common.close')}</Button>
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
      <Typography variant="caption" sx={{ display: 'block', fontFamily: 'monospace', mt: 1, letterSpacing: '0.1em' }}>{formatCardCode(card.code)}</Typography>
      {card.checkedIn > 0 && <Alert severity="info" sx={{ mt: 2 }}>Wameingia {card.checkedIn} kati ya {card.headcount} · {card.checkedIn} of {card.headcount} checked in</Alert>}
    </Paper>
  );
}
