#!/usr/bin/env node
// Sets up the hosted project's sign-in settings and function secrets, so nobody has to click through the
// Supabase dashboard. Run by .github/workflows/supabase-deploy.yml after the functions deploy; safe to re-run.
//   SUPABASE_ACCESS_TOKEN   a Supabase access token (the GitHub secret)
//   PROJECT_REF             e.g. zxxhsiklfjsgodenpgqu
// What it does:
//   - function secrets: MASTER_KEY (created once, never replaced), PLEDGES_MANAGEMENT_TOKEN (for the Super admin
//     page's email settings), SEND_SMS_HOOK_SECRETS (created with the hook)
//   - Auth: Site URL and redirect URLs, phone sign-in on, 6-digit codes valid 10 minutes,
//     Send SMS hook -> the send-sms function (texts codes through Beem)
//   - passkeys (Face ID / fingerprint sign-in): on, for the website's domain (PASSKEY_RP_ID, default the live
//     pages.dev address). The domain is kept once set: changing it makes every saved passkey stop working, so
//     only set PASSKEY_RP_ID on purpose (e.g. when moving to michango.co.tz) and tell people to add passkeys again.
//   - bulk sending: SEND_MESSAGES_SECRET plus the two Vault secrets the every-minute pg_cron job reads
//     (send_messages_url, send_messages_secret); made together, only when one of them is missing
//   - sign-in emails (confirm, reset password, magic link, email change, invite, code): Velaro Events-branded,
//     Swahili + English (supabase/functions/_shared/authEmails.mjs). On the free plan Supabase only takes them
//     once custom SMTP is set, so a refusal is a warning, not a failure; the Super admin SMTP save applies them too.
// Email sending (SMTP) is left alone: it is set on the Super admin page.
import crypto from 'node:crypto';
import { authEmailConfig } from '../functions/_shared/authEmails.mjs';

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.PROJECT_REF;
const SITE = process.env.SITE_URL ?? 'https://pledges-8xs.pages.dev';
const REDIRECTS = ['https://pledges-8xs.pages.dev/**', 'https://*.pledges-8xs.pages.dev/**', 'http://localhost:5173/**'];
if (!token || !ref) { console.error('Set SUPABASE_ACCESS_TOKEN and PROJECT_REF.'); process.exit(1); }

const api = async (method, path, body) => {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};
const mask = (v) => console.log(`::add-mask::${v}`);

const names = new Set((await api('GET', '/secrets')).map((s) => s.name));
const set = [];

if (!names.has('MASTER_KEY')) {
  const v = crypto.randomBytes(32).toString('base64');
  mask(v);
  set.push({ name: 'MASTER_KEY', value: v });
  console.log('MASTER_KEY: created (keys saved on the Super admin page are encrypted with it).');
} else console.log('MASTER_KEY: already set, left alone.');

set.push({ name: 'PLEDGES_MANAGEMENT_TOKEN', value: token });

const auth = await api('GET', '/config/auth');
const patch = {
  site_url: SITE,
  uri_allow_list: [...new Set([...(auth.uri_allow_list ?? '').split(',').map((s) => s.trim()).filter(Boolean), ...REDIRECTS])].join(','),
  external_phone_enabled: true,
  sms_otp_exp: 600,
  sms_otp_length: 6,
  hook_send_sms_enabled: true,
  hook_send_sms_uri: `https://${ref}.supabase.co/functions/v1/send-sms`,
};
if (!auth.hook_send_sms_enabled || !names.has('SEND_SMS_HOOK_SECRETS')) {
  const hook = `v1,whsec_${crypto.randomBytes(32).toString('base64')}`;
  mask(hook);
  set.push({ name: 'SEND_SMS_HOOK_SECRETS', value: hook });
  patch.hook_send_sms_secrets = hook;
  console.log('Send SMS hook: new signing secret.');
}

const sql = (query) => api('POST', '/database/query', { query });
const lit = (v) => `'${String(v).replaceAll("'", "''")}'`;
const vaultRows = await sql("select name from vault.secrets where name in ('send_messages_url', 'send_messages_secret')");
if (!names.has('SEND_MESSAGES_SECRET') || (vaultRows ?? []).length < 2) {
  const v = crypto.randomBytes(32).toString('hex');
  mask(v);
  set.push({ name: 'SEND_MESSAGES_SECRET', value: v });
  const put = (name, value) => `
    if exists (select 1 from vault.secrets where name = ${lit(name)}) then
      perform vault.update_secret((select id from vault.secrets where name = ${lit(name)}), ${lit(value)});
    else perform vault.create_secret(${lit(value)}, ${lit(name)}); end if;`;
  // The secret goes in first, so the cron job never sees a Vault value the function doesn't know yet.
  await api('POST', '/secrets', [{ name: 'SEND_MESSAGES_SECRET', value: v }]);
  await sql(`do $$ begin ${put('send_messages_url', `https://${ref}.supabase.co/functions/v1/send-messages`)}
    ${put('send_messages_secret', v)} end $$;`);
  console.log('Bulk sending: send job secret and Vault entries set (pg_cron now calls send-messages every minute).');
} else console.log('Bulk sending: already set up, left alone.');

await api('POST', '/secrets', set);
console.log(`Function secrets set: ${set.map((s) => s.name).join(', ')}`);
await api('PATCH', '/config/auth', patch);
console.log(`Auth: site ${SITE}, phone sign-in on, codes 6 digits / 10 min, SMS hook -> send-sms.`);

// Passkeys are a Supabase beta: a failure here is reported but doesn't fail the deploy.
try {
  const rp = process.env.PASSKEY_RP_ID || auth.webauthn_rp_id || 'pledges-8xs.pages.dev';
  const fits = (o) => { try { const h = new URL(o).hostname; return h === rp || h.endsWith(`.${rp}`); } catch { return false; } };
  const wanted = [`https://${rp}`, ...(rp === 'pledges-8xs.pages.dev' ? ['https://supabase-preview.pledges-8xs.pages.dev'] : []),
    ...(process.env.PASSKEY_ORIGINS ?? '').split(','), ...String(auth.webauthn_rp_origins ?? '').split(',')];
  const origins = [...new Set(wanted.map((o) => o.trim().replace(/\/$/, '')).filter(fits))].slice(0, 5);
  await api('PATCH', '/config/auth', {
    passkey_enabled: true,
    webauthn_rp_display_name: 'Velaro Events',
    webauthn_rp_id: rp,
    webauthn_rp_origins: origins.join(','),
  });
  console.log(`Passkeys: on for ${rp} (${origins.join(', ')}).`);
} catch (e) {
  console.log(`::warning::Passkeys not switched on: ${e.message}`);
}
console.log(auth.smtp_host ? `Email sending: ${auth.smtp_host}` : 'Email sending: not set yet. Enter it on the Super admin page (Email sending).');

try {
  await api('PATCH', '/config/auth', authEmailConfig());
  console.log('Sign-in emails: Velaro Events templates (Swahili + English) set.');
} catch (e) {
  const why = auth.smtp_host ? e.message : 'Supabase only accepts custom email templates once email sending (SMTP) is set up';
  console.log(`::warning::Sign-in emails not branded yet: ${why}. Saving SMTP on the Super admin page applies them.`);
}
