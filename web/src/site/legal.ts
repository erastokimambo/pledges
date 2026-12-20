// Privacy policy, terms of use and contact details for the public site (/privacy, /terms, /contact).
//
// DRAFT: written to match what the app actually does (Dec 2026), not yet reviewed by a lawyer.
// Before launch Era must: have a Tanzanian lawyer review both texts, register with the Personal Data
// Protection Commission (PDPC) as a data controller, name a data protection officer, and fill in
// OPERATOR below. Set DRAFT to false only after that review.

import type { Lang } from './pricing';

export const DRAFT = true;
export const UPDATED = '12 Dec 2026';

/** Who runs the service and how to reach them. Empty values are simply not shown. */
export const OPERATOR = {
  /** Legal name of the company that runs Velaro Events (as registered with BRELA). */
  name: '',
  /** Postal / physical address in Tanzania. */
  address: '',
  email: '',
  /** Phone or WhatsApp in international form, e.g. +255712345678. */
  phone: '',
  whatsapp: '',
  /** PDPC registration number, once issued. */
  pdpcNumber: '',
  /** Name or role of the data protection officer. */
  dpo: '',
};

export interface LegalSection { h: string; p?: string[]; list?: string[]; after?: string[] }
export interface LegalDoc { title: string; intro: string; sections: LegalSection[] }

const who = (lang: Lang) => OPERATOR.name || (lang === 'sw' ? 'timu ya Velaro Events' : 'the Velaro Events team');

