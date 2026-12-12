import type { BudgetCategory, Channel, MessageKind, CollectionMap, CollectionName, ContactGroup } from '../domain/types';
import { newId, shortCode } from './repo';
import { makeCardCode } from '../domain/cardCode';

type DB = { [K in CollectionName]: CollectionMap[K][] };

export const DEMO_USER = { uid: 'demo-owner', email: 'demo@example.com', name: 'Demo Organiser', superAdmin: true, emailVerified: true, verified: true, phone: '' };

// A small sample wedding so every screen has something to show in demo mode.
export function seedDemo(db: DB): DB {
  const t = new Date().toISOString();
  const eventId = 'demo-wedding';
  db.events.push({
    id: eventId, name: 'Harusi ya Neema & Daudi', type: 'wedding', date: '2027-04-17', venue: 'Mlimani City Hall, Dar es Salaam',
    ownerId: DEMO_USER.uid, memberIds: [DEMO_USER.uid], status: 'active', plan: 'event', smsCredits: 500, whatsappCredits: 300, createdAt: t,
  });
  db.members.push({ id: newId(), eventId, userId: DEMO_USER.uid, email: DEMO_USER.email, name: DEMO_USER.name, role: 'owner', createdAt: t });

  const people: [string, string, ContactGroup, number, number][] = [
    ['John Mushi', '+255754123456', 'family', 500000, 500000],
    ['Asha Hamisi', '+255652111222', 'friends', 200000, 100000],
    ['Peter Mrema', '+255713456789', 'colleagues', 300000, 0],
    ['Mama Neema', '+255715222333', 'family', 1000000, 600000],
    ['Rehema Said', '+255688990011', 'church', 100000, 100000],
    ['Baraka Mollel', '+255767445566', 'friends', 150000, 0],
    ['Joyce Kimaro', '+255744332211', 'in_laws', 250000, 50000],
  ];
  let n = 0;
  for (const [name, phone, group, pledge, paid] of people) {
    // Payments spread over the last weeks so the weekly chart on Reports has a shape.
    const paidAt = new Date(Date.now() - (n++ * 11 + 2) * 86400000).toISOString();
    const contactId = newId();
    db.contacts.push({ id: contactId, eventId, name, phone, group, createdAt: t });
    const pledgeId = newId();
    db.pledges.push({ id: pledgeId, eventId, contactId, amount: pledge, pledgedOn: t.slice(0, 10), dueOn: '2027-03-31', createdAt: t });
    if (paid)
      db.payments.push({
        id: newId(), eventId, pledgeId, contactId, amount: paid, method: 'mpesa', reference: 'QK' + shortCode(),
        payerName: name.toUpperCase(), payerPhone: phone, receivedAt: paidAt, status: 'matched', source: 'manual', recordedBy: DEMO_USER.uid, createdAt: t,
      });
    const code = makeCardCode();
    db.cards.push({ id: code, guestName: name, eventName: 'Harusi ya Neema & Daudi', eventDate: '2027-04-17', venue: 'Mlimani City Hall, Dar es Salaam', eventId, contactId, type: group === 'family' ? 'family' : 'double', headcount: group === 'family' ? 4 : 2, code, side: group === 'in_laws' ? 'in_laws' : 'ours', rsvp: 'pending', checkedIn: 0, createdAt: t });
  }
  const budget: [BudgetCategory, string, string, number, number][] = [
    ['venue', 'Hall and chairs', 'Mlimani City', 3500000, 1500000],
    ['catering', '300 guests buffet', 'Mama Lishe Catering', 4500000, 1000000],
    ['decoration', 'Stage and flowers', 'Bloom Decor', 1200000, 400000],
    ['mc', 'MC for the night', 'MC Pilipili', 800000, 300000],
    ['photography', 'Photo and video', 'Lens Studio', 1000000, 0],
  ];
  for (const [category, description, vendor, agreedAmount, paidAmount] of budget)
    db.budgetItems.push({ id: newId(), eventId, category, description, vendor, agreedAmount, paidAmount, balanceDueOn: '2027-04-10', createdAt: t });
  seedVendorDetails(db);
  seedMeetings(db);
  return db;
}

/** Contact details for the sample vendors (also added once to demo data saved before vendor details existed). */
export function seedVendorDetails(db: DB): void {
  const details: Record<string, Partial<CollectionMap['budgetItems']>> = {
    'Mlimani City': { vendorContact: 'Grace Mushi', vendorPhone: '+255754880011', vendorWhatsapp: true, vendorLocation: 'Mlimani City, Dar es Salaam', vendorEmail: 'events@mlimanicity.example', vendorNotes: 'Deposit 40%, balance 7 days before.' },
    'Mama Lishe Catering': { vendorContact: 'Mama Zawadi', vendorPhone: '+255713440022', vendorWhatsapp: true, vendorLocation: 'Sinza, Dar es Salaam' },
    'Bloom Decor': { vendorContact: 'Rose Kweka', vendorPhone: '+255767330033', vendorWhatsapp: true, vendorLocation: 'Mikocheni, Dar es Salaam', vendorNotes: 'Lipa namba 5566778' },
    'MC Pilipili': { vendorContact: 'MC Pilipili', vendorPhone: '+255688220044', vendorWhatsapp: false, vendorLocation: 'Kinondoni, Dar es Salaam' },
    'Lens Studio': { vendorContact: 'Joseph Lema', vendorPhone: '+255744110055', vendorWhatsapp: true, vendorLocation: 'Masaki, Dar es Salaam', vendorEmail: 'hello@lensstudio.example' },
  };
  for (const b of db.budgetItems) if (b.vendor && details[b.vendor] && !b.vendorPhone) Object.assign(b, details[b.vendor]);
}

