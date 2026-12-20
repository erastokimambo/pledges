// Marketing-site copy, English and Swahili. Kept apart from the app's i18n.ts
// so the public site can change without touching app strings.

const en = {
  // Search results and link previews (WhatsApp, Facebook). Title about 60 characters, description about 155.
  meta: {
    title: 'Velaro Events: pledges and contributions app for wedding committees',
    description: 'Track pledges, match M-Pesa and mobile-money payments, send invitation cards and SMS reminders, and keep the budget for wedding and send-off committees in Tanzania. Start free.',
    locale: 'en_TZ',
  },
  nav: { features: 'Features', how: 'How it works', pricing: 'Pricing', faq: 'Questions', signin: 'Sign in', start: 'Get started', openApp: 'Open my events' },
  hero: {
    eyebrow: 'For wedding, send-off and event committees in Tanzania',
    title: 'Every pledge, every payment, in one place.',
    body: 'Velaro Events keeps your committee’s pledges, mobile-money payments, invitation cards and budget together, so you always know who has paid and what is left to collect.',
    primary: 'Start free', secondary: 'See pricing',
    note: 'Sign in with your mobile number. No password needed.',
  },
  card: { event: 'Harusi ya Neema & Baraka', pledged: 'Pledged', collected: 'Collected', outstanding: 'Outstanding', latest: 'Just matched', from: 'M-Pesa · Juma Mrisho', paid: 'Paid' },
  features: {
    title: 'Everything your committee does, without the notebook',
    items: [
      { t: 'Pledges', b: 'Record each contributor’s ahadi and see who has paid, who has part paid, and who has not started.' },
      { t: 'Mobile-money matching', b: 'Paste or import M-Pesa, Mixx, Airtel Money and HaloPesa messages. Velaro Events reads them and matches each payment to the right person.' },
      { t: 'Invitation cards', b: 'Send digital cards with a QR code. Guests RSVP from their phone and you check them in at the door.' },
      { t: 'Budget', b: 'Plan the budget, record what you pay vendors, and compare it with what has come in.' },
      { t: 'SMS reminders', b: 'Send thank-you notes and polite reminders to everyone with a balance, in Swahili or English.' },
      { t: 'Committee and reports', b: 'Invite your committee with their own sign-in, and download lists of who has paid and who still owes.' },
    ],
  },
  how: {
    title: 'How it works',
    steps: [
      { t: 'Create your event', b: 'Sign in with your mobile number and add the event, date and budget.' },
      { t: 'Add contributors and pledges', b: 'Type them in or import your existing list from a spreadsheet (CSV) or your phone contacts.' },
      { t: 'Let payments match themselves', b: 'Forward mobile-money messages and watch the balances update. Send reminders and cards from the same place.' },
    ],
  },
  pricing: {
    title: 'Simple pricing, per event',
    body: 'Pay once for each event. No monthly fees. Pay by mobile money.',
    perEvent: 'per event', free: 'Free', popular: 'Most popular', choose: 'Choose', startFree: 'Start free',
    smsTitle: 'SMS credits',
    smsBody: 'Reminders, thank-you notes and invitations go out as SMS from your prepaid balance. Each plan includes some; top up any time.',
    sms: 'SMS', perSms: 'per SMS',
    draft: 'Prices are being finalised and may change.',
  },
  faq: {
    title: 'Questions',
    items: [
      { q: 'Does Velaro Events hold our money?', a: 'No. Contributors pay into your committee’s own M-Pesa, bank or other account as they do today. Velaro Events only records and matches the payments.' },
      { q: 'Do contributors need the app?', a: 'No. They receive SMS and card links on any phone. Only the committee signs in.' },
      { q: 'Can several committee members work on it?', a: 'Yes. Each member signs in with their own number and sees the same, up-to-date lists.' },
      { q: 'What happens when we run out of SMS?', a: 'Top up your SMS balance and send again. Everything else keeps working in the meantime.' },
    ],
  },
  cta: { title: 'Get your committee organised today', body: 'Start free with your mobile number. Upgrade when your event grows.', button: 'Start free' },
  footer: { rights: 'Velaro Events. Made in Tanzania.' },
};