const privacy: Record<Lang, () => LegalDoc> = {
  en: () => ({
    title: 'Privacy policy',
    intro: `Velaro Events helps event committees in Tanzania track pledges, payments, invitation cards and budgets. This policy explains what personal data the service holds, why, who it is shared with, and the rights you have under the Personal Data Protection Act, 2022 (PDPA). The service is run by ${who('en')} ("we").`,
    sections: [
      {
        h: 'Who is responsible',
        p: [
          'For your own account, we are the data controller.',
          'For the people an event committee adds (contributors, guests, vendors), the event owner decides what to collect and why; we hold and process that data for them. Committees must only add people they have a reason to contact and must tell them how their details are used.',
        ],
      },
      {
        h: 'What we hold',
        list: [
          'Account: first and last name, mobile number, email address (optional for phone sign-up), sign-in codes (stored only as hashes), passkeys, and which events you belong to.',
          'Event records added by a committee: contributor names, phone numbers and groups; pledge amounts and due dates; payments, including the text of mobile-money messages pasted in, transaction references, payer names and numbers; budget items and vendor contacts; meeting notes.',
          'Invitation cards and guests: guest name, card code, headcount, RSVP answer, when the card was opened and whether the guest checked in.',
          'Messages: the SMS and WhatsApp messages sent from an event, who they went to and whether they were delivered.',
          'Plan payments: the mobile-money transaction ID you give when paying for a plan.',
          'Technical records: an audit log of changes inside each event, and error reports (what failed, the page, the device and browser, and who was signed in) so we can fix problems.',
        ],
      },
      {
        h: 'Why we use it',
        list: [
          'To run the service you or your committee signed up for (contract): keep records, match payments to pledges, send cards, reminders and thank-you messages.',
          'To keep accounts safe and fix faults (legitimate interest): sign-in codes, audit log, error reports.',
          'To meet legal duties, such as keeping payment records.',
        ],
        after: ['We do not sell personal data and we do not use advertising trackers.'],
      },
      {
        h: 'Who we share it with',
        list: [
          'Supabase, Inc.: hosts the database, sign-in and server functions. Data is stored on Supabase cloud servers, which may be outside Tanzania.',
          'Cloudflare, Inc.: serves the website and app.',
          'SMS providers (Beem Africa and NextSMS, Tanzania): receive the phone number and text of each SMS, including sign-in codes.',
          'A WhatsApp provider, once the event uses WhatsApp: receives the phone number and message.',
          'Members of the same event committee see that event\'s records.',
          'Vendor contacts: the name, phone, email and location of vendors (caterers, venues, decorators and other service providers) entered on a budget may be shared with other Velaro Events customers when we recommend vendors. If you are a vendor and do not want this, contact us and we will stop.',
          'Authorities, when the law requires it.',
        ],
        after: ['When data leaves Tanzania we rely on the providers\' contractual safeguards, as the PDPA requires for cross-border transfers.'],
      },
      {
        h: 'How long we keep it',
        list: [
          'Event records stay while the event owner keeps the event. The owner can export and delete an event at any time.',
          'When you delete your account, it is closed straight away and permanently erased after a 30-day grace period, during which you can sign in to cancel. Events you own are deleted with it, for everyone on their committee.',
          'Error reports are kept for up to 12 months; sign-in codes expire after 10 minutes.',
        ],
      },
      {
        h: 'Your rights',
        p: ['Under the PDPA you may ask to see the data held about you, correct it, delete it, object to its use, or take a copy. In the app:'],
        list: [
          'Profile menu → Your data: download everything linked to your account (Excel or CSV), or delete your account. Deletion is confirmed with a 6-digit code.',
          'Event owners: Settings → Data and deletion: download a full copy of the event (Excel, CSV zip or PDF) or delete the event.',
          'Guests: open your invitation card link and choose "Remove my details" to have your name and number removed from that event.',
          'Contributors and vendors without an account: ask the event committee, or contact us below.',
        ],
      },
      {
        h: 'Security',
        p: ['Data is encrypted in transit. Access is limited by database rules so each person sees only their own events. Provider keys are stored encrypted and changes to them need a second-factor code. No system is perfect: if a breach affects you we will tell you and the PDPC as the law requires.'],
      },
      {
        h: 'Children',
        p: ['Accounts are for people aged 18 and over.'],
      },
      {
        h: 'Changes and complaints',
        p: [
          'We will post changes here and change the date at the top. For important changes we will tell account holders in the app.',
          'If you are not happy with how we handle your data, contact us first. You may also complain to the Personal Data Protection Commission (PDPC), Tanzania.',
        ],
      },
    ],
  }),
  sw: () => ({
    title: 'Sera ya faragha',
    intro: `Velaro Events inasaidia kamati za shughuli Tanzania kufuatilia ahadi, malipo, kadi za mwaliko na bajeti. Sera hii inaeleza ni taarifa binafsi zipi huduma inahifadhi, kwa nini, inashirikishwa na nani, na haki zako chini ya Sheria ya Ulinzi wa Taarifa Binafsi, 2022 (PDPA). Huduma inaendeshwa na ${who('sw')} ("sisi").`,
    sections: [
      {
        h: 'Nani anawajibika',
        p: [
          'Kwa akaunti yako mwenyewe, sisi ndio mdhibiti wa taarifa.',
          'Kwa watu ambao kamati ya shughuli inawaongeza (wachangiaji, wageni, watoa huduma), mwenye shughuli ndiye anaamua nini kikusanywe na kwa nini; sisi tunahifadhi na kuchakata taarifa hizo kwa niaba yake. Kamati ziongeze tu watu wenye sababu ya kuwasiliana nao na ziwaeleze jinsi taarifa zao zinavyotumika.',
        ],
      },
      {
        h: 'Tunahifadhi nini',
        list: [
          'Akaunti: jina la kwanza na la mwisho, namba ya simu, barua pepe (si lazima kwa kujisajili kwa simu), namba za kuingia (zinahifadhiwa kwa hash tu), passkeys, na shughuli unazohusika nazo.',
          'Kumbukumbu za shughuli zinazoongezwa na kamati: majina ya wachangiaji, namba za simu na makundi; kiasi cha ahadi na tarehe; malipo, ikiwemo maandishi ya ujumbe wa pesa kwa simu yaliyobandikwa, namba za muamala, majina na namba za waliolipa; vipengele vya bajeti na mawasiliano ya watoa huduma; kumbukumbu za vikao.',
          'Kadi za mwaliko na wageni: jina la mgeni, namba ya kadi, idadi ya watu, jibu la mwaliko, lini kadi ilifunguliwa na kama mgeni aliingia ukumbini.',
          'Ujumbe: SMS na WhatsApp zilizotumwa kutoka kwenye shughuli, zilienda kwa nani na kama zilifika.',
          'Malipo ya kifurushi: namba ya muamala unayoweka unapolipia kifurushi.',
          'Kumbukumbu za kiufundi: kumbukumbu ya mabadiliko ndani ya kila shughuli, na ripoti za hitilafu (nini kilishindwa, ukurasa, kifaa na kivinjari, na nani alikuwa ameingia) ili tuweze kurekebisha.',
        ],
      },
      {
        h: 'Kwa nini tunazitumia',
        list: [
          'Kuendesha huduma uliyojiunga nayo wewe au kamati yako (mkataba): kuhifadhi kumbukumbu, kulinganisha malipo na ahadi, kutuma kadi, vikumbusho na shukrani.',
          'Kulinda akaunti na kurekebisha hitilafu (maslahi halali): namba za kuingia, kumbukumbu ya mabadiliko, ripoti za hitilafu.',
          'Kutimiza wajibu wa kisheria, kama kutunza kumbukumbu za malipo.',
        ],
        after: ['Hatuuzi taarifa binafsi na hatutumii vifuatiliaji vya matangazo.'],
      },
      {
        h: 'Tunashirikiana na nani',
        list: [
          'Supabase, Inc.: inahifadhi hifadhidata, kuingia na huduma za seva. Taarifa zinahifadhiwa kwenye seva za Supabase, ambazo zinaweza kuwa nje ya Tanzania.',
          'Cloudflare, Inc.: inaleta tovuti na programu kwako.',
          'Watoa huduma wa SMS (Beem Africa na NextSMS, Tanzania): wanapokea namba ya simu na maandishi ya kila SMS, zikiwemo namba za kuingia.',
          'Mtoa huduma wa WhatsApp, shughuli ikitumia WhatsApp: anapokea namba ya simu na ujumbe.',
          'Wanakamati wa shughuli hiyo hiyo wanaona kumbukumbu za shughuli hiyo.',
          'Mawasiliano ya watoa huduma: jina, simu, barua pepe na mahali pa watoa huduma (wapishi, kumbi, wapambaji na wengine) walioandikwa kwenye bajeti yanaweza kushirikishwa na wateja wengine wa Velaro Events tunapopendekeza watoa huduma. Kama wewe ni mtoa huduma na hutaki hili, wasiliana nasi na tutaacha.',
          'Mamlaka za serikali, pale sheria inapotaka.',
        ],
        after: ['Taarifa zinapotoka nje ya Tanzania tunategemea kinga za kimkataba za watoa huduma hao, kama PDPA inavyotaka kwa uhamisho wa nje ya nchi.'],
      },
      {
        h: 'Tunazihifadhi kwa muda gani',
        list: [
          'Kumbukumbu za shughuli zinabaki muda wote mwenye shughuli anaiweka. Mwenye shughuli anaweza kupakua nakala na kufuta shughuli wakati wowote.',
          'Ukifuta akaunti yako, inafungwa papo hapo na kufutwa kabisa baada ya siku 30, ambapo unaweza kuingia kusitisha ufutaji. Shughuli unazomiliki zinafutwa pamoja nayo, kwa kila mtu kwenye kamati zake.',
          'Ripoti za hitilafu zinahifadhiwa hadi miezi 12; namba za kuingia zinaisha baada ya dakika 10.',
        ],
      },
      {
        h: 'Haki zako',
        p: ['Chini ya PDPA unaweza kuomba kuona taarifa zako, kuzirekebisha, kuzifuta, kupinga matumizi yake, au kupata nakala. Ndani ya programu:'],
        list: [
          'Menyu ya wasifu → Taarifa zako: pakua kila kitu kinachohusiana na akaunti yako (Excel au CSV), au futa akaunti yako. Ufutaji unathibitishwa kwa namba ya tarakimu 6.',
          'Wenye shughuli: Mipangilio → Taarifa na kufuta: pakua nakala kamili ya shughuli (Excel, CSV zip au PDF) au futa shughuli.',
          'Wageni: fungua kiungo cha kadi yako ya mwaliko na uchague "Ondoa taarifa zangu" ili jina na namba yako viondolewe kwenye shughuli hiyo.',
          'Wachangiaji na watoa huduma wasio na akaunti: iombe kamati ya shughuli, au wasiliana nasi hapa chini.',
        ],
      },
      {
        h: 'Usalama',
        p: ['Taarifa zinasimbwa zinaposafirishwa. Ufikiaji unadhibitiwa na kanuni za hifadhidata ili kila mtu aone shughuli zake tu. Funguo za watoa huduma zinahifadhiwa kwa usimbaji na kuzibadilisha kunahitaji namba ya uthibitisho wa pili. Hakuna mfumo usio na kasoro: taarifa zako zikivuja tutakujulisha wewe na PDPC kama sheria inavyotaka.'],
      },
      {
        h: 'Watoto',
        p: ['Akaunti ni kwa watu wenye miaka 18 na zaidi.'],
      },
      {
        h: 'Mabadiliko na malalamiko',
        p: [
          'Tutaweka mabadiliko hapa na kubadilisha tarehe iliyo juu. Kwa mabadiliko makubwa tutawajulisha wenye akaunti ndani ya programu.',
          'Kama hujaridhika na jinsi tunavyoshughulikia taarifa zako, wasiliana nasi kwanza. Unaweza pia kuwasilisha malalamiko kwa Tume ya Ulinzi wa Taarifa Binafsi (PDPC), Tanzania.',
        ],
      },
    ],
  }),
};

