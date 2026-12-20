// Velaro Events-branded sign-in emails (Supabase Auth), in Swahili first and then English.
// Used by supabase/scripts/configure-auth.mjs (every deploy) and by the Super admin page's
// "Email sending" save (admin function), so the emails switch to these the moment SMTP is set.
// Plain JS so both Node (deploy script) and Deno (Edge Function) can import it.
//
// Supabase fills the {{ .X }} parts: https://supabase.com/docs/guides/auth/auth-email-templates
// Email-safe HTML only: tables, inline styles, no web fonts, no SVG (Gmail drops it), no CSS classes.
// Note: on the free plan Supabase only accepts custom templates once custom SMTP is set up.

const C = { emerald: '#0B4F3E', gold: '#D4AF37', ivory: '#FAF8F5', charcoal: '#132620', muted: '#4A5D56', mist: '#EAF1EC', line: '#E3E8E4' };
const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const button = (label) => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px">
  <tr><td align="center" bgcolor="${C.emerald}" style="border-radius:10px;background:${C.emerald}">
    <a href="{{ .ConfirmationURL }}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:700;line-height:20px;color:${C.ivory};text-decoration:none;border-radius:10px">${esc(label)}</a>
  </td></tr>
</table>`;

const code = () => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px">
  <tr><td bgcolor="${C.mist}" style="border-radius:10px;background:${C.mist};border:1px solid ${C.line};padding:14px 24px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:${C.charcoal}">{{ .Token }}</td></tr>
</table>`;

const para = (html, small) =>
  `<p style="margin:0 0 14px;font-family:${FONT};font-size:${small ? 13 : 15}px;line-height:${small ? 19 : 23}px;color:${small ? C.muted : C.charcoal}">${html}</p>`;

const lang = (tag) =>
  `<p style="margin:0 0 6px;font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${C.muted}">${tag}</p>`;

const heading = (text) =>
  `<h1 style="margin:0 0 12px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:700;color:${C.emerald}">${esc(text)}</h1>`;

/** One language block: heading, body paragraphs, optional extra line. */
const block = (tag, l, action = '') =>
  `${lang(tag)}${heading(l.title)}${l.body.map((p) => para(p)).join('')}${action}${l.note ? `<div style="height:10px;line-height:10px;font-size:0">&nbsp;</div>${para(l.note, true)}` : ''}`;

const IGNORE = {
  sw: 'Kama hukuomba hili, puuza barua hii. Akaunti yako iko salama.',
  en: "If you didn't ask for this, you can ignore this email. Your account is safe.",
};

