import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, limitsFor, planLimitError, planOf, planThatAllows, roomLeft, upgradeCost, validReference } from './plans';

describe('plans', () => {
  it('treats a missing plan as free', () => {
    expect(planOf({})).toBe('free');
    expect(planOf(null)).toBe('free');
    expect(planOf({ plan: 'plus' })).toBe('plus');
  });

  it('overrides default limits with saved ones', () => {
    expect(limitsFor('free', { contributors: 80 })).toEqual({ ...DEFAULT_LIMITS.free, contributors: 80 });
    expect(limitsFor('event')).toEqual(DEFAULT_LIMITS.event);
  });

  it('works out room left, unlimited as Infinity', () => {
    expect(roomLeft(50, 48)).toBe(2);
    expect(roomLeft(50, 60)).toBe(0);
    expect(roomLeft(null, 10_000)).toBe(Infinity);
  });

  it('finds the cheapest plan that lifts a gate', () => {
    const l = (p: 'free' | 'event' | 'plus') => DEFAULT_LIMITS[p];
    expect(planThatAllows('cards', 'free', l)).toBe('event');
    expect(planThatAllows('contributors', 'free', l, 1, 50)).toBe('event');
    expect(planThatAllows('contributors', 'free', l, 400, 0)).toBe('plus');
    expect(planThatAllows('committee', 'event', l, 1, 10)).toBe('plus');
    expect(planThatAllows('cards', 'plus', l)).toBeNull();
  });

  it('charges the difference on upgrade', () => {
    expect(upgradeCost(300_000, 600_000)).toBe(300_000);
    expect(upgradeCost(0, 300_000)).toBe(300_000);
    expect(upgradeCost(600_000, 300_000)).toBe(0);
  });

  it('reads plan refusals from the database', () => {
    expect(planLimitError(new Error('plan_limit:contributors'))).toBe('contributors');
    expect(planLimitError({ message: 'plan_limit:smsMatching', code: 'P0001' })).toBe('smsMatching');
    expect(planLimitError(new Error('duplicate key'))).toBeNull();
  });

  it('checks transaction references', () => {
    expect(validReference(' qwe123rty ')).toBe(true);
    expect(validReference('ab12')).toBe(false);
  });
});
