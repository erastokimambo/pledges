import { beforeEach, describe, expect, it } from 'vitest';
import { configureReporting, deviceOf, eventOf, ignored, report, setSignedIn, type ReportBody } from './errorReport';
import { refOf, responseError } from './errors';

describe('error reporting (like The Table)', () => {
  let sent: ReportBody[] = [];
  let now = 1_000_000;
  beforeEach(() => {
    sent = []; now += 60_000;
    setSignedIn(false);
    configureReporting({ send: (b) => { sent.push(b); return Promise.resolve(); }, native: false, now: () => now, typed: () => ({ phone: '0712000999' }) });
  });

  it('sends what the person saw, with the reference and what they were doing', () => {
    report({ kind: 'failed', message: 'Could not save', action: 'Save pledge', ref: 'K7Q2MX', status: 500 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'failed', message: 'Could not save', action: 'Save pledge', ref: 'K7Q2MX', status: 500, source: 'web', phone: '0712000999' });
    expect(sent[0].visitor).toMatch(/^[a-z0-9]+$/);
  });

  it('the same error twice within 5 seconds goes once', () => {
    report({ kind: 'failed', message: 'Same' });
    report({ kind: 'failed', message: 'Same' });
    now += 6000;
    report({ kind: 'failed', message: 'Same' });
    expect(sent).toHaveLength(2);
  });

  it('leaves out expected prompts and browser noise', () => {
    expect(ignored('Enter the 6-digit code')).toBe(true);
    expect(ignored('The page broke: window.ethereum is undefined')).toBe(true);
    expect(ignored('Script error.')).toBe(true);
    expect(ignored('')).toBe(true);
    expect(ignored('Could not save the pledge')).toBe(false);
    report({ kind: 'crash', message: 'ResizeObserver loop completed with undelivered notifications.' });
    expect(sent).toHaveLength(0);
  });

  it('never sends typed details once signed in', () => {
    setSignedIn(true);
    report({ kind: 'failed', message: 'Signed in failure' });
    expect(sent[0].phone).toBeUndefined();
  });

  it('marks the Android app and never throws when sending fails', () => {
    configureReporting({ native: true, send: () => Promise.reject(new Error('offline')) });
    expect(() => report({ kind: 'crash', message: 'boom on android' })).not.toThrow();
    configureReporting({ native: true, send: (b) => { sent.push(b); return Promise.resolve(); } });
    report({ kind: 'crash', message: 'boom again' });
    expect(sent[0]).toMatchObject({ source: 'android', device: 'Velaro Events app (Android)' });
  });

  it('short device labels and the event from the address', () => {
    expect(deviceOf('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Android · Chrome');
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe('iPhone · Safari');
    expect(eventOf('/e/abc123/pledges')).toBe('abc123');
    expect(eventOf('/events')).toBeNull();
  });

  it('keeps the server support reference from an Edge Function answer', async () => {
    const e = await responseError(new Response(JSON.stringify({ error: 'Server error', ref: 'ab12cd' }), { status: 500 }));
    expect(e.message).toBe('Server error');
    expect(refOf(e)).toBe('AB12CD');
    expect(refOf({ ref: 'not a ref!' })).toBeNull();
  });
});
