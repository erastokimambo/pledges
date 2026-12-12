import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, Box, Button, Link, Paper, Stack, TextField, Typography } from '@mui/material';
import { store } from '../data';
import type { CardDoc, EventDoc } from '../domain/types';
import { CardPreview } from './Cards';

// Public page behind each card's short link and QR code. No sign-in.
// The card carries the guest's name and the event details, so nothing else is read.
export default function GuestCard() {
  const { code } = useParams();
  const [card, setCard] = useState<CardDoc | null | undefined>(undefined);
  const [forget, setForget] = useState<'no' | 'ask' | 'busy' | 'done' | 'failed'>('no');

  useEffect(() => {
    // Opening the page records that the guest saw their card (the committee sees it on the Cards page).
    (store.openCard ? store.openCard(code!) : store.findCardByCode(code!)).then(setCard).catch(() => setCard(null));
  }, [code]);

  if (card === undefined) return null;
  if (forget === 'done') return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 3 }}>
      <Stack spacing={1} sx={{ maxWidth: 420, textAlign: 'center' }}>
        <Typography variant="h6">Taarifa zako zimeondolewa · Your details were removed</Typography>
        <Typography variant="body2" color="text.secondary">
          Jina na namba yako vimeondolewa kwenye shughuli hii, na hutapokea ujumbe zaidi kutoka kwake.
          {' · '}Your name and number were removed from this event, and you will get no more messages from it.
        </Typography>
      </Stack>
    </Box>
  );
  if (!card) return <Box sx={{ p: 4, textAlign: 'center' }}><Typography>Kadi haikupatikana · Card not found.</Typography></Box>;

  const event = { id: card.eventId, name: card.eventName ?? '', date: card.eventDate ?? '', venue: card.venue ?? '', venueUrl: card.venueUrl } as EventDoc;

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Stack spacing={2} sx={{ alignItems: 'center' }}>
        <CardPreview card={card} event={event} guest={card.guestName ?? ''} />
        <Typography variant="body2">Utahudhuria? · Will you attend?</Typography>
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
          {(['yes', 'maybe', 'no'] as const).map((v) => (
            <Button key={v} variant={card.rsvp === v ? 'contained' : 'outlined'}
              onClick={async () => { await store.rsvp(card.code, v); setCard({ ...card, rsvp: v }); }}>
              {v === 'yes' ? 'Ndiyo · Yes' : v === 'maybe' ? 'Labda · Maybe' : 'Hapana · No'}
            </Button>
          ))}
        </Stack>
        {store.leaveWish && <Wishes code={card.code} />}
        {/* PDPA: a guest can have their details removed from this event, from their own private link. */}
        {store.forgetGuest && (forget === 'no' ? (
          <Link component="button" type="button" variant="caption" color="text.secondary" sx={{ pt: 2 }} onClick={() => setForget('ask')}>
            Ondoa taarifa zangu · Remove my details
          </Link>
        ) : (
          <Paper variant="outlined" sx={{ p: 2, maxWidth: 420 }}>
            <Stack spacing={1.5}>
              <Typography variant="body2">
                Jina lako, namba ya simu na ujumbe wako vitaondolewa kwenye shughuli hii, na hutapokea ujumbe zaidi. Kiasi ulichoahidi au kulipa kitabaki bila jina lako.
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Your name, phone number and messages will be removed from this event, and you will get no more messages. Any amount you pledged or paid stays, without your name.
              </Typography>
              {forget === 'failed' && <Alert severity="error">Imeshindikana, jaribu tena · That didn’t work, please try again.</Alert>}
              <Stack direction="row" sx={{ gap: 1, justifyContent: 'flex-end' }}>
                <Button onClick={() => setForget('no')} disabled={forget === 'busy'}>Ghairi · Cancel</Button>
                <Button color="error" variant="contained" disabled={forget === 'busy'} onClick={async () => {
                  setForget('busy');
                  try { setForget((await store.forgetGuest!(card.code)) ? 'done' : 'failed'); } catch { setForget('failed'); }
                }}>Ondoa · Remove</Button>
              </Stack>
            </Stack>
          </Paper>
        ))}
      </Stack>
    </Box>
  );
}

const WISH_MAX = 500;
const WISH_ERRORS: Record<string, string> = {
  event_archived: 'Shughuli hii imeshafungwa · This event is closed now.',
  too_many_wishes: 'Umeshatuma salamu 5, asante! · You have sent 5 wishes, thank you!',
  wish_too_long: 'Salamu ni ndefu mno · That wish is too long.',
  empty_wish: 'Andika salamu kwanza · Write a wish first.',
};

/** Guests leave a wish or message for the hosts; the committee sees it on the report. Bilingual like the rest of this page. */
function Wishes({ code }: { code: string }) {
  const [text, setText] = useState('');
  const [mine, setMine] = useState<{ id: string; body: string; createdAt: string }[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState('');
  useEffect(() => { store.cardWishes?.(code).then(setMine).catch(() => undefined); }, [code]);
  const left = WISH_MAX - text.trim().length;
  async function send() {
    if (state === 'busy' || !text.trim() || left < 0) return;
    setState('busy'); setError('');
    try {
      await store.leaveWish!(code, text);
      setText(''); setState('sent');
      setMine((await store.cardWishes?.(code)) ?? mine);
    } catch (e) {
      const key = Object.keys(WISH_ERRORS).find((k) => String((e as Error)?.message ?? '').includes(k));
      setError(key ? WISH_ERRORS[key] : 'Imeshindikana, jaribu tena · That didn’t work, please try again.');
      setState('idle');
    }
  }
  return (
    <Paper variant="outlined" sx={{ p: 2, width: { xs: '100%', sm: 380 } }}>
      <Stack spacing={1.5}>
        <Typography variant="subtitle2">Acha salamu kwa wenye shughuli · Leave a wish for the hosts</Typography>
        <TextField multiline minRows={3} value={text} onChange={(e) => { setText(e.target.value); if (state === 'sent') setState('idle'); }}
          placeholder="Hongera sana! · Congratulations!"
          error={left < 0 || !!error} helperText={error || `${left}`}
          slotProps={{ htmlInput: { 'aria-label': 'Salamu · Wish', 'aria-invalid': left < 0 || !!error || undefined } }}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} />
        {state === 'sent' && <Alert severity="success">Asante! Salamu zako zimetumwa · Thank you! Your wish was sent.</Alert>}
        <Button variant="contained" onClick={send} disabled={state === 'busy' || !text.trim() || left < 0} sx={{ alignSelf: 'flex-end', minHeight: 44 }}>
          {state === 'busy' ? 'Inatuma… · Sending…' : 'Tuma · Send'}
        </Button>
        {mine.length > 0 && (
          <Stack spacing={1}>
            <Typography variant="caption" color="text.secondary">Salamu zako · Your wishes</Typography>
            {mine.map((w) => (
              <Typography key={w.id} variant="body2" sx={{ whiteSpace: 'pre-wrap', borderLeft: 3, borderColor: 'divider', pl: 1.5 }}>{w.body}</Typography>
            ))}
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
