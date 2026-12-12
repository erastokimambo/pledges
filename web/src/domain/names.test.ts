import { describe, expect, it } from 'vitest';
import { joinName, nameFields, splitName, SIGNUP_STEPS } from './names';

describe('names', () => {
  it('splits a full name at the first space', () => {
    expect(splitName('  Neema   Daudi Mushi ')).toEqual({ first: 'Neema', last: 'Daudi Mushi' });
    expect(splitName('Neema')).toEqual({ first: 'Neema', last: '' });
    expect(splitName('')).toEqual({ first: '', last: '' });
  });
  it('joins first and last name', () => {
    expect(joinName(' Neema ', ' Mushi')).toBe('Neema Mushi');
    expect(joinName('Neema', '')).toBe('Neema');
  });
  it('stores first, last and the full name', () => {
    expect(nameFields('Neema', 'Mushi')).toEqual({ name: 'Neema Mushi', first_name: 'Neema', last_name: 'Mushi' });
    expect(nameFields('Neema Mushi')).toEqual({ name: 'Neema Mushi', first_name: 'Neema', last_name: 'Mushi' });
    expect(nameFields('Mary Ann', 'Mushi')).toEqual({ name: 'Mary Ann Mushi', first_name: 'Mary Ann', last_name: 'Mushi' });
  });
  it('asks the number, the code, then first name, last name and email', () => {
    expect(SIGNUP_STEPS).toEqual(['number', 'code', 'first', 'last', 'email']);
  });
});