const terms: Record<Lang, () => LegalDoc> = {
  en: () => ({
    title: 'Terms of use',
    intro: `These terms apply when you use Velaro Events, run by ${who('en')}. By creating an account you agree to them.`,
    sections: [
      { h: 'The service', p: ['Velaro Events is a tool for event committees: it records pledges, payments, invitation cards, budgets and messages. It does not collect or hold money for you; contributions go directly from contributors to the committee\'s own mobile-money or bank account.'] },
      {
        h: 'Your account',
        list: [
          'You must be 18 or over and give a mobile number or email you control.',
          'Keep your sign-in codes, password and devices safe. You are responsible for what is done from your account.',
          'The event owner decides who joins the committee and what each member may do.',
        ],
      },
      {
        h: 'Data you add',
        list: [
          'You may only add people (contributors, guests, vendors) you have a lawful reason to contact, and you must tell them how their details are used. Our privacy policy explains what we do with that data.',
          'Do not use Velaro Events to send messages people have not agreed to receive. A contributor who asks to stop must be marked as opted out.',
          'Vendor contacts you enter on a budget may be shared with other Velaro Events customers when we recommend vendors.',
          'You can download and delete your data at any time from the app.',
        ],
      },
      {
        h: 'Plans and payment',
        list: [
          'Some features need a paid plan; prices are on the pricing page and are in Tanzanian shillings.',
          'Plans are paid by mobile money to the number shown in the app and switched on once the payment is confirmed.',
          'SMS and WhatsApp credits are prepaid per event. Credits that have been used are not refunded.',
        ],
      },
      {
        h: 'Acceptable use',
        p: ['Do not use the service for anything unlawful, to harass anyone, to send spam, or to try to reach data that is not yours. We may suspend an account that does, after warning you where we can.'],
      },
      {
        h: 'Availability and liability',
        p: [
          'We work to keep Velaro Events running and your data safe, but the service is provided as it is. SMS and WhatsApp delivery depends on the networks and providers.',
          'Check important totals before acting on them. As far as the law allows, we are not liable for indirect losses, and our total liability is limited to what you paid us in the 12 months before the claim.',
        ],
      },
      { h: 'Ending', p: ['You can delete your account at any time (Profile menu → Your data). We may end the service with reasonable notice, and will give you time to download your data.'] },
      { h: 'Law', p: ['These terms are governed by the laws of the United Republic of Tanzania.'] },
    ],
  }),
  sw: () => ({
    title: 'Masharti ya matumizi',
    intro: `Masharti haya yanahusu matumizi yako ya Velaro Events, inayoendeshwa na ${who('sw')}. Kwa kufungua akaunti unakubali masharti haya.`,
    sections: [
      { h: 'Huduma', p: ['Velaro Events ni chombo cha kamati za shughuli: inahifadhi ahadi, malipo, kadi za mwaliko, bajeti na ujumbe. Haikusanyi wala kushikilia pesa kwa niaba yako; michango inaenda moja kwa moja kutoka kwa wachangiaji kwenda kwenye akaunti ya simu au benki ya kamati.'] },
      {
        h: 'Akaunti yako',
        list: [
          'Lazima uwe na miaka 18 au zaidi na utumie namba ya simu au barua pepe unayoimiliki.',
          'Linda namba zako za kuingia, nenosiri na vifaa vyako. Unawajibika kwa kinachofanywa kupitia akaunti yako.',
          'Mwenye shughuli ndiye anaamua nani ajiunge na kamati na kila mwanakamati aweze kufanya nini.',
        ],
      },
      {
        h: 'Taarifa unazoongeza',
        list: [
          'Ongeza tu watu (wachangiaji, wageni, watoa huduma) ambao una sababu halali ya kuwasiliana nao, na uwaeleze jinsi taarifa zao zinavyotumika. Sera yetu ya faragha inaeleza tunachofanya na taarifa hizo.',
          'Usitumie Velaro Events kutuma ujumbe kwa watu ambao hawajakubali kuupokea. Mchangiaji akiomba kuacha kutumiwa ujumbe, aandikwe kuwa amejiondoa.',
          'Mawasiliano ya watoa huduma unayoandika kwenye bajeti yanaweza kushirikishwa na wateja wengine wa Velaro Events tunapopendekeza watoa huduma.',
          'Unaweza kupakua na kufuta taarifa zako wakati wowote kutoka kwenye programu.',
        ],
      },
      {
        h: 'Vifurushi na malipo',
        list: [
          'Baadhi ya huduma zinahitaji kifurushi cha kulipia; bei ziko kwenye ukurasa wa bei kwa shilingi za Kitanzania.',
          'Vifurushi vinalipiwa kwa pesa ya simu kwenda namba iliyoonyeshwa kwenye programu na vinawashwa malipo yakithibitishwa.',
          'Uniti za SMS na WhatsApp zinalipiwa kabla kwa kila shughuli. Uniti zilizotumika hazirudishwi.',
        ],
      },
      {
        h: 'Matumizi yanayokubalika',
        p: ['Usitumie huduma kwa jambo lolote lisilo halali, kumsumbua mtu, kutuma ujumbe usiotakiwa, au kujaribu kufikia taarifa zisizo zako. Tunaweza kusimamisha akaunti inayofanya hivyo, baada ya kukuonya pale tunapoweza.'],
      },
      {
        h: 'Upatikanaji na dhima',
        p: [
          'Tunajitahidi Velaro Events iendelee kufanya kazi na taarifa zako ziwe salama, lakini huduma inatolewa kama ilivyo. Kufika kwa SMS na WhatsApp kunategemea mitandao na watoa huduma.',
          'Hakiki jumla muhimu kabla ya kuchukua hatua. Kwa kadiri sheria inavyoruhusu, hatuwajibiki kwa hasara zisizo za moja kwa moja, na dhima yetu yote haizidi ulichotulipa katika miezi 12 kabla ya dai.',
        ],
      },
      { h: 'Kusitisha', p: ['Unaweza kufuta akaunti yako wakati wowote (Menyu ya wasifu → Taarifa zako). Tunaweza kusitisha huduma kwa taarifa ya muda wa kutosha, na tutakupa muda wa kupakua taarifa zako.'] },
      { h: 'Sheria', p: ['Masharti haya yanaongozwa na sheria za Jamhuri ya Muungano wa Tanzania.'] },
    ],
  }),
};

