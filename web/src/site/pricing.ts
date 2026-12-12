// Public pricing shown on the marketing site.
// Super admins edit it on the Super admin page; it is saved in Firestore at settings/pricing.
// DEFAULT_PRICING below is shown until something has been saved there.
import { useEffect, useState } from 'react';
import { MODE, store } from '../data';
import { DEFAULT_LIMITS, limitsFor, planOf, type PlanLimits } from '../domain/plans';
import type { PaymentMethod, PlanId } from '../domain/types';

export type Lang = 'en' | 'sw';
type Text = Record<Lang, string>;

export interface Plan {
  id: string;
  name: Text;
  /** Price in TZS per event. 0 = free. */
  price: number;
  blurb: Text;
  features: Text[];
  highlight?: boolean;
  /** Hidden plans stay saved but are not shown on the site. */
  hidden?: boolean;
  /** What the plan allows (only for the plans the app knows: free, event, plus). Missing keys use DEFAULT_LIMITS. */
  limits?: Partial<PlanLimits>;
}

/** Where customers send money for a plan or SMS bundle, until a payment gateway is connected. */
export interface PayTo {
  method: PaymentMethod;
  /** Lipa number, till or phone number. */
  number: string;
  /** Account name the payer should see. */
  name: string;
}

export interface SmsBundle {
  sms: number;
  /** Price in TZS for the whole bundle. */
  price: number;
}

const PLANS: Plan[] = [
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
    price: 300_000,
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
    price: 600_000,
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

const SMS_BUNDLES: SmsBundle[] = [
  { sms: 500, price: 17_500 },
  { sms: 2_000, price: 60_000 },
  { sms: 10_000, price: 250_000 },
];

export interface Pricing {
  plans: Plan[];
  smsBundles: SmsBundle[];
  /** Show "prices are being finalised" under the pricing. */
  draftNote: boolean;
  /** TZS per WhatsApp message (business-initiated). SMS rate comes from the first SMS bundle. */
  whatsappRate?: number;
  /** Payment details shown in the app's Upgrade and Buy SMS screens. */
  payTo?: PayTo[];
  /** TZS for our designer to make an event's invitation card (asked for on the Cards page). */
  cardDesign?: number;
}

export const DEFAULT_PRICING: Pricing = {
  plans: PLANS.map((p) => ({ ...p, limits: DEFAULT_LIMITS[p.id as PlanId] })),
  smsBundles: SMS_BUNDLES,
  draftNote: false,
  payTo: [],
};

/** What one SMS credit and one WhatsApp message cost, in TZS. */
export function messageRates(pricing: Pricing): { sms: number; whatsapp: number } {
  const b = pricing.smsBundles[0] ?? SMS_BUNDLES[0];
  return { sms: Math.round(b.price / b.sms), whatsapp: pricing.whatsappRate ?? DEFAULT_WHATSAPP_RATE };
}

/** Until Beem's WhatsApp prices are in: a placeholder super admins can change in the saved pricing. */
export const DEFAULT_WHATSAPP_RATE = 50;

/** Fee for a custom card design, in TZS. The database uses the same default. */
export const DEFAULT_CARD_DESIGN_PRICE = 50_000;

export function cardDesignPrice(pricing: Pricing): number {
  return typeof pricing.cardDesign === 'number' ? pricing.cardDesign : DEFAULT_CARD_DESIGN_PRICE;
}

/** Limits for one of the app's plans, from the pricing (saved or default). */
export function planLimits(pricing: Pricing, plan: PlanId): PlanLimits {
  return limitsFor(plan, pricing.plans.find((p) => p.id === plan)?.limits);
}

/** Price of one of the app's plans in TZS. */
export function planPrice(pricing: Pricing, plan: PlanId): number {
  return pricing.plans.find((p) => p.id === plan)?.price ?? { free: 0, event: 300_000, plus: 600_000 }[plan];
}

/** The plan an event is on and what it allows. */
export function usePlan(event?: { plan?: PlanId } | null) {
  const pricing = usePricing();
  // The retiring Firebase backend has no plans or payments, so nothing is locked there.
  const plan = MODE === 'firestore' ? 'plus' : planOf(event);
  return { pricing, plan, limits: planLimits(pricing, plan), limitsOf: (p: PlanId) => planLimits(pricing, p) };
}

export const PRICING_KEY = 'pricing';

/** Reads the saved pricing, falling back to the defaults. */
export function usePricing(): Pricing {
  const [pricing, setPricing] = useState<Pricing>(DEFAULT_PRICING);
  useEffect(() => {
    let alive = true;
    store.getSetting?.<Pricing>(PRICING_KEY)
      .then((p) => { if (alive && p?.plans?.length) setPricing({ ...DEFAULT_PRICING, ...p }); })
      .catch(() => { /* keep defaults */ });
    return () => { alive = false; };
  }, []);
  return pricing;
}

export function tzs(n: number): string {
  return 'TZS ' + n.toLocaleString('en-US');
}
