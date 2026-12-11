import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Button, Stack, Typography } from '@mui/material';
import { store } from '../data';
import type { CardDoc, EventDoc } from '../domain/types';
import { CardPreview } from './Cards';

// Public page behind each card's short link and QR code. No sign-in.
// In Firestore mode this reads through the API (see server/), which returns only this card.
export default function GuestCard() {
  const { code } = useParams();
  const [card, setCard] = useState<CardDoc | null | undefined>(undefined);
  const [event, setEvent] = useState<EventDoc | null>(null);
  const [guest, setGuest] = useState('');

  useEffect(() => {
    (async () => {
      const c = await store.findCardByCode(code!);
      setCard(c);
      if (c) {
        setEvent(await store.get('events', c.eventId));
        setGuest((await store.get('contacts', c.contactId))?.name ?? '');
      }
    })().catch(() => setCard(null));
  }, [code]);

  if (card === undefined) return null;
  if (!card || !event) return <Box sx={{ p: 4, textAlign: 'center' }}><Typography>Kadi haikupatikana · Card not found.</Typography></Box>;

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Stack spacing={2} sx={{ alignItems: 'center' }}>
        <CardPreview card={card} event={event} guest={guest} />
        <Typography variant="body2">Utahudhuria? · Will you attend?</Typography>
        <Stack direction="row" spacing={1}>
          {(['yes', 'no'] as const).map((v) => (
            <Button key={v} variant={card.rsvp === v ? 'contained' : 'outlined'}
              onClick={async () => { await store.update('cards', card.id, { rsvp: v }); setCard({ ...card, rsvp: v }); }}>
              {v === 'yes' ? 'Ndiyo · Yes' : 'Hapana · No'}
            </Button>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}
