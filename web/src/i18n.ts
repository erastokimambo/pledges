import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as eventDay from './locales/eventDay';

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
  auth: {
    tagline: 'Pledges, payments, cards and budgets for your event.',
    byPhone: 'Phone', byEmail: 'Email',
    signin: 'Sign in', signup: 'Create an account', reset: 'Reset your password',
    name: 'Your name', email: 'Email', password: 'Password', passwordHint: 'At least 8 characters',
    sendReset: 'Send reset link', resetSent: 'If that email has an account, a reset link is on its way.',
    forgot: 'Forgot password?', back: 'Back to sign in',
    demoNote: 'Firebase is not set up here, so this runs on sample data kept in your browser.', openDemo: 'Open the demo',
    phone: 'Mobile number', phoneHint: 'Like 0754 123 456', sendCode: 'Text me a code',
    phoneTitle: 'Sign in or create an account',
    phoneNote: 'Enter your mobile number. We text you a 6-digit code, no password needed. New here? This creates your account.',
    or: 'or', useEmail: 'Use email instead', usePhone: 'Use mobile number instead',
    codeTitle: 'Enter the code', codeSent: 'We texted a 6-digit code to {{phone}}.', codeLabel: '6-digit code',
    verify: 'Sign in', resend: 'Send a new code', resendIn: 'Send a new code in {{s}} s', changeNumber: 'Change number',
    nameTitle: 'What should we call you?', nameNote: 'Your committee sees this name.', continue: 'Continue',
    errors: {
      'invalid-credential': 'Email or password is not correct.',
      'email-already-in-use': 'An account with this email already exists. Sign in instead.',
      'weak-password': 'Use a password of at least 8 characters.',
      'invalid-email': 'That email address does not look right.',
      'too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
      other: 'Something went wrong. Please try again.',
    },
    otpErrors: {
      bad_phone: "That mobile number doesn't look right. Type it like 0754 123 456.",
      wait: 'Please wait {{s}} seconds before asking for another code.',
      too_many_sends: "That's a lot of codes for one number. Try again in an hour, or use your email.",
      send_failed: "The text didn't go out. Check the number, or use your email instead.",
      bad_code: 'Enter the 6-digit code we texted you.',
      wrong_code: "That code isn't right.",
      expired: 'That code has expired. Send a new one.',
      too_many_tries: 'Too many wrong codes. Send a new one.',
      too_many_requests: 'Too many attempts. Wait a while and try again.',
      signin_failed: "Your code is right, but we couldn't finish signing you in. Tap Sign in again in a moment.",
      network: "Couldn't reach Pledges. Check your connection and try again.",
      server: 'Something went wrong. Please try again.',
    },
    verifyTitle: 'Check your email',
    verifyBody: 'We sent a link to <b>{{email}}</b>. Open it to confirm your email, then come back and reload this page.',
    verifySentAgain: 'Sent again. Check spam too.', verifyDone: "I've confirmed it", verifyResend: 'Send again',
    home: 'Back to the Michango home page',
  },
};

