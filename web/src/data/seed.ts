import type { BudgetCategory, CollectionMap, CollectionName, ContactGroup } from '../domain/types';
import { newId, shortCode } from './repo';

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
  for (const [name, phone, group, pledge, paid] of people) {
    const contactId = newId();
    db.contacts.push({ id: contactId, eventId, name, phone, group, createdAt: t });
    const pledgeId = newId();
    db.pledges.push({ id: pledgeId, eventId, contactId, amount: pledge, pledgedOn: t.slice(0, 10), dueOn: '2027-03-31', createdAt: t });
    if (paid)
      db.payments.push({
        id: newId(), eventId, pledgeId, contactId, amount: paid, method: 'mpesa', reference: 'QK' + shortCode(),
        payerName: name.toUpperCase(), payerPhone: phone, receivedAt: t, status: 'matched', source: 'manual', recordedBy: DEMO_USER.uid, createdAt: t,
      });
    const code = shortCode();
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
  return db;
}
