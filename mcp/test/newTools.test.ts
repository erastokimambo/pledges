// Tools for the newer app features: meetings, money in, vendor payments, catering, phone invites,
// thank-yous, billing and theme.
import { describe, expect, it } from 'vitest';
import { ADMIN, COMMITTEE, connect, OUTSIDER } from './helpers';

describe('meetings', () => {
  it('schedules in Tanzania time, records minutes and actions', async () => {
    const { call, store } = await connect(COMMITTEE);
    const m = (await call('add_meeting', { eventId: 'ev1', title: 'Kikao cha 1', startsAt: '2027-01-10T18:00', place: 'Ukumbi' })).data;
    expect(m.startsAt).toBe('2027-01-10T15:00:00.000Z');
    const u = await call('update_meeting', { eventId: 'ev1', meetingId: m.id, status: 'held', minutes: 'Tumekubaliana', actions: [{ text: 'Book MC', due: '2027-01-20' }] });
    expect(u.isError).toBe(false);
    const listed = (await call('list_meetings', { eventId: 'ev1' })).data;
    expect(listed.openActions).toHaveLength(1);
    expect(store.db.audit.some((a) => a.action === 'mcp:meeting')).toBe(true);
  });

  it('refuses meetings of other committees', async () => {
    const { call } = await connect(OUTSIDER);
    expect((await call('add_meeting', { eventId: 'ev1', title: 'x', startsAt: '2027-01-10T18:00' })).isError).toBe(true);
  });
});

describe('money', () => {
  it('records money in from the hosts', async () => {
    const { call } = await connect(COMMITTEE);
    await call('record_money_in', { eventId: 'ev1', amount: 2_000_000, source: 'hosts', fromName: 'Familia ya bwana harusi' });
    expect((await call('list_money_in', { eventId: 'ev1' })).data.totals).toEqual({ all: 2_000_000, hosts: 2_000_000, other: 0 });
  });

  it('pays a vendor and raises what is paid on the line', async () => {
    const { call, store } = await connect(COMMITTEE);
    const item = (await call('add_budget_item', { eventId: 'ev1', category: 'catering', description: 'Chakula', vendor: 'Mama Lishe', vendorPhone: '0754 222 333', pricePerPlate: 15_000, guests: 300 })).data;
    expect(item.agreedAmount).toBe(4_500_000);
    expect(item.vendorPhone).toBe('+255754222333');
    const r = (await call('pay_vendor', { eventId: 'ev1', itemId: item.id, amount: 1_000_000, source: 'hosts' })).data;
    expect(r.line).toMatchObject({ paid: 1_000_000, balance: 3_500_000, hostPaid: 1_000_000 });
    expect(store.db.vendorPayments).toHaveLength(1);
    await call('update_budget_item', { eventId: 'ev1', itemId: item.id, guests: 250 });
    expect(store.db.budgetItems[0].agreedAmount).toBe(3_750_000);
  });

  it('accepts the event\'s own budget items', async () => {
    const { call } = await connect(COMMITTEE);
    const r = await call('add_budget_item', { eventId: 'ev1', category: 'Usafiri wa wageni', description: 'Basi', agreedAmount: 500_000 });
    expect(r.isError).toBe(false);
  });
});

describe('committee by phone', () => {
  it('invites by mobile number with several roles and removes by member id', async () => {
    const { call, store } = await connect(COMMITTEE);
    const r = (await call('invite_member', { eventId: 'ev1', phone: '0713 444 555', name: 'Juma', role: 'treasurer', moreRoles: ['secretary'] })).data;
    expect(r.invited).toBe('+255713444555');
    const m = store.db.members.find((x) => x.phone === '+255713444555')!;
    expect(m).toMatchObject({ id: 'ev1_+255713444555', email: '', roles: ['treasurer', 'secretary'] });
    const listed = (await call('list_committee', { eventId: 'ev1' })).data;
    expect(listed.find((x: { memberId: string }) => x.memberId === m.id).roles).toEqual(['treasurer', 'secretary']);
    expect((await call('remove_member', { eventId: 'ev1', memberId: m.id })).isError).toBe(false);
  });
});

describe('event day and billing', () => {
  it('sets up thank-yous from the Swahili template', async () => {
    const { call, store } = await connect(COMMITTEE);
    await call('set_thank_yous', { eventId: 'ev1', sendHour: 9 });
    expect(store.db.thankYouPlans[0]).toMatchObject({ id: 'ev1', enabled: true, sendHour: 9, status: 'waiting' });
    expect(store.db.thankYouPlans[0].body).toMatch(/Asante sana/);
    expect((await call('get_thank_yous', { eventId: 'ev1' })).data.set).toBe(true);
  });

  it('check-in says plainly when the store cannot do it', async () => {
    const { call } = await connect(COMMITTEE);
    const r = await call('check_in_guest', { eventId: 'ev1', code: 'ABCD1234' });
    expect(r.isError).toBe(true);
  });

  it('shows billing with plan limits and credits', async () => {
    const { call } = await connect(COMMITTEE);
    const b = (await call('get_billing', { eventId: 'ev1' })).data;
    expect(b).toMatchObject({ plan: 'free', credits: { sms: 2, whatsapp: 0 }, used: { contributors: 3 } });
    expect(b.limits.contributors).toBe(50);
    expect(b.upgrades.map((u: { plan: string }) => u.plan)).toEqual(['event', 'plus']);
  });

  it('keeps order decisions for super admins', async () => {
    const { client } = await connect(COMMITTEE);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain('request_order');
    expect(names).not.toContain('admin_decide_order');
    const admin = await connect(ADMIN);
    expect((await admin.client.listTools()).tools.map((t) => t.name)).toContain('admin_decide_order');
  });

  it('saves the event theme', async () => {
    const { call, store } = await connect(COMMITTEE);
    await call('update_event', { eventId: 'ev1', theme: { name: 'Royal garden', colors: [{ name: 'Emerald', hex: '#0B4F3E' }], dressCode: 'Kitenge' } });
    expect(store.db.events[0].theme?.colors?.[0].hex).toBe('#0B4F3E');
  });
});