function page({ preheader, sw, en, action }) {
  const act = action === 'code' ? code() : button(action);
  const fallback = action === 'code' ? '' : `
          <tr><td style="padding:0 32px 24px">
            ${para('Kitufe hakifanyi kazi? Nakili kiungo hiki kwenye kivinjari chako.<br>Button not working? Copy this link into your browser:', true)}
            <p style="margin:0;font-family:${FONT};font-size:12px;line-height:18px;word-break:break-all"><a href="{{ .ConfirmationURL }}" style="color:${C.emerald}">{{ .ConfirmationURL }}</a></p>
          </td></tr>`;
  return `<!DOCTYPE html>
<html lang="sw">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(sw.title)} · ${esc(en.title)}</title>
</head>
<body style="margin:0;padding:0;background:${C.ivory}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.ivory}" style="background:${C.ivory}">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#FFFFFF;border:1px solid ${C.line};border-radius:14px;overflow:hidden">
      <tr><td bgcolor="${C.emerald}" style="background:${C.emerald};padding:22px 32px">
        <img src="{{ .SiteURL }}/brand/email-logo.png" width="242" height="33" alt="Velaro Events" style="display:block;border:0;outline:none;width:180px;height:auto;color:${C.ivory};font-family:${FONT};font-size:22px;font-weight:700">
      </td></tr>
      <tr><td bgcolor="${C.gold}" style="background:${C.gold};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>
      <tr><td style="padding:28px 32px 8px">
        ${block('Kiswahili', sw, act)}
      </td></tr>
      <tr><td style="padding:8px 32px 0"><div style="border-top:1px solid ${C.line};height:1px;line-height:1px;font-size:0">&nbsp;</div></td></tr>
      <tr><td style="padding:20px 32px 8px">
        ${block('English', en)}
      </td></tr>${fallback}
      <tr><td bgcolor="${C.mist}" style="background:${C.mist};padding:18px 32px">
        ${para(`${IGNORE.sw}<br>${IGNORE.en}`, true)}
      </td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
      <tr><td align="center" style="padding:18px 12px 8px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted}">
        <strong style="color:${C.emerald}">Velaro Events</strong> · Ahadi, michango na bajeti za sherehe<br>
        Pledges, payments and budgets for celebrations in Tanzania<br>
        <a href="{{ .SiteURL }}" style="color:${C.muted}">{{ .SiteURL }}</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/** Supabase email kind -> subject and HTML. Keys match the Management API (mailer_subjects_<key>). */
export const AUTH_EMAILS = {
  confirmation: {
    subject: 'Thibitisha barua pepe yako · Confirm your email',
    html: page({
      preheader: 'Karibu Velaro Events. Thibitisha barua pepe yako. Welcome to Velaro Events, confirm your email.',
      action: 'Thibitisha · Confirm email',
      sw: { title: 'Karibu Velaro Events!', body: ['Bonyeza kitufe hapa chini kuthibitisha barua pepe hii ili uanze kutumia akaunti yako.'] },
      en: { title: 'Welcome to Velaro Events!', body: ['Tap the button above to confirm this email address and start using your account.'] },
    }),
  },
  recovery: {
    subject: 'Weka nenosiri jipya · Reset your password',
    html: page({
      preheader: 'Chagua nenosiri jipya la akaunti yako ya Velaro Events. Choose a new password for your Velaro Events account.',
      action: 'Weka nenosiri jipya · Reset password',
      sw: { title: 'Weka nenosiri jipya', body: ['Tumepokea ombi la kubadilisha nenosiri la akaunti yako. Bonyeza kitufe hapa chini kuchagua nenosiri jipya.'], note: 'Kiungo hiki kinatumika mara moja tu na kinaisha muda baada ya saa moja.' },
      en: { title: 'Reset your password', body: ['We received a request to reset the password for your account. Tap the button above to choose a new one.'], note: 'This link works once and expires after an hour.' },
    }),
  },
  // Sent by signInWithOtp({ email }): the app uses it only to confirm it's you before deleting an account or
  // an event, so it carries the 6-digit code to type (verifyOtp type 'email'), not a sign-in button.
  magic_link: {
    subject: 'Namba yako ya uthibitisho · Your confirmation code',
    html: page({
      preheader: 'Namba ya kuthibitisha kuwa ni wewe kwenye Velaro Events. Your code to confirm it is you on Velaro Events.',
      action: 'code',
      sw: { title: 'Thibitisha kuwa ni wewe', body: ['Andika namba hii kwenye Velaro Events kuthibitisha ombi lako (kwa mfano kufuta akaunti au shughuli):'], note: 'Kama hukuomba hili, puuza barua hii. Usimpe mtu yeyote namba hii.' },
      en: { title: 'Confirm it is you', body: ['Enter this code in Velaro Events to confirm your request (for example deleting an account or an event).'], note: 'If you did not ask for this, ignore this email. Never share this code with anyone.' },
    }),
  },
  email_change: {
    subject: 'Thibitisha barua pepe mpya · Confirm your new email',
    html: page({
      preheader: 'Thibitisha barua pepe mpya ya akaunti yako. Confirm the new email for your account.',
      action: 'Thibitisha mabadiliko · Confirm change',
      sw: { title: 'Thibitisha barua pepe mpya', body: ['Umeomba kubadilisha barua pepe ya akaunti yako kutoka <strong>{{ .Email }}</strong> kwenda <strong>{{ .NewEmail }}</strong>. Bonyeza kitufe hapa chini kuthibitisha.'] },
      en: { title: 'Confirm your new email', body: ['You asked to change your account email from <strong>{{ .Email }}</strong> to <strong>{{ .NewEmail }}</strong>. Tap the button above to confirm.'] },
    }),
  },
  invite: {
    subject: 'Umealikwa Velaro Events · You are invited to Velaro Events',
    html: page({
      preheader: 'Kubali mwaliko na uweke akaunti yako. Accept the invite and set up your account.',
      action: 'Kubali mwaliko · Accept invite',
      sw: { title: 'Umealikwa Velaro Events', body: ['Umealikwa kujiunga na Velaro Events, mahali pa kupanga ahadi, michango na bajeti za sherehe. Bonyeza kitufe hapa chini kukubali mwaliko na kuweka akaunti yako.'] },
      en: { title: "You're invited to Velaro Events", body: ['You have been invited to join Velaro Events, where pledges, payments and budgets for celebrations are planned together. Tap the button above to accept and set up your account.'] },
    }),
  },
  reauthentication: {
    subject: 'Namba yako ya uthibitisho · Your verification code',
    html: page({
      preheader: 'Namba yako ya uthibitisho ya Velaro Events. Your Velaro Events verification code.',
      action: 'code',
      sw: { title: 'Namba yako ya uthibitisho', body: ['Andika namba hii kwenye Velaro Events kuthibitisha kuwa ni wewe:'], note: 'Usimpe mtu yeyote namba hii, hata akisema anatoka Velaro Events.' },
      en: { title: 'Your verification code', body: ['Enter the code above in Velaro Events to confirm it is you.'], note: 'Never share this code with anyone, even someone who says they are from Velaro Events.' },
    }),
  },
};

/**
 * The Management API fields (PATCH /v1/projects/{ref}/config/auth) that set every subject and template.
 * @returns {Record<string, string>}
 */
export function authEmailConfig() {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [kind, e] of Object.entries(AUTH_EMAILS)) {
    out[`mailer_subjects_${kind}`] = e.subject;
    out[`mailer_templates_${kind}_content`] = e.html;
  }
  return out;
}
