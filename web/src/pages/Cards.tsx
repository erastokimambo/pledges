import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Paper, Stack, TextField, Tooltip, Typography } from '@mui/material';
import SmsOutlined from '@mui/icons-material/SmsOutlined';
import WhatsApp from '@mui/icons-material/WhatsApp';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import PaletteOutlined from '@mui/icons-material/PaletteOutlined';
import DirectionsOutlined from '@mui/icons-material/DirectionsOutlined';
import { useSearchParams } from 'react-router-dom';
import { useCollection } from '../data/hooks';
import { MODE } from '../data';
import { CONTACT_GROUPS } from '../domain/types';
import { TEMPLATES, fillTemplate, messageCredits, NotEnoughCredits } from '../domain/messages';
import { FILTER_KEYS, RSVPS, deliveryByContact, filterCards, rsvpOf, wasSent, type GuestFilter, type Sent } from '../domain/guests';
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
/** "8 Dec": the year is clear from the event. */
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const TYPES: [CardType, number][] = [['single', 1], ['double', 2], ['family', 4]];

import { CAN_PAY, Locked, useUpgrade } from '../components/Upgrade';
import { cardDesignPrice, tzs, usePlan } from '../site/pricing';

export default function Cards() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, cards, contacts, contactById } = useEventData();
  const [bulk, setBulk] = useState<{ type: CardType; headcount: number; side: 'ours' | 'in_laws' } | null>(null);
  const [view, setView] = useState<CardDoc | null>(null);
  const [edit, setEdit] = useState<CardDoc | null>(null);
  const fb = useFeedback();
  const setNote = (text: string) => fb.toast({ kind: 'info', text });
  const { limits, pricing } = usePlan(event);
  const up = useUpgrade(event);
  // The latest card design order, so the offer turns into its status once asked for.
  const orders = useCollection('orders', CAN_PAY ? eventId : undefined).rows;
  const design = orders.filter((o) => o.kind === 'design').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const without = useMemo(() => contacts.filter((c) => !cards.some((k) => k.contactId === c.id)), [contacts, cards]);
  const seats = cards.reduce((s, c) => s + c.headcount, 0);
  const lang = i18n.language === 'sw' ? 'sw' : 'en';
  const { rows: messages } = useCollection('messages', eventId);
  const delivery = useMemo(() => deliveryByContact(messages, cards), [messages, cards]);

  // Filters live in the URL, so the dashboard's "See list" links open a filtered list (?rsvp=pending).
  const [params, setParams] = useSearchParams();
  const filter: GuestFilter = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])) as GuestFilter;
  const setFilter = (k: (typeof FILTER_KEYS)[number], v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };
  const filtering = FILTER_KEYS.some((k) => params.get(k));
  const clearFilters = () => { const next = new URLSearchParams(params); FILTER_KEYS.forEach((k) => next.delete(k)); setParams(next, { replace: true }); };
  const shown = useMemo(() => filterCards(cards, filter, contactById, delivery), [cards, JSON.stringify(filter), contactById, delivery]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Sent" is one picker over three URL keys: sent (either channel), sms, whatsapp.
  const sentValue = filter.sent ? `any_${filter.sent}` : filter.sms ? `sms_${filter.sms}` : filter.whatsapp ? `whatsapp_${filter.whatsapp}` : '';
  const setSent = (v: string) => {
    const next = new URLSearchParams(params);
    (['sent', 'sms', 'whatsapp'] as const).forEach((k) => next.delete(k));
    if (v) { const [k, yn] = v.split('_'); next.set(k === 'any' ? 'sent' : k, yn); }
    setParams(next, { replace: true });
  };

  // Card messages: the platform's SMS (credits) or WhatsApp from the organiser's own phone.
  const cardText = (c: CardDoc, channel: 'sms' | 'whatsapp') => fillTemplate(TEMPLATES.card[lang], {
    name: contactById.get(c.contactId)?.name ?? c.guestName ?? '', event: event?.name ?? '', date: date(event?.date), pledged: 0, paid: 0, link: cardTextUrl(c.code),
  }, channel);
  const notBySms = shown.filter((c) => !wasSent(delivery.get(c.contactId)?.sms) && !contactById.get(c.contactId)?.optedOut && contactById.get(c.contactId)?.phone);
  async function sendSms(list: CardDoc[]) {
    if (!list.length || !fb.online()) return;
    const needed = list.reduce((n, c) => n + messageCredits('sms', cardText(c, 'sms')), 0);
    const left = event?.smsCredits ?? 0;
    if (needed > left) { fb.toast({ kind: 'warning', text: t('messages.notEnough', { channel: 'SMS', needed, left }) }); return; }
    if (list.length > 1 && !(await fb.confirm({ title: t('guests.sendAllTitle', { count: list.length }), body: t('guests.sendAllBody', { needed, left }), confirmLabel: t('guests.sendAllConfirm', { count: list.length }) }))) return;
    try {
      const spent = await store.queueMessages(eventId, 'sms', 'card', list.map((c) => ({ contactId: c.contactId, body: cardText(c, 'sms') })));
      if (MODE !== 'supabase') await audit(eventId, user!.uid, 'queue_messages', `${list.length} sms card`);
      fb.toast({ kind: 'success', text: t('guests.smsQueued', { count: list.length, spent }) });
    } catch (e) {
      if (e instanceof NotEnoughCredits) fb.toast({ kind: 'warning', text: t('messages.notEnough', { channel: 'SMS', needed: e.needed, left: e.left }) });
      else fb.fail(e, t('guests.sendSms'));
    }
  }
  async function sendWhatsapp(c: CardDoc) {
    const phone = contactById.get(c.contactId)?.phone;
    if (!phone) return;
    window.open(`https://wa.me/${phone.replace('+', '')}?text=${encodeURIComponent(cardText(c, 'whatsapp'))}`, '_blank', 'noopener');
    // We can't see WhatsApp from here: opening the chat with the card counts as sent from the organiser's phone.
    await store.update('cards', c.id, { whatsappSharedAt: new Date().toISOString() });
  }
  const sentChip = (s: Sent | undefined, label: string) => (
    <Box component="span" title={s ? t('guests.sentTimes', { count: s.times }) : undefined}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 0.75, py: 0.125, borderRadius: 1, fontSize: 12, whiteSpace: 'nowrap', mr: 0.5,
        bgcolor: !s ? 'var(--pl-muted-bg)' : s.status === 'failed' ? 'var(--pl-bad-bg)' : s.status === 'sent' ? 'var(--pl-good-bg)' : 'var(--pl-warn-bg)',
        color: !s ? 'var(--pl-muted)' : s.status === 'failed' ? 'var(--pl-bad)' : s.status === 'sent' ? 'var(--pl-good)' : 'var(--pl-warn)' }}>
      {label} {!s ? t('guests.notYet') : s.status === 'sent' ? `✓ ${shortDate(s.at)}` : t(`messages.statuses.${s.status}`)}{s && s.times > 1 ? ` ×${s.times}` : ''}
    </Box>
  );

  async function createBulk() {
    await store.createMany('cards', without.map((c) => {
      const code = makeCardCode();
      return {
        id: code, code, eventId, contactId: c.id, type: bulk!.type, headcount: bulk!.headcount,
        side: c.group === 'in_laws' ? 'in_laws' as const : bulk!.side, rsvp: 'pending' as const, checkedIn: 0,
        guestName: c.name, eventName: event?.name, eventDate: event?.date, venue: event?.venue, venueUrl: event?.venueUrl || undefined,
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
          <Button variant="outlined" onClick={() => downloadText('guest-list.csv', toCsv(cards.map((c) => ({ [t('common.name')]: contactById.get(c.contactId)?.name, [t('more.type')]: t(`cards.types.${c.type}`), [t('cards.headcount')]: c.headcount, [t('cards.side')]: t(`cards.sides.${c.side ?? 'ours'}`), [t('cards.rsvp')]: t(`cards.rsvps.${rsvpOf(c)}`), [t('guests.opened')]: c.openedAt ? date(c.openedAt) : '', [t('guests.smsCol')]: delivery.get(c.contactId)?.sms?.status === 'sent' ? date(delivery.get(c.contactId)!.sms!.at) : '', [t('guests.whatsappCol')]: delivery.get(c.contactId)?.whatsapp ? date(delivery.get(c.contactId)!.whatsapp!.at) : '', [t('reports.checkedIn')]: c.checkedIn, Link: cardUrl(c.code) }))))}>{t('cards.exportGuests')}</Button>
          <Button variant="outlined" startIcon={<SmsOutlined />} disabled={!notBySms.length} onClick={() => sendSms(notBySms)}>{t('guests.sendAll', { count: notBySms.length })}</Button>
          <Button variant="contained" disabled={!without.length || !limits.cards} onClick={() => setBulk({ type: 'double', headcount: 2, side: 'ours' })}>{t('cards.create', { count: without.length })}</Button>
        </>}
      />
      {!limits.cards && <Locked gate="cards" onUpgrade={() => up.upgrade('cards')} />}
      {limits.cards && CAN_PAY && <DesignOffer status={design?.status} reference={design?.reference} price={tzs(cardDesignPrice(pricing))} onAsk={up.designCard} />}
      {up.dialog}
      {cards.length > 0 && (
        <Stack direction="row" sx={{ gap: 1, mb: 1.5, flexWrap: 'wrap', alignItems: 'center', '& .MuiTextField-root': { width: { xs: 'calc(50% - 4px)', sm: 180 } } }}>
          <TextField select fullWidth={false} size="small" label={t('more.group')} value={filter.group ?? ''} onChange={(e) => setFilter('group', e.target.value)}>
            <MenuItem value="">{t('guests.all')}</MenuItem>
            {CONTACT_GROUPS.map((g) => <MenuItem key={g} value={g}>{t(`groups.${g}`)}</MenuItem>)}
          </TextField>
          <TextField select fullWidth={false} size="small" label={t('cards.rsvp')} value={filter.rsvp ?? ''} onChange={(e) => setFilter('rsvp', e.target.value)}>
            <MenuItem value="">{t('guests.all')}</MenuItem>
            {RSVPS.map((r) => <MenuItem key={r} value={r}>{t(`cards.rsvps.${r}`)}</MenuItem>)}
          </TextField>
          <TextField select fullWidth={false} size="small" label={t('guests.opened')} value={filter.opened ?? ''} onChange={(e) => setFilter('opened', e.target.value)}>
            <MenuItem value="">{t('guests.all')}</MenuItem>
            <MenuItem value="yes">{t('guests.openedYes')}</MenuItem><MenuItem value="no">{t('guests.openedNo')}</MenuItem>
          </TextField>
          <TextField select fullWidth={false} size="small" label={t('guests.sent')} value={sentValue} onChange={(e) => setSent(e.target.value)}>
            <MenuItem value="">{t('guests.all')}</MenuItem>
            {(['any_yes', 'any_no', 'sms_yes', 'sms_no', 'whatsapp_yes', 'whatsapp_no'] as const).map((v) => <MenuItem key={v} value={v}>{t(`guests.sentFilter.${v}`)}</MenuItem>)}
          </TextField>
          <TextField select fullWidth={false} size="small" label={t('guests.arrived')} value={filter.arrived ?? ''} onChange={(e) => setFilter('arrived', e.target.value)}>
            <MenuItem value="">{t('guests.all')}</MenuItem>
            <MenuItem value="yes">{t('guests.arrivedYes')}</MenuItem><MenuItem value="no">{t('guests.arrivedNo')}</MenuItem>
          </TextField>
          {filtering && <Button size="small" onClick={clearFilters}>{t('guests.clear')}</Button>}
          {filtering && <Typography variant="caption" color="text.secondary">{t('guests.showing', { n: shown.length, of: cards.length })}</Typography>}
        </Stack>
      )}
      <DataTable
        rows={shown}
        onRowClick={setView}
        columns={[
          { key: 'name', label: t('cards.guest'), render: (c) => contactById.get(c.contactId)?.name ?? '—', text: (c) => contactById.get(c.contactId)?.name ?? '' },
          { key: 'type', label: t('cards.card'), render: (c) => t(`cards.types.${c.type}`) },
          { key: 'hc', label: t('cards.headcount'), align: 'right', render: (c) => c.headcount },
          { key: 'side', label: t('cards.side'), render: (c) => t(`cards.sides.${c.side === 'in_laws' ? 'in_laws' : 'ours'}`) },
          { key: 'rsvp', label: t('cards.rsvp'), render: (c) => t(`cards.rsvps.${rsvpOf(c)}`) },
          { key: 'opened', label: t('guests.opened'), render: (c) => (c.openedAt ? <Tooltip title={t('guests.openedTimes', { count: c.openCount ?? 1 })}><span>{shortDate(c.openedAt)}</span></Tooltip> : '—'), sort: (c) => c.openedAt ?? '' },
          { key: 'sent', label: t('guests.sent'), render: (c) => <>{sentChip(delivery.get(c.contactId)?.sms, 'SMS')}{sentChip(delivery.get(c.contactId)?.whatsapp, 'WhatsApp')}</>, sort: (c) => (delivery.get(c.contactId)?.sms ? 1 : 0) + (delivery.get(c.contactId)?.whatsapp ? 1 : 0) },
          { key: 'in', label: t('reports.checkedIn'), align: 'right', render: (c) => (c.checkedIn ? `${c.checkedIn} / ${c.headcount}` : '—') },
          { key: 'code', label: t('cards.code'), render: (c) => <Box component="span" sx={{ fontFamily: 'monospace' }}>{formatCardCode(c.code)}</Box>, text: (c) => c.code + ' ' + formatCardCode(c.code) },
          { key: 'act', label: '', noSort: true, render: (c) => {
            const k = contactById.get(c.contactId);
            const stop = (e: React.MouseEvent) => e.stopPropagation();
            return (
              <Stack direction="row" sx={{ gap: 0.25, alignItems: 'center' }} onClick={stop}>
                <Tooltip title={t('guests.open')}><IconButton size="small" aria-label={t('guests.openFor', { name: k?.name ?? '' })} onClick={() => setView(c)}><VisibilityOutlined fontSize="small" /></IconButton></Tooltip>
                <Tooltip title={k?.optedOut ? t('guests.optedOut') : t('guests.sendSms')}><span><IconButton size="small" aria-label={t('guests.smsFor', { name: k?.name ?? '' })} disabled={!k?.phone || k?.optedOut} onClick={() => sendSms([c])}><SmsOutlined fontSize="small" /></IconButton></span></Tooltip>
                <Tooltip title={t('guests.sendWhatsapp')}><span><IconButton size="small" aria-label={t('guests.whatsappFor', { name: k?.name ?? '' })} disabled={!k?.phone} onClick={() => sendWhatsapp(c)} sx={{ color: 'var(--pl-wa)' }}><WhatsApp fontSize="small" /></IconButton></span></Tooltip>
                <Button size="small" onClick={() => setEdit(c)}>{t('common.edit')}</Button>
              </Stack>
            );
          } },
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
          <Button onClick={() => sendWhatsapp(view!)}>{t('cards.sendWhatsapp')}</Button>
          <Button variant="contained" onClick={() => setView(null)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

/** Card design for a fee: the offer, or where the committee's request has got to. */
function DesignOffer({ status, reference, price, onAsk }: { status?: 'pending' | 'paid' | 'rejected'; reference?: string; price: string; onAsk: () => void }) {
  const { t } = useTranslation();
  const asked = status === 'pending' || status === 'paid';
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 3, display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
      <Box sx={{ width: 40, height: 40, borderRadius: '50%', display: 'grid', placeItems: 'center', flexShrink: 0, bgcolor: 'var(--pl-gold-bg)', color: 'var(--pl-gold)' }}>
        <PaletteOutlined fontSize="small" />
      </Box>
      <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
        <Typography variant="subtitle2">{status === 'paid' ? t('design.paidTitle') : status === 'pending' ? t('design.pendingTitle') : t('design.offerTitle')}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ textWrap: 'pretty' }}>
          {status === 'paid' ? t('design.paidBody') : status === 'pending' ? t('design.pendingBody', { reference }) : t('design.offerBody', { price })}
        </Typography>
      </Box>
      {!asked && <Button variant="outlined" onClick={onAsk}>{t('design.ask')}</Button>}
    </Paper>
  );
}

export function CardPreview({ card, event, guest }: { card: CardDoc; event: EventDoc; guest: string }) {
  const [qr, setQr] = useState('');
  // Only https links are ever saved (the database checks), so this is safe to open.
  const venueUrl = [event.venueUrl, card.venueUrl].find((u) => u && /^https:\/\//.test(u));
  useEffect(() => { QRCode.toDataURL(cardUrl(card.code), { margin: 1, width: 360, color: { dark: '#0b2349', light: '#ffffff' } }).then(setQr); }, [card.code]);
  return (
    // The card is paper-coloured in dark mode too: it is what guests see and print.
    <Paper data-mui-color-scheme="light" sx={{ p: 4, width: { xs: '100%', sm: 380 }, textAlign: 'center', bgcolor: '#f6f2ea', borderColor: '#0b2349' }}>
      <Typography variant="overline" color="secondary">Kadi ya mwaliko · Invitation</Typography>
      <Typography variant="h5" sx={{ my: 1 }}>{event.name}</Typography>
      <Typography variant="body2" color="text.secondary">{date(event.date)} · {event.venue}</Typography>
      <Typography variant="h6" sx={{ mt: 3 }}>{guest}</Typography>
      <Typography variant="body2">{card.type === 'single' ? 'Mtu 1 · 1 person' : `Watu ${card.headcount} · ${card.headcount} people`}</Typography>
      {qr && <Box component="img" src={qr} alt="QR code" sx={{ width: 180, height: 180, mt: 2, bgcolor: '#fff', p: 1 }} />}
      {/* At the door the usher scans the QR, or finds the guest by name or by this number (Check-in page). */}
      <Box sx={{ mt: 1.5 }}>
        <Typography variant="overline" sx={{ display: 'block', lineHeight: 1.6, color: '#0b2349', opacity: 0.75 }}>Namba ya kadi · Card number</Typography>
        <Typography component="p" aria-label={`Card number ${card.code.split('').join(' ')}`}
          sx={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 24, fontWeight: 700, letterSpacing: '0.14em', color: '#0b2349', fontVariantNumeric: 'tabular-nums' }}>
          {formatCardCode(card.code)}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textWrap: 'pretty' }}>
          Mlangoni: onyesha QR, au taja jina lako au namba hii · At the door: show the QR, or give your name or this number
        </Typography>
      </Box>
      {venueUrl && (
        <Button href={venueUrl} target="_blank" rel="noopener noreferrer" variant="outlined" startIcon={<DirectionsOutlined />}
          sx={{ mt: 2, minHeight: 44, borderColor: '#0b2349', color: '#0b2349', displayPrint: 'none' }}>
          Njia · Directions
        </Button>
      )}
      {card.checkedIn > 0 && <Alert severity="info" sx={{ mt: 2 }}>Wameingia {card.checkedIn} kati ya {card.headcount} · {card.checkedIn} of {card.headcount} checked in</Alert>}
    </Paper>
  );
}
