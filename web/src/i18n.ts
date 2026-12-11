import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// English is the default while building; switch DEFAULT_LANG to 'sw' at launch.
// Swahili wording should be reviewed by the client before launch.
export const DEFAULT_LANG = (import.meta.env.VITE_DEFAULT_LANG as string) || 'en';

const en = {
  app: 'Pledges',
  nav: { dashboard: 'Dashboard', contacts: 'Contacts', pledges: 'Pledges', payments: 'Payments', budget: 'Budget', cards: 'Cards', messages: 'Messages', reports: 'Reports', committee: 'Committee', events: 'My events', admin: 'Super admin' },
  common: { add: 'Add', save: 'Save', cancel: 'Cancel', delete: 'Delete', edit: 'Edit', import: 'Import', export: 'Export', search: 'Search', name: 'Name', phone: 'Phone', amount: 'Amount', status: 'Status', date: 'Date', total: 'Total', signOut: 'Sign out', confirm: 'Confirm', close: 'Close', undo: 'Undo' },
  totals: { pledged: 'Pledged', collected: 'Collected', outstanding: 'Outstanding', budget: 'Budget', spent: 'Paid to vendors', gap: 'Collected vs budget', unallocated: 'Not yet matched' },
  status: { pledged: 'Pledged', part_paid: 'Part paid', paid: 'Paid', overpaid: 'Overpaid', matched: 'Matched', review: 'Review', unmatched: 'Unmatched' },
  groups: { family: 'Family', friends: 'Friends', colleagues: 'Colleagues', church: 'Church', in_laws: "In-laws' side", other: 'Other' },
};

const sw: typeof en = {
  app: 'Michango',
  nav: { dashboard: 'Muhtasari', contacts: 'Wachangiaji', pledges: 'Ahadi', payments: 'Malipo', budget: 'Bajeti', cards: 'Kadi', messages: 'Ujumbe', reports: 'Ripoti', committee: 'Kamati', events: 'Matukio yangu', admin: 'Msimamizi mkuu' },
  common: { add: 'Ongeza', save: 'Hifadhi', cancel: 'Ghairi', delete: 'Futa', edit: 'Hariri', import: 'Ingiza', export: 'Hamisha', search: 'Tafuta', name: 'Jina', phone: 'Simu', amount: 'Kiasi', status: 'Hali', date: 'Tarehe', total: 'Jumla', signOut: 'Toka', confirm: 'Thibitisha', close: 'Funga', undo: 'Rudisha' },
  totals: { pledged: 'Ahadi', collected: 'Zilizokusanywa', outstanding: 'Zinazodaiwa', budget: 'Bajeti', spent: 'Zilizolipwa kwa watoa huduma', gap: 'Makusanyo dhidi ya bajeti', unallocated: 'Hazijalinganishwa' },
  status: { pledged: 'Ameahidi', part_paid: 'Amelipa sehemu', paid: 'Amelipa', overpaid: 'Amezidisha', matched: 'Imelinganishwa', review: 'Kagua', unmatched: 'Haijalinganishwa' },
  groups: { family: 'Familia', friends: 'Marafiki', colleagues: 'Wafanyakazi wenzangu', church: 'Kanisa', in_laws: 'Upande wa wakwe', other: 'Wengine' },
};

let saved: string | null = null;
try { saved = localStorage.getItem('epp-lang'); } catch { /* ignore */ }

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, sw: { translation: sw } },
  lng: saved ?? DEFAULT_LANG,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export function setLang(l: 'en' | 'sw') {
  i18n.changeLanguage(l);
  try { localStorage.setItem('epp-lang', l); } catch { /* ignore */ }
}

export default i18n;
