import { describe, expect, it } from 'vitest';
import { archiveDue, archiveDueOn, canManage, mapsLink, todayTz } from './lifecycle';

describe('archiveDueOn', () => {
  it('is 3 months after the event date', () => {
    expect(archiveDueOn('2026-01-10')).toBe('2026-04-10');
    expect(archiveDueOn('2026-10-15')).toBe('2027-01-15');
  });
  it('clamps to the end of a short month, like Postgres', () => {
    expect(archiveDueOn('2026-11-30')).toBe('2027-02-28');
    expect(archiveDueOn('2027-11-30')).toBe('2028-02-29');
  });
  it('is null without a date', () => {
    expect(archiveDueOn('')).toBeNull();
    expect(archiveDueOn(undefined)).toBeNull();
  });
});

describe('archiveDue', () => {
  const ev = { status: 'active' as const, date: '2026-01-10' };
  it('only from the due day on, and only while active', () => {
    expect(archiveDue(ev, '2026-04-09')).toBe(false);
    expect(archiveDue(ev, '2026-04-10')).toBe(true);
    expect(archiveDue({ ...ev, status: 'closed' }, '2026-06-01')).toBe(false);
  });
  it('uses Tanzania time for today', () => {
    expect(todayTz(new Date('2026-04-09T22:00:00Z'))).toBe('2026-04-10');
  });
});

describe('canManage', () => {
  const e = { id: 'e1', ownerId: 'own' };
  const members = [
    { eventId: 'e1', userId: 'mgr', role: 'member' as const, roles: ['treasurer', 'manager'] },
    { eventId: 'e1', userId: 'mem', role: 'treasurer' as const, roles: ['treasurer'] },
  ];
  it('owner, managers and super admins; not plain members', () => {
    expect(canManage(e, members, { uid: 'own' })).toBe(true);
    expect(canManage(e, members, { uid: 'mgr' })).toBe(true);
    expect(canManage(e, members, { uid: 'boss', superAdmin: true })).toBe(true);
    expect(canManage(e, members, { uid: 'mem' })).toBe(false);
    expect(canManage(e, members, null)).toBe(false);
  });
});

describe('mapsLink', () => {
  it('keeps https links and upgrades http', () => {
    expect(mapsLink('https://maps.app.goo.gl/abc123')).toBe('https://maps.app.goo.gl/abc123');
    expect(mapsLink('http://maps.google.com/?q=x')).toBe('https://maps.google.com/?q=x');
  });
  it('turns coordinates into a Google Maps link', () => {
    expect(mapsLink('-6.8161, 39.2803')).toBe('https://www.google.com/maps/search/?api=1&query=-6.8161,39.2803');
    expect(mapsLink('-6.8161 39.2803')).toBe('https://www.google.com/maps/search/?api=1&query=-6.8161,39.2803');
    expect(mapsLink('-96.1, 39')).toBeNull();
  });
  it('searches a place name', () => {
    expect(mapsLink('Diamond Jubilee Hall, Dar es Salaam')).toBe('https://www.google.com/maps/search/?api=1&query=Diamond%20Jubilee%20Hall%2C%20Dar%20es%20Salaam');
  });
  it('refuses other schemes and is empty for nothing', () => {
    expect(mapsLink('javascript:alert(1)')).toBeNull();
    expect(mapsLink('   ')).toBe('');
  });
});
