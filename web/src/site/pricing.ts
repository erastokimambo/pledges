// Public pricing shown on the marketing site. Edit prices here only.
// PROPOSED amounts (Dec 2026), awaiting Era's confirmation.

export type Lang = 'en' | 'sw';
type Text = Record<Lang, string>;

export interface Plan {
  id: 'free' | 'event' | 'plus';
  name: Text;
  /** Price in TZS per event. 0 = free. */
  price: number;
  blurb: Text;
  features: Text[];
  highlight?: boolean;
}

export interface SmsBundle {
  sms: number;
  /** Price in TZS for the whole bundle. */
  price: number;
}

export const PLANS: Plan[] = [
  {
    id: 'free',
    name: { en: 'Free', sw: 'Bure' },
    price: 0,
    blurb: { en: 'Try it on a small event.', sw: 'Jaribu kwa shughuli ndogo.' },
    features: [
      { en: '1 event, up to 50 contributors', sw: 'Shughuli 1, hadi wachangiaji 50' },
      { en: 'Pledges, payments and budget', sw: 'Ahadi, malipo na bajeti' },
      { en: 'You plus 2 committee members', sw: 'Wewe na wanakamati 2' },
      { en: '20 SMS to try messaging', sw: 'SMS 20 za kujaribu ujumbe' },
    ],
  },
  {
    id: 'event',
    name: { en: 'Event', sw: 'Shughuli' },
    price: 49_000,
    blurb: { en: 'Everything a wedding or send-off committee needs.', sw: 'Kila kitu kamati ya harusi au send-off inahitaji.' },
    highlight: true,
    features: [
      { en: 'Up to 300 contributors', sw: 'Hadi wachangiaji 300' },
      { en: 'M-Pesa, Mixx, Airtel Money and HaloPesa SMS matching', sw: 'Kutambua SMS za M-Pesa, Mixx, Airtel Money na HaloPesa' },
      { en: 'Invitation cards with QR code and RSVP', sw: 'Kadi za mwaliko zenye QR na RSVP' },
      { en: 'Up to 10 committee members', sw: 'Hadi wanakamati 10' },
      { en: 'Reports, with CSV export for Excel', sw: 'Ripoti, na kupakua CSV kwa Excel' },
      { en: '200 SMS included', sw: 'SMS 200 zimejumuishwa' },
    ],
  },
  {
    id: 'plus',
    name: { en: 'Plus', sw: 'Plus' },
    price: 129_000,
    blurb: { en: 'For big weddings and busy committees.', sw: 'Kwa harusi kubwa na kamati zenye kazi nyingi.' },
    features: [
      { en: 'Unlimited contributors', sw: 'Wachangiaji bila kikomo' },
      { en: 'Everything in Event', sw: 'Kila kitu kilichopo kwenye Shughuli' },
      { en: 'Unlimited committee members', sw: 'Wanakamati bila kikomo' },
      { en: '600 SMS included', sw: 'SMS 600 zimejumuishwa' },
      { en: 'We help import your contributor list', sw: 'Tunakusaidia kuingiza orodha ya wachangiaji' },
      { en: 'Priority WhatsApp support', sw: 'Msaada wa haraka kwa WhatsApp' },
    ],
  },
];

export const SMS_BUNDLES: SmsBundle[] = [
  { sms: 500, price: 17_500 },
  { sms: 2_000, price: 60_000 },
  { sms: 10_000, price: 250_000 },
];

export function tzs(n: number): string {
  return 'TZS ' + n.toLocaleString('en-US');
}
