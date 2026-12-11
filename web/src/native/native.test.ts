import { describe, expect, it } from 'vitest';
import { cardCodeFrom, scanQr } from './scanner';
import { isNative } from './platform';
import { phoneContactsMode } from './contacts';

describe('native helpers on the website', () => {
  it('reads the card code from a scanned card link', () => {
    expect(cardCodeFrom('https://pledges-8xs.pages.dev/c/AB12cd')).toBe('AB12cd');
    expect(cardCodeFrom(' XY99 ')).toBe('XY99');
  });
  it('reports the scanner as unsupported outside the app', async () => {
    expect(await scanQr()).toEqual({ status: 'unsupported' });
  });
  it('is not native and has no phone contacts in tests', () => {
    expect(isNative).toBe(false);
    expect(phoneContactsMode).toBeNull();
  });
});
