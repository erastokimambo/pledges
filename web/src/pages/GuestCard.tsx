import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Button, Stack, Typography } from '@mui/material';
import { store } from '../data';
import type { CardDoc, EventDoc } from '../domain/types';
import { CardPreview } from './Cards';

// Public page behind each card's short link and QR code. No sign-in.
// The card carries the guest's name and the event details, so nothing else is read.
export default function GuestCard() {
  const { code } = useParams();
  const [card, setCard] = useState<CardDoc | null | undefined>(undefined);

  useEffect(() => {
    store.findCardByCode(code!).then(setCard).catch(() => setCard(null));
  }, [code]);

  if (card === undefined) return null;
  if (!card) return <Box sx={{ p: 4, textAlign: 'center' }}><Typography>Kadi haikupatikana · Card not found.</Typography></Box>;

  const event = { id: card.eventId, name: card.eventName ?? '', date: card.eventDate ?? '', venue: card.venue ?? '' } as EventDoc;

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Stack spacing={2} sx={{ alignItems: 'center' }}>
        <CardPreview card={card} event={event} guest={card.guestName ?? ''} />
        <Typography variant="body2">Utahudhuria? · Will you attend?</Typography>
        <Stack direction="row" spacing={1}>
          {(['yes', 'no'] as const).map((v) => (
            <Button key={v} variant={card.rsvp === v ? 'contained' : 'outlined'}
              onClick={async () => { await store.rsvp(card.code, v); setCard({ ...card, rsvp: v }); }}>
              {v === 'yes' ? 'Ndiyo · Yes' : 'Hapana · No'}
            </Button>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}
