import { describe, expect, it } from 'vitest';
import { AUTO_TEMPLATES } from './autoMessages';
import { textCardLink } from './links';
import { fillTemplate, messageCredits, RSVP_REMINDER, TEMPLATES } from './messages';

describe('textCardLink', () => {
  it('uses the full site address when no short domain is set', () => {
    expect(textCardLink('ABCD2345', 'https://pledges-8xs.pages.dev')).toBe('https://pledges-8xs.pages.dev/c/ABCD2345');
    expect(textCardLink('ABCD2345', 'https://pledges-8xs.pages.dev/', '  ')).toBe('https://pledges-8xs.pages.dev/c/ABCD2345');
  });
  it('uses the short domain as written', () => {
    expect(textCardLink('ABCD2345', 'https://pledges-8xs.pages.dev', 'michango.co.tz/')).toBe('michango.co.tz/c/ABCD2345');
    expect(textCardLink('ABCD2345', 'https://x.dev', 'https://michango.co.tz')).toBe('https://michango.co.tz/c/ABCD2345');
  });
  it('keeps every default SMS to one part (160 characters), even with the long site address', () => {
    const v = { name: 'Mwanaidi Juma', event: 'Harusi ya Juma na Neema', date: '20 Dec 2026', pledged: 1500000, paid: 500000, link: textCardLink('ABCD2345', 'https://pledges-8xs.pages.dev') };
    const bodies = [RSVP_REMINDER.sw, RSVP_REMINDER.en, ...[...Object.values(TEMPLATES), ...Object.values(AUTO_TEMPLATES)].flatMap((t) => [t.sw, t.en])]
      .filter(Boolean).map((b) => b.replaceAll('{amount}', 'TZS 500,000'));
    for (const b of bodies) expect(messageCredits('sms', fillTemplate(b, v, 'sms')), b).toBe(1);
  });
});
