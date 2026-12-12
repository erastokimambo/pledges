import { isNative } from './platform';
import type { ParsedFile } from '../domain/csv';

// Contact Picker API (Android Chrome). Not in the TS DOM types yet.
type PickerContact = { name?: string[]; tel?: string[] };
type Picker = { select: (p: string[], o: { multiple: boolean }) => Promise<PickerContact[]> };
const webPicker = (navigator as unknown as { contacts?: Picker }).contacts;

/** 'all' = the Android app reads the whole address book; 'pick' = Chrome's picker; null = not available. */
export const phoneContactsMode: 'all' | 'pick' | null = isNative ? 'all' : webPicker ? 'pick' : null;

/**
 * Contacts from the phone as a Name/Phone table, the same shape a vCard import gives,
 * so they go through the usual preview, duplicate check and undo.
 * Returns null when the person refused permission or cancelled.
 */
export async function readPhoneContacts(): Promise<ParsedFile | null> {
  if (isNative) {
    const { Contacts } = await import('@capacitor-community/contacts');
    const perm = await Contacts.requestPermissions();
    if (perm.contacts !== 'granted') return null;
    const { contacts } = await Contacts.getContacts({ projection: { name: true, phones: true } });
    const rows: Record<string, string>[] = [];
    for (const c of contacts) {
      const name = c.name?.display ?? [c.name?.given, c.name?.family].filter(Boolean).join(' ');
      // One row per number: someone saved with two lines shows up twice; the duplicate check keeps it tidy.
      for (const p of c.phones ?? []) if (name && p.number) rows.push({ Name: name, Phone: p.number });
    }
    return { headers: ['Name', 'Phone'], rows };
  }
  if (webPicker) {
    const picked = await webPicker.select(['name', 'tel'], { multiple: true });
    const rows = picked.filter((p) => p.name?.[0] && p.tel?.[0]).map((p) => ({ Name: p.name![0], Phone: p.tel![0] }));
    return rows.length ? { headers: ['Name', 'Phone'], rows } : null;
  }
  return null;
}
