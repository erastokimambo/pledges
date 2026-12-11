// Strings for the event-day pages (check-in, meetings, thank-yous), in English and Swahili.
// Kept apart from i18n.ts so they can grow without clashing with other work there; i18n.ts merges them in.

export const en = {
  nav: { checkin: 'Check-in' },
  checkin: {
    title: 'Check-in',
    subtitle: 'Scan each guest card at the door. Works without signal and syncs when it returns.',
    inside: 'In', expected: 'Seats on cards', cardsUsed: '{{used}} of {{cards}} cards used',
    startCamera: 'Scan a card', stopCamera: 'Stop camera', cameraHint: 'Point the camera at the QR code on the card.',
    cameraError: "Couldn't open the camera. Allow camera access for this site, or type the code below.",
    noCamera: "This browser can't use the camera. Type the code printed under the QR instead.",
    codeLabel: 'Card code', find: 'Find',
    unknown: 'Not a card for this event', unknownBody: 'Code {{code}} is not on this guest list. Check the event, or ask the committee.',
    ok: 'Welcome', okBody: '{{type}} · {{inside}} of {{headcount}} already in',
    full: 'Card already used', fullBody: '{{inside}} of {{headcount}} people on this card are already in.',
    people: 'People coming in', admit: 'Check in {{n}}', admitAnyway: 'Let in anyway',
    single: 'Card for 1', many: 'Card for {{n}}',
    recent: 'Recent scans', recentEmpty: 'No one checked in on this phone yet.',
    undo: 'Undo', undone: 'Check-in taken back.', undoOffline: 'Undo needs signal. Try again when online.',
    online: 'Online', offline: 'Offline · {{n}} waiting', waiting: '{{n}} waiting to sync', synced: 'Synced', notSynced: 'Not synced yet',
    refused: 'Not saved: {{reason}}',
    noGuests: 'No cards yet. Create cards on the Cards page first, then open this page once with signal so the guest list is on this phone.',
    cachedNote: 'Using the guest list saved on this phone.',
  },
};

export const sw: typeof en = {
  nav: { checkin: 'Mapokezi' },
  checkin: {
    title: 'Mapokezi ya wageni',
    subtitle: 'Skani kadi ya kila mgeni mlangoni. Inafanya kazi bila mtandao na inasawazisha mtandao ukirudi.',
    inside: 'Wameingia', expected: 'Nafasi kwenye kadi', cardsUsed: 'Kadi {{used}} kati ya {{cards}} zimetumika',
    startCamera: 'Skani kadi', stopCamera: 'Zima kamera', cameraHint: 'Elekeza kamera kwenye QR iliyo kwenye kadi.',
    cameraError: 'Imeshindwa kufungua kamera. Ruhusu kamera kwa tovuti hii, au andika namba ya kadi hapa chini.',
    noCamera: 'Kivinjari hiki hakiwezi kutumia kamera. Andika namba iliyo chini ya QR badala yake.',
    codeLabel: 'Namba ya kadi', find: 'Tafuta',
    unknown: 'Si kadi ya shughuli hii', unknownBody: 'Namba {{code}} haipo kwenye orodha ya wageni. Hakikisha shughuli, au uliza kamati.',
    ok: 'Karibu', okBody: '{{type}} · {{inside}} kati ya {{headcount}} wameshaingia',
    full: 'Kadi imeshatumika', fullBody: 'Watu {{inside}} kati ya {{headcount}} wa kadi hii wameshaingia.',
    people: 'Wanaoingia sasa', admit: 'Ingiza {{n}}', admitAnyway: 'Ingiza hata hivyo',
    single: 'Kadi ya mtu 1', many: 'Kadi ya watu {{n}}',
    recent: 'Walioskaniwa karibuni', recentEmpty: 'Bado hakuna aliyeingizwa kwa simu hii.',
    undo: 'Rudisha', undone: 'Uingizaji umerudishwa.', undoOffline: 'Kurudisha kunahitaji mtandao. Jaribu tena ukiwa mtandaoni.',
    online: 'Mtandaoni', offline: 'Nje ya mtandao · {{n}} zinasubiri', waiting: '{{n}} zinasubiri kusawazishwa', synced: 'Imesawazishwa', notSynced: 'Bado haijasawazishwa',
    refused: 'Haikuhifadhiwa: {{reason}}',
    noGuests: 'Bado hakuna kadi. Tengeneza kadi kwenye ukurasa wa Kadi kwanza, kisha fungua ukurasa huu mara moja ukiwa na mtandao ili orodha ya wageni ihifadhiwe kwenye simu hii.',
    cachedNote: 'Inatumia orodha ya wageni iliyohifadhiwa kwenye simu hii.',
  },
};