/** Sample committee meetings around today (held, cancelled, coming up, online and in person), so the calendar has something to show. */
export function seedMeetings(db: DB, eventId = 'demo-wedding'): void {
  const ownerId = db.members.find((m) => m.eventId === eventId && m.role === 'owner')?.id;
  const others = db.members.filter((m) => m.eventId === eventId && m.role !== 'owner').map((m) => m.id);
  const at = (days: number, hour: number, min = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, min, 0, 0); return d.toISOString(); };
  const day = (days: number) => at(days, 12).slice(0, 10);
  const t = new Date().toISOString();
  const base = { eventId, minutes: '', attendeeIds: [] as string[], actions: [], createdBy: DEMO_USER.uid, createdAt: t, videoUrl: '' };
  db.meetings.push(
    { ...base, id: newId(), title: 'Kikao cha kwanza', startsAt: at(-24, 18), place: 'Nyumbani kwa Mama Neema, Sinza', status: 'held',
      agenda: '1. Tarehe na ukumbi\n2. Bajeti ya awali\n3. Kamati na majukumu',
      minutes: 'Tumekubaliana tarehe 17 Apr 2027, Mlimani City. Bajeti ya awali TZS 12m. Mweka hazina atafungua akaunti ya harusi.',
      attendeeIds: [ownerId, ...others].filter(Boolean) as string[],
      actions: [{ id: newId(), text: 'Fungua akaunti ya M-Pesa ya harusi', ownerId, due: day(-17), done: true }] },
    { ...base, id: newId(), title: 'Kikao cha bajeti', startsAt: at(-10, 19), place: '', videoUrl: 'https://meet.google.com/abc-defg-hij', status: 'held',
      agenda: 'Kupitia bajeti ya ukumbi na chakula.',
      minutes: 'Ukumbi TZS 3.5m (malipo ya awali 1.5m). Chakula TZS 4.5m kwa wageni 300.',
      attendeeIds: [ownerId].filter(Boolean) as string[],
      actions: [
        { id: newId(), text: 'Kupata bei ya pili ya chakula', ownerId, due: day(3), done: false },
        { id: newId(), text: 'Kutuma ukumbusho kwa waliochangia nusu', due: day(5), done: false },
      ] },
    { ...base, id: newId(), title: 'Kikao na MC', startsAt: at(-4, 17, 30), place: 'Mlimani City café', status: 'cancelled', agenda: 'Ratiba ya sherehe.' },
    { ...base, id: newId(), title: 'Kikao cha kamati', startsAt: at(2, 19), place: '', videoUrl: 'https://meet.google.com/abc-defg-hij', status: 'scheduled',
      agenda: '1. Michango iliyopokelewa\n2. Kadi za mwaliko\n3. Usafiri wa wageni' },
    { ...base, id: newId(), title: 'Kikao na wapambaji', startsAt: at(6, 16), place: 'Bloom Decor, Mikocheni', status: 'scheduled', agenda: 'Rangi na maua ya jukwaa.' },
    { ...base, id: newId(), title: 'Mapitio ya bajeti', startsAt: at(9, 20), place: '', videoUrl: 'https://us02web.zoom.us/j/81234567890', status: 'scheduled', agenda: 'Kulinganisha bajeti na michango.' },
    { ...base, id: newId(), title: 'Kikao cha mwisho cha mwezi', startsAt: at(16, 18), place: 'Nyumbani kwa Mama Neema, Sinza', status: 'scheduled', agenda: 'Maandalizi ya kadi na ratiba.' },
    { ...base, id: newId(), title: 'Kikao cha maandalizi', startsAt: at(30, 18), place: 'Mlimani City Hall', videoUrl: 'https://meet.google.com/abc-defg-hij', status: 'scheduled', agenda: 'Kutembelea ukumbi.' },
  );
}

/** Sample sent messages and one SMS top-up, so Billing shows where credits went. */
export function seedMessages(db: DB, eventId = 'demo-wedding'): void {
  if (!db.events.some((e) => e.id === eventId) || db.messages.some((m) => m.eventId === eventId)) return;
  const people = db.contacts.filter((c) => c.eventId === eventId);
  const ago = (days: number, hour = 10) => { const d = new Date(); d.setDate(d.getDate() - days); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
  const add = (contactId: string, kind: MessageKind, channel: Channel, days: number, credits: number, status: 'sent' | 'queued' | 'failed' = 'sent') => {
    const at = ago(days);
    db.messages.push({ id: newId(), eventId, contactId, channel, kind, body: '', status, credits, createdAt: at, sentAt: status === 'sent' ? at : undefined });
  };
  people.forEach((c, i) => {
    add(c.id, 'pledge_request', 'sms', 21, 1);
    add(c.id, 'card', 'sms', 9, 1);
    add(c.id, 'card', 'whatsapp', 9, 1, 'queued');
    if (i % 2 === 0) add(c.id, 'reminder', 'sms', 3, i % 4 === 0 ? 2 : 1);
  });
  if (people[0]) { add(people[0].id, 'thank_you', 'sms', 1, 1); add(people[0].id, 'reminder', 'sms', 1, 1, 'failed'); }
  db.orders.push({ id: newId(), eventId, kind: 'sms', sms: 500, amount: 17_500, method: 'mpesa', payerPhone: '+255712000111', reference: 'QK7DEMO123', status: 'paid', createdAt: ago(25) } as DB['orders'][number]);
}