const sw: typeof en = {
  app: 'Michango',
  nav: { dashboard: 'Muhtasari', contacts: 'Wachangiaji', pledges: 'Ahadi', payments: 'Malipo', budget: 'Bajeti', cards: 'Kadi', messages: 'Ujumbe', reports: 'Ripoti', committee: 'Kamati', events: 'Shughuli zangu', admin: 'Msimamizi mkuu' },
  common: { add: 'Ongeza', save: 'Hifadhi', cancel: 'Ghairi', delete: 'Futa', edit: 'Badilisha', import: 'Ingiza', export: 'Pakua', search: 'Tafuta', name: 'Jina', phone: 'Namba ya simu', amount: 'Kiasi', status: 'Hali', date: 'Tarehe', total: 'Jumla', signOut: 'Ondoka', confirm: 'Thibitisha', close: 'Funga', undo: 'Rudisha' },
  totals: { pledged: 'Ahadi', collected: 'Makusanyo', outstanding: 'Salio la ahadi', budget: 'Bajeti', spent: 'Malipo kwa watoa huduma', gap: 'Makusanyo dhidi ya bajeti', unallocated: 'Bado hazijatambuliwa' },
  status: { pledged: 'Ameahidi', part_paid: 'Amelipa sehemu', paid: 'Amelipa', overpaid: 'Amelipa zaidi', matched: 'Imetambuliwa', review: 'Inahitaji uhakiki', unmatched: 'Haijatambuliwa' },
  groups: { family: 'Familia', friends: 'Marafiki', colleagues: 'Wafanyakazi wenza', church: 'Kanisa', in_laws: 'Upande wa wakwe', other: 'Wengine' },
  auth: {
    tagline: 'Ahadi, malipo, kadi na bajeti za shughuli yako.',
    byPhone: 'Simu', byEmail: 'Barua pepe',
    signin: 'Ingia', signup: 'Fungua akaunti', reset: 'Badilisha nenosiri',
    name: 'Jina lako', email: 'Barua pepe', password: 'Nenosiri', passwordHint: 'Angalau herufi 8',
    sendReset: 'Tuma kiungo cha kubadilisha', resetSent: 'Kama barua pepe hiyo ina akaunti, kiungo cha kubadilisha kinakuja.',
    forgot: 'Umesahau nenosiri?', back: 'Rudi kuingia',
    demoNote: 'Firebase haijawekwa hapa, kwa hiyo hii inatumia data ya mfano iliyohifadhiwa kwenye kivinjari chako.', openDemo: 'Fungua mfano',
    phone: 'Namba ya simu', phoneHint: 'Mfano 0754 123 456', sendCode: 'Nitumie namba ya uthibitisho',
    phoneTitle: 'Ingia au fungua akaunti',
    phoneNote: 'Weka namba yako ya simu. Tutakutumia SMS yenye tarakimu 6, hakuna nenosiri. Mgeni? Hii itakufungulia akaunti.',
    or: 'au', useEmail: 'Tumia barua pepe badala yake', usePhone: 'Tumia namba ya simu badala yake',
    codeTitle: 'Weka namba ya uthibitisho', codeSent: 'Tumetuma tarakimu 6 kwa {{phone}}.', codeLabel: 'Tarakimu 6',
    verify: 'Ingia', resend: 'Tuma namba mpya', resendIn: 'Tuma tena baada ya sekunde {{s}}', changeNumber: 'Badilisha namba',
    nameTitle: 'Tukuiteje?', nameNote: 'Kamati yako itaona jina hili.', continue: 'Endelea',
    errors: {
      'invalid-credential': 'Barua pepe au nenosiri si sahihi.',
      'email-already-in-use': 'Tayari kuna akaunti yenye barua pepe hii. Ingia badala yake.',
      'weak-password': 'Tumia nenosiri lenye angalau herufi 8.',
      'invalid-email': 'Barua pepe hiyo haionekani sahihi.',
      'too-many-requests': 'Majaribio mengi mno. Subiri dakika chache kisha ujaribu tena.',
      other: 'Kuna tatizo. Tafadhali jaribu tena.',
    },
    otpErrors: {
      bad_phone: 'Namba hiyo ya simu haionekani sahihi. Iandike kama 0754 123 456.',
      wait: 'Tafadhali subiri sekunde {{s}} kabla ya kuomba namba nyingine.',
      too_many_sends: 'Namba nyingi mno kwa simu moja. Jaribu tena baada ya saa moja, au tumia barua pepe.',
      send_failed: 'SMS haikutumwa. Hakikisha namba, au tumia barua pepe.',
      bad_code: 'Weka tarakimu 6 tulizokutumia kwa SMS.',
      wrong_code: 'Namba hiyo si sahihi.',
      expired: 'Muda wa namba hiyo umeisha. Omba mpya.',
      too_many_tries: 'Umekosea mara nyingi mno. Omba namba mpya.',
      too_many_requests: 'Majaribio mengi mno. Subiri kidogo kisha ujaribu tena.',
      signin_failed: 'Namba ni sahihi, lakini hatukuweza kukuingiza. Bonyeza Ingia tena baada ya muda mfupi.',
      network: 'Hatukuweza kufikia Pledges. Angalia mtandao kisha ujaribu tena.',
      server: 'Kuna tatizo. Tafadhali jaribu tena.',
    },
    verifyTitle: 'Angalia barua pepe yako',
    verifyBody: 'Tumetuma kiungo kwa <b>{{email}}</b>. Kifungue kuthibitisha barua pepe yako, kisha urudi na upakie ukurasa huu upya.',
    verifySentAgain: 'Imetumwa tena. Angalia pia kwenye spam.', verifyDone: 'Nimeshathibitisha', verifyResend: 'Tuma tena',
    home: 'Rudi ukurasa wa mwanzo wa Michango',
  },
};

let saved: string | null = null;
try { saved = localStorage.getItem('epp-lang'); } catch { /* ignore */ }

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, sw: { translation: sw } },
  lng: saved ?? DEFAULT_LANG,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

// Event-day pages keep their strings in their own file.
i18n.addResourceBundle('en', 'translation', eventDay.en, true, false);
i18n.addResourceBundle('sw', 'translation', eventDay.sw, true, false);

export function setLang(l: 'en' | 'sw') {
  i18n.changeLanguage(l);
  try { localStorage.setItem('epp-lang', l); } catch { /* ignore */ }
}

export default i18n;