const sw: typeof en = {
  meta: {
    title: 'Velaro Events: ahadi na michango ya harusi kwa kamati, Tanzania',
    description: 'Fuatilia ahadi, tambua malipo ya M-Pesa na simu, tuma kadi za mwaliko na vikumbusho vya SMS, na panga bajeti ya kamati ya harusi au send-off. Anza bure.',
    locale: 'sw_TZ',
  },
  nav: { features: 'Huduma', how: 'Inavyofanya kazi', pricing: 'Bei', faq: 'Maswali', signin: 'Ingia', start: 'Anza sasa', openApp: 'Fungua shughuli zangu' },
  hero: {
    eyebrow: 'Kwa kamati za harusi, send-off na shughuli nyingine Tanzania',
    title: 'Kila ahadi, kila malipo, mahali pamoja.',
    body: 'Velaro Events inaweka pamoja ahadi za kamati yako, malipo ya simu, kadi za mwaliko na bajeti, ili ujue wakati wote nani amelipa na kiasi gani bado hakijakusanywa.',
    primary: 'Anza bure', secondary: 'Angalia bei',
    note: 'Ingia kwa namba yako ya simu. Hakuna nenosiri.',
  },
  card: { event: 'Harusi ya Neema & Baraka', pledged: 'Ahadi', collected: 'Makusanyo', outstanding: 'Salio la ahadi', latest: 'Imetambuliwa sasa hivi', from: 'M-Pesa · Juma Mrisho', paid: 'Amelipa' },
  features: {
    title: 'Kazi zote za kamati yako, bila daftari',
    items: [
      { t: 'Ahadi', b: 'Andika ahadi ya kila mchangiaji na uone nani amelipa, nani amelipa sehemu, na nani bado hajaanza.' },
      { t: 'Kutambua malipo ya simu', b: 'Bandika au ingiza SMS za M-Pesa, Mixx, Airtel Money na HaloPesa. Velaro Events inazisoma na kuunganisha kila malipo na mtu sahihi.' },
      { t: 'Kadi za mwaliko', b: 'Tuma kadi za kidijitali zenye QR. Wageni wanathibitisha kuhudhuria kwa simu, nawe unawapokea mlangoni.' },
      { t: 'Bajeti', b: 'Panga bajeti, andika malipo kwa watoa huduma, na linganisha na makusanyo.' },
      { t: 'Ujumbe wa SMS', b: 'Tuma shukrani na vikumbusho vya heshima kwa wote wenye salio, kwa Kiswahili au Kiingereza.' },
      { t: 'Kamati na ripoti', b: 'Alika wanakamati kila mmoja na akaunti yake, na pakua orodha ya waliolipa na wanaodaiwa.' },
    ],
  },
  how: {
    title: 'Inavyofanya kazi',
    steps: [
      { t: 'Fungua shughuli yako', b: 'Ingia kwa namba yako ya simu, kisha weka shughuli, tarehe na bajeti.' },
      { t: 'Ongeza wachangiaji na ahadi', b: 'Waandike au ingiza orodha uliyonayo kutoka spreadsheet (CSV) au namba za simu yako.' },
      { t: 'Malipo yajitambue yenyewe', b: 'Tuma SMS za malipo ya simu na uone salio likibadilika. Tuma vikumbusho na kadi kutoka hapo hapo.' },
    ],
  },
  pricing: {
    title: 'Bei rahisi, kwa kila shughuli',
    body: 'Lipa mara moja kwa kila shughuli. Hakuna ada ya mwezi. Lipa kwa simu.',
    perEvent: 'kwa shughuli', free: 'Bure', popular: 'Inayopendwa zaidi', choose: 'Chagua', startFree: 'Anza bure',
    smsTitle: 'Salio la SMS',
    smsBody: 'Vikumbusho, shukrani na mialiko hutumwa kama SMS kutoka salio lako la kulipia kabla. Kila kifurushi kina SMS kadhaa; ongeza wakati wowote.',
    sms: 'SMS', perSms: 'kwa SMS',
    draft: 'Bei bado zinakamilishwa na zinaweza kubadilika.',
  },
  faq: {
    title: 'Maswali',
    items: [
      { q: 'Je, Velaro Events inashika pesa zetu?', a: 'Hapana. Wachangiaji wanalipa kwenye akaunti ya kamati yenu ya M-Pesa, benki au nyingine kama kawaida. Velaro Events inaandika na kutambua malipo tu.' },
      { q: 'Je, wachangiaji wanahitaji programu?', a: 'Hapana. Wanapokea SMS na viungo vya kadi kwenye simu yoyote. Kamati pekee ndiyo inaingia.' },
      { q: 'Wanakamati kadhaa wanaweza kufanya kazi pamoja?', a: 'Ndiyo. Kila mwanakamati anaingia kwa namba yake na wote wanaona orodha ileile iliyo sasa.' },
      { q: 'SMS zikiisha inakuwaje?', a: 'Ongeza salio la SMS kisha utume tena. Huduma nyingine zote zinaendelea kufanya kazi.' },
    ],
  },
  cta: { title: 'Panga kamati yako leo', body: 'Anza bure kwa namba yako ya simu. Panda kifurushi shughuli ikikua.', button: 'Anza bure' },
  footer: { rights: 'Velaro Events. Imetengenezwa Tanzania.' },
};

export const COPY = { en, sw };
export type SiteCopy = typeof en;