export const LEGAL = {
  privacy: (lang: Lang) => privacy[lang](),
  terms: (lang: Lang) => terms[lang](),
};

export const LEGAL_UI: Record<Lang, {
  draft: string; updated: string; privacy: string; terms: string; contact: string; home: string;
  contactTitle: string; contactIntro: string; email: string; phone: string; whatsapp: string; address: string; dpo: string; pdpc: string;
  noContact: string; dataRequests: string; and: string; agree: string; agreeTerms: string; agreePrivacy: string;
}> = {
  en: {
    draft: 'Draft: this text is waiting for legal review and may change before launch.',
    updated: 'Last updated',
    privacy: 'Privacy', terms: 'Terms', contact: 'Contact', home: 'Home',
    contactTitle: 'Contact us',
    contactIntro: 'Questions about Velaro Events, your plan, or your data? Reach us here.',
    email: 'Email', phone: 'Phone', whatsapp: 'WhatsApp', address: 'Address', dpo: 'Data protection officer', pdpc: 'PDPC registration',
    noContact: 'Our contact details will be added here shortly.',
    dataRequests: 'To see, correct, download or delete your data you can also use the app: Profile menu → Your data. Guests can remove their details from their invitation card link.',
    and: 'and',
    agree: 'By continuing you agree to the', agreeTerms: 'Terms of use', agreePrivacy: 'Privacy policy',
  },
  sw: {
    draft: 'Rasimu: maandishi haya yanasubiri kukaguliwa na mwanasheria na yanaweza kubadilika kabla ya kuzinduliwa.',
    updated: 'Imesasishwa',
    privacy: 'Faragha', terms: 'Masharti', contact: 'Mawasiliano', home: 'Mwanzo',
    contactTitle: 'Wasiliana nasi',
    contactIntro: 'Una maswali kuhusu Velaro Events, kifurushi chako au taarifa zako? Tupate hapa.',
    email: 'Barua pepe', phone: 'Simu', whatsapp: 'WhatsApp', address: 'Anwani', dpo: 'Afisa wa ulinzi wa taarifa', pdpc: 'Usajili wa PDPC',
    noContact: 'Mawasiliano yetu yataongezwa hapa hivi karibuni.',
    dataRequests: 'Kuona, kurekebisha, kupakua au kufuta taarifa zako unaweza pia kutumia programu: Menyu ya wasifu → Taarifa zako. Wageni wanaweza kuondoa taarifa zao kupitia kiungo cha kadi yao ya mwaliko.',
    and: 'na',
    agree: 'Kwa kuendelea unakubali', agreeTerms: 'Masharti ya matumizi', agreePrivacy: 'Sera ya faragha',
  },
};
