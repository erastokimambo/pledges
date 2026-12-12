// Strings for card design for a fee (Cards page offer, the pay dialog, Super admin orders and pricing),
// in English and Swahili. i18n.ts merges them in.

export const en = {
  design: {
    title: 'Card design',
    offerTitle: 'Want a card made just for your event?',
    offerBody: 'Our designer makes your invitation card in your colours, with your photo and wording. {{price}} per event.',
    ask: 'Ask for a design',
    intro: 'Tell us what you want, pay {{amount}}, and our designer gets in touch on WhatsApp to make your card.',
    brief: 'What should the card look like?',
    briefHelp: 'Colours, style, wording, language. Send photos on WhatsApp when the designer contacts you.',
    thanks: 'our designer gets in touch on WhatsApp to start your card',
    pendingTitle: 'Card design requested',
    pendingBody: 'We are confirming your payment (reference {{reference}}). Our designer will contact you on WhatsApp once it is confirmed.',
    paidTitle: 'Your card design is on its way',
    paidBody: 'Payment confirmed. Our designer will contact you on WhatsApp to make your card.',
    noPayTo: 'Payment details are not set up yet. Contact us on WhatsApp to order a card design.',
  },
  orders: { designFor: 'Card design', whatDesign: 'start the card design for {{event}}' },
  billing: { cardDesign: 'Card design' },
  admin: { pricing: { designTitle: 'Card design', designHelp: 'What committees pay for our designer to make their invitation card. Shown on the Cards page.' } },
};

export const sw = {
  design: {
    title: 'Ubunifu wa kadi',
    offerTitle: 'Unataka kadi iliyotengenezwa maalum kwa shughuli yako?',
    offerBody: 'Mbunifu wetu anatengeneza kadi yako ya mwaliko kwa rangi zako, na picha na maneno yako. {{price}} kwa shughuli.',
    ask: 'Omba ubunifu',
    intro: 'Tuambie unachotaka, lipa {{amount}}, na mbunifu wetu atawasiliana nawe kwa WhatsApp kutengeneza kadi yako.',
    brief: 'Kadi iwe ya namna gani?',
    briefHelp: 'Rangi, mtindo, maneno, lugha. Tuma picha kwa WhatsApp mbunifu atakapowasiliana nawe.',
    thanks: 'mbunifu wetu atawasiliana nawe kwa WhatsApp kuanza kadi yako',
    pendingTitle: 'Ombi la ubunifu wa kadi limepokelewa',
    pendingBody: 'Tunathibitisha malipo yako (namba {{reference}}). Mbunifu wetu atawasiliana nawe kwa WhatsApp yakishathibitishwa.',
    paidTitle: 'Kadi yako inatengenezwa',
    paidBody: 'Malipo yamethibitishwa. Mbunifu wetu atawasiliana nawe kwa WhatsApp kutengeneza kadi yako.',
    noPayTo: 'Taarifa za malipo bado hazijawekwa. Wasiliana nasi kwa WhatsApp kuagiza ubunifu wa kadi.',
  },
  orders: { designFor: 'Ubunifu wa kadi', whatDesign: 'anza ubunifu wa kadi ya {{event}}' },
  billing: { cardDesign: 'Ubunifu wa kadi' },
  admin: { pricing: { designTitle: 'Ubunifu wa kadi', designHelp: 'Kamati zinalipa kiasi hiki ili mbunifu wetu atengeneze kadi yao ya mwaliko. Inaonyeshwa kwenye ukurasa wa Kadi.' } },
};
