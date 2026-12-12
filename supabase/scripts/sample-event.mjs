#!/usr/bin/env node
// Adds (or removes) one clearly-labelled sample event on the live app, for showing the product to clients:
// "Sample: Harusi ya Noel & Winnie", owned by a super admin, with contributors, pledges, payments, a budget with
// vendors (venue, catering, drinks…), committee, meetings, invitation cards in every state, sent messages and a theme.
//
//   node supabase/scripts/sample-event.mjs load      # replaces the sample event (removes the old copy first)
//   node supabase/scripts/sample-event.mjs remove    # deletes it and everything under it
//   node supabase/scripts/sample-event.mjs sql load  # only prints the SQL (paste into the Supabase SQL editor)
//
// Env: SUPABASE_ACCESS_TOKEN + PROJECT_REF (runs the SQL through the Management API; the "Sample event"
// GitHub workflow sets both). SAMPLE_OWNER_EMAIL picks the owner account; default: the oldest owner super admin.
//
// Safety: every phone number is fake (+255 700 000 xxx), nothing is queued (messages are history only: sent or
// failed), automatic messages and thank-yous are left off (no rows), and no orders are made, so billing and the
// Super admin money pages are untouched. The event id is fixed, so "remove" deletes exactly this event.

export const SAMPLE_EVENT_ID = 'sample-harusi-noel-winnie';
const OWNER = '00000000-0000-4000-8000-00000000a11c'; // placeholder, swapped for the real owner id in SQL

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function checkChar(body) {
  let sum = 0, double = true;
  for (let i = body.length - 1; i >= 0; i--) {
    let v = ALPHABET.indexOf(body[i]);
    if (double) { v *= 2; v = Math.floor(v / 32) + (v % 32); }
    sum += v; double = !double;
  }
  return ALPHABET[(32 - (sum % 32)) % 32];
}
/** Same card code as web/src/domain/cardCode.ts: 7 random characters + a check character. */
function cardCode() {
  const body = Array.from(crypto.getRandomValues(new Uint8Array(7)), (b) => ALPHABET[b % 32]).join('');
  return body + checkChar(body);
}

let seq = 0;
const id = (p) => `smp_${p}_${(++seq).toString(36).padStart(3, '0')}`;
const DAY = 86400000;
const iso = (d) => new Date(d).toISOString();
const ago = (days, hour = 10) => { const d = new Date(Date.now() - days * DAY); d.setUTCHours(hour - 3, 0, 0, 0); return d.toISOString(); };
const dayOf = (offset) => iso(Date.now() + offset * DAY).slice(0, 10);
const phone = (n) => `+255700000${String(n).padStart(3, '0')}`;

export function buildSample(now = Date.now()) {
  seq = 0;
  const E = SAMPLE_EVENT_ID;
  const eventDate = dayOf(70);
  const name = 'Sample: Harusi ya Noel & Winnie';
  const venue = 'Golden Tulip Hall, Masaki, Dar es Salaam';
  const t = iso(now - 45 * DAY);

  const events = [{
    id: E, name, type: 'wedding', date: eventDate, venue, owner_id: OWNER, member_ids: [OWNER], status: 'active',
    plan: 'plus', sms_credits: 412, whatsapp_credits: 0,
    custom_roles: [{ id: 'c_usafiri', name: 'Usafiri' }, { id: 'c_mapambo', name: 'Mapambo' }],
    theme: {
      name: 'Emerald & Gold',
      colors: [{ name: 'Emerald', hex: '#0B4F3E' }, { name: 'Gold', hex: '#D4AF37' }, { name: 'Ivory', hex: '#FAF8F5' }],
      dressCode: 'Wanaume: suti nyeusi, tai ya dhahabu. Wanawake: kitenge cha kijani (emerald).',
      notes: 'Maua meupe na ya dhahabu kwenye jukwaa.',
    },
    created_at: t,
  }];

  // Committee: the owner (the real account) plus invited people with fake numbers who have not joined.
  const members = [
    { id: `${E}___OWNER_EMAIL__`, event_id: E, user_id: OWNER, email: '__OWNER_EMAIL__', name: '__OWNER_NAME__', role: 'owner', roles: ['owner'], phone: '', created_at: t },
  ];
  const committee = [
    ['Mzee Joseph Lyimo', 'chairperson', ['chairperson']],
    ['Anna Massawe', 'treasurer', ['treasurer']],
    ['Daniel Shirima', 'secretary', ['secretary', 'c_usafiri']],
    ['Halima Juma', 'member', ['member', 'c_mapambo']],
    ['Godfrey Minja', 'member', ['member']],
  ];
  committee.forEach(([n, role, roles], i) =>
    members.push({ id: `${E}_${phone(201 + i)}`, event_id: E, user_id: null, email: '', phone: phone(201 + i), name: n, role, roles, created_at: t }));

  // Contributors: name, group, pledged, paid, card type, card state.
  // Card state: [opened days ago | null, rsvp, whatsapp shared]
  const people = [
    ['Baba Noel (Peter Kessy)', 'family', 2_000_000, 2_000_000, 'family', [30, 'yes', true]],
    ['Mama Winnie (Grace Mollel)', 'in_laws', 1_500_000, 1_000_000, 'family', [28, 'yes', true]],
    ['Emmanuel Kessy', 'family', 800_000, 800_000, 'double', [20, 'yes', false]],
    ['Neema Kessy', 'family', 500_000, 250_000, 'double', [19, 'maybe', false]],
    ['Robert Mollel', 'in_laws', 700_000, 700_000, 'double', [18, 'yes', true]],
    ['Esther Laizer', 'in_laws', 300_000, 0, 'double', [15, 'pending', false]],
    ['Brian Temba', 'friends', 200_000, 200_000, 'single', [14, 'yes', false]],
    ['Faraja Mwakyusa', 'friends', 150_000, 50_000, 'single', [12, 'maybe', false]],
    ['Kelvin Ngowi', 'friends', 250_000, 0, 'double', [11, 'no', false]],
    ['Upendo Swai', 'friends', 100_000, 100_000, 'single', [9, 'yes', true]],
    ['Ibrahim Salum', 'colleagues', 300_000, 150_000, 'double', [8, 'yes', false]],
    ['Lucy Mrema', 'colleagues', 200_000, 0, 'single', [6, 'pending', false]],
    ['Paulo Mbwambo', 'colleagues', 150_000, 150_000, 'single', [null, 'pending', false]],
    ['Agnes Komba', 'colleagues', 250_000, 100_000, 'double', [5, 'yes', false]],
    ['Mchungaji Elia Sumari', 'church', 500_000, 500_000, 'double', [4, 'yes', true]],
    ['Mama Rose Kimaro', 'church', 100_000, 0, 'single', [null, 'pending', false]],
    ['Josephine Tarimo', 'church', 150_000, 75_000, 'single', [3, 'pending', false]],
    ['Hassan Mfinanga', 'friends', 400_000, 0, 'double', [null, 'pending', false]],
    ['Winfrida Lyimo', 'family', 600_000, 600_000, 'double', [2, 'yes', false]],
    ['Samwel Urassa', 'other', 100_000, 0, 'single', [null, 'pending', false]],
    ['Beatrice Ndosi', 'in_laws', 350_000, 350_000, 'double', [1, 'no', false]],
    ['Cosmas Mushi', 'colleagues', 0, 0, 'single', [null, 'pending', false]],
  ];
  const methods = ['mpesa', 'mixx', 'airtel', 'mpesa', 'halopesa', 'bank', 'cash'];
  const contacts = [], pledges = [], payments = [], cards = [], messages = [];
  people.forEach(([n, group, pledged, paid, type, [opened, rsvp, shared]], i) => {
    const contactId = id('con');
    const ph = phone(101 + i);
    contacts.push({ id: contactId, event_id: E, name: n, phone: ph, group, created_at: t });
    let pledgeId = null;
    if (pledged) {
      pledgeId = id('plg');
      pledges.push({ id: pledgeId, event_id: E, contact_id: contactId, amount: pledged, pledged_on: dayOf(-40 + i), due_on: dayOf(55), created_at: iso(now - (40 - i) * DAY) });
    }
    // Paid in one or two instalments, spread over the last six weeks so the weekly chart has a shape.
    const parts = paid >= 500_000 && i % 2 === 0 ? [paid / 2, paid / 2] : paid ? [paid] : [];
    parts.forEach((amount, k) => {
      const method = methods[(i + k) % methods.length];
      const days = Math.max(1, 38 - i * 1.6 - k * 9);
      payments.push({
        id: id('pay'), event_id: E, pledge_id: pledgeId, contact_id: contactId, amount, method,
        reference: method === 'cash' ? null : `SMP${(1000 + i * 7 + k).toString(36).toUpperCase()}X${i}${k}`,
        payer_name: n.toUpperCase(), payer_phone: ph, received_at: ago(days, 9 + (i % 9)), status: 'matched',
        source: method === 'cash' ? 'cash' : 'manual', recorded_by: OWNER, created_at: ago(days, 12),
      });
    });
    const code = cardCode();
    const headcount = type === 'family' ? 4 : type === 'double' ? 2 : 1;
    cards.push({
      id: code, code, event_id: E, contact_id: contactId, type, headcount, side: group === 'in_laws' ? 'in_laws' : 'ours',
      rsvp, checked_in: 0, guest_name: n, event_name: name, event_date: eventDate, venue,
      opened_at: opened == null ? null : ago(opened, 19), open_count: opened == null ? 0 : 1 + (i % 4),
      rsvp_at: rsvp === 'pending' || opened == null ? null : ago(Math.max(0, opened - 1), 20),
      whatsapp_shared_at: shared ? ago(32, 18) : null, created_at: ago(33),
    });
    // Message history only (sent or failed). Nothing is queued, so nothing is ever sent.
    const msg = (kind, days, body, status = 'sent', channel = 'sms') => messages.push({
      id: id('msg'), event_id: E, contact_id: contactId, channel, kind, body, status, credits: 1,
      sent_at: status === 'sent' ? ago(days, 10) : null, error: status === 'failed' ? 'Sample: number not reachable' : null, created_at: ago(days, 10),
    });
    msg('pledge_request', 36, `Habari ${n.split(' ')[0]}, karibu kuchangia harusi ya Noel & Winnie. Asante!`);
    if (!shared) msg('card', 32, `${n.split(' ')[0]}, umealikwa harusi ya Noel & Winnie. Kadi yako: https://pledges-8xs.pages.dev/c/${code}`, i === 19 ? 'failed' : 'sent');
    if (pledged > paid && i % 2 === 0) msg('reminder', 7, `Habari ${n.split(' ')[0]}, ukumbusho wa ahadi yako ya harusi ya Noel & Winnie. Asante!`);
    if (paid && paid === pledged && i < 6) msg('thank_you', 3, `Asante ${n.split(' ')[0]} kwa mchango wako wa harusi ya Noel & Winnie. Mungu akubariki!`);
  });

  // Budget, with vendor details (fake numbers), a catering line priced per plate, and payment history.
  const budget = [
    { category: 'venue', description: 'Ukumbi, viti na meza (wageni 350)', vendor: 'Golden Tulip Hall', agreed: 6_000_000, paid: 3_000_000, host: 1_000_000,
      vendor_contact: 'Rehema Mushi', vendor_location: 'Masaki, Dar es Salaam', vendor_email: 'events@goldentulip.example', vendor_notes: 'Malipo ya awali 50%, salio wiki 2 kabla.', includes: ['tables', 'sound'] },
    { category: 'catering', description: 'Chakula cha buffet', vendor: 'Mama Zawadi Catering', agreed: 5_250_000, paid: 1_500_000, host: 0,
      vendor_contact: 'Mama Zawadi', vendor_location: 'Sinza, Dar es Salaam', price_per_plate: 15_000, guests: 350,
      headcount_due_on: dayOf(63), includes: ['food', 'staff', 'plates'], tasting_on: dayOf(20) },
    { category: 'drinks', description: 'Vinywaji baridi na maji', vendor: 'Kilimanjaro Drinks', agreed: 1_400_000, paid: 0, host: 0, vendor_contact: 'Frank Moshi', vendor_location: 'Kariakoo' },
    { category: 'decoration', description: 'Jukwaa, maua na taa', vendor: 'Bloom Decor', agreed: 2_200_000, paid: 800_000, host: 0,
      vendor_contact: 'Rose Kweka', vendor_location: 'Mikocheni, Dar es Salaam', vendor_notes: 'Rangi: emerald na dhahabu.' },
    { category: 'mc', description: 'MC wa sherehe', vendor: 'MC Bonge', agreed: 900_000, paid: 400_000, host: 0, vendor_contact: 'MC Bonge', vendor_whatsapp: false, vendor_location: 'Kinondoni' },
    { category: 'sound', description: 'Muziki na DJ', vendor: 'DJ Sound Pro', agreed: 700_000, paid: 0, host: 0, vendor_contact: 'Ally DJ', vendor_location: 'Mbezi' },
    { category: 'photography', description: 'Picha na video', vendor: 'Lens Studio', agreed: 1_500_000, paid: 500_000, host: 500_000,
      vendor_contact: 'Joseph Lema', vendor_location: 'Masaki', vendor_email: 'hello@lensstudio.example' },
    { category: 'cake', description: 'Keki ya ngazi 3', vendor: 'Sweet Layers', agreed: 450_000, paid: 0, host: 0, vendor_contact: 'Aisha Said', vendor_location: 'Upanga' },
    { category: 'transport', description: 'Magari ya maharusi na basi la wageni', vendor: 'Dar Luxury Cars', agreed: 1_100_000, paid: 0, host: 0, vendor_contact: 'Hamisi Kombo', vendor_location: 'Ubungo' },
    { category: 'dress', description: 'Shela na suti', vendor: null, agreed: 2_000_000, paid: 2_000_000, host: 2_000_000 },
  ];
  const budget_items = [], vendor_payments = [];
  budget.forEach((b, i) => {
    const itemId = id('bud');
    budget_items.push({
      id: itemId, event_id: E, category: b.category, description: b.description, vendor: b.vendor,
      agreed_amount: b.agreed, paid_amount: b.paid, host_paid: b.host, balance_due_on: dayOf(56),
      vendor_contact: b.vendor_contact ?? null, vendor_phone: b.vendor ? phone(301 + i) : null, vendor_whatsapp: b.vendor_whatsapp ?? !!b.vendor,
      vendor_location: b.vendor_location ?? null, vendor_email: b.vendor_email ?? null, vendor_notes: b.vendor_notes ?? null,
      price_per_plate: b.price_per_plate ?? null, guests: b.guests ?? null, headcount_due_on: b.headcount_due_on ?? null,
      headcount_confirmed: false, includes: b.includes ?? null, tasting_on: b.tasting_on ?? null, created_at: t,
    });
    // History adds up to paid_amount: hosts' part first, the rest from pledge money.
    if (b.host) vendor_payments.push({ id: id('vpy'), event_id: E, budget_item_id: itemId, amount: b.host, paid_on: dayOf(-30 + i), source: 'hosts', method: 'cash', note: 'Wazazi walilipa', created_by: OWNER, created_at: ago(30 - i) });
    if (b.paid > b.host) vendor_payments.push({ id: id('vpy'), event_id: E, budget_item_id: itemId, amount: b.paid - b.host, paid_on: dayOf(-14 + i), source: 'pledges', method: 'mpesa', reference: `SMPV${i}`, note: 'Malipo ya awali', created_by: OWNER, created_at: ago(14 - i) });
  });

  // Money in that is not a pledge: the hosts' own lump sums.
  const money_in = [
    { id: id('min'), event_id: E, amount: 2_000_000, source: 'hosts', from_name: 'Noel (bwana harusi)', received_on: dayOf(-35), method: 'bank', reference: 'SMPBANK1', note: 'Mchango wa maharusi', created_by: OWNER, created_at: ago(35) },
    { id: id('min'), event_id: E, amount: 500_000, source: 'other', from_name: 'Kikundi cha Vicoba', received_on: dayOf(-12), method: 'cash', note: 'Zawadi ya kikundi', created_by: OWNER, created_at: ago(12) },
  ];

  // Meetings around today: held, cancelled and coming up, in person and online.
  const memIds = members.map((m) => m.id);
  const at = (days, hour, min = 0) => { const d = new Date(now + days * DAY); d.setUTCHours(hour - 3, min, 0, 0); return d.toISOString(); };
  const m = (title, startsAt, status, extra = {}) => ({ id: id('mtg'), event_id: E, title, starts_at: startsAt, status, place: '', agenda: '', minutes: '', attendee_ids: [], actions: [], video_url: '', created_by: OWNER, created_at: t, ...extra });
  const meetings = [
    m('Kikao cha kwanza', at(-40, 18), 'held', { place: 'Nyumbani kwa Mzee Lyimo, Mbezi Beach',
      agenda: '1. Tarehe na ukumbi\n2. Bajeti ya awali\n3. Kamati na majukumu',
      minutes: 'Tumekubaliana tarehe na ukumbi wa Golden Tulip. Bajeti ya awali TZS 21m. Mweka hazina atafungua namba ya michango.',
      attendee_ids: memIds.slice(0, 5), actions: [{ id: id('act'), text: 'Fungua namba ya M-Pesa ya michango', ownerId: memIds[2], due: dayOf(-33), done: true }] }),
    m('Kikao cha bajeti', at(-21, 19), 'held', { video_url: 'https://meet.google.com/abc-defg-hij',
      agenda: 'Kupitia bajeti ya ukumbi na chakula.', minutes: 'Ukumbi TZS 6m, chakula TZS 15,000 kwa sahani, wageni 350.',
      attendee_ids: memIds.slice(0, 4), actions: [
        { id: id('act'), text: 'Kupata bei ya pili ya chakula', ownerId: memIds[1], due: dayOf(4), done: false },
        { id: id('act'), text: 'Kutuma ukumbusho kwa waliochangia nusu', ownerId: memIds[3], due: dayOf(6), done: false },
      ] }),
    m('Kikao na MC', at(-6, 17, 30), 'cancelled', { place: 'Golden Tulip café', agenda: 'Ratiba ya sherehe.' }),
    m('Kikao cha kamati', at(2, 19), 'scheduled', { video_url: 'https://meet.google.com/abc-defg-hij', agenda: '1. Michango iliyopokelewa\n2. Kadi za mwaliko\n3. Usafiri wa wageni' }),
    m('Kikao na wapambaji', at(9, 16), 'scheduled', { place: 'Bloom Decor, Mikocheni', agenda: 'Rangi na maua ya jukwaa.' }),
    m('Mapitio ya bajeti', at(23, 20), 'scheduled', { video_url: 'https://us02web.zoom.us/j/81234567890', agenda: 'Kulinganisha bajeti na michango.' }),
    m('Kikao cha mwisho', at(63, 18), 'scheduled', { place: 'Golden Tulip Hall', agenda: 'Ratiba ya siku, idadi ya wageni kwa mpishi, kadi.' }),
  ];

  const audit = [
    ['event.create', name, 45], ['contacts.import', '22 contributors', 40], ['budget.update', 'Golden Tulip Hall', 30],
    ['cards.create', '22 cards', 33], ['payment.record', 'Baba Noel (Peter Kessy)', 25], ['meeting.create', 'Kikao cha kamati', 5],
  ].map(([action, target, days]) => ({ id: id('aud'), event_id: E, actor_id: OWNER, action, target, created_at: ago(days) }));

  return { events, members, contacts, pledges, payments, budget_items, vendor_payments, money_in, cards, messages, meetings, audit };
}

const dollar = (s) => { let tag = 'j'; while (s.includes(`$${tag}$`)) tag += 'j'; return `$${tag}$${s}$${tag}$`; };

export function removeSql() {
  return `delete from public.audit where event_id = '${SAMPLE_EVENT_ID}';\ndelete from public.events where id = '${SAMPLE_EVENT_ID}';\n`;
}

/** SQL that replaces the sample event in one transaction. Inserts run as the database owner, so no sign-in is needed. */
export function loadSql(ownerEmail) {
  if (ownerEmail && !/^[^\s'@]+@[^\s'@]+$/.test(ownerEmail)) throw new Error('SAMPLE_OWNER_EMAIL does not look like an email');
  const data = buildSample();
  const pick = ownerEmail
    ? `select u.id, lower(coalesce(u.email, '')), coalesce(u.raw_user_meta_data ->> 'name', '') from auth.users u where lower(u.email) = lower('${ownerEmail}')`
    : `select u.id, lower(coalesce(u.email, '')), coalesce(u.raw_user_meta_data ->> 'name', '') from auth.users u where private.is_owner(u.id) order by u.created_at limit 1`;
  const inserts = Object.entries(data).filter(([, rows]) => rows.length).map(([table, rows]) => {
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const list = cols.map((c) => `"${c}"`).join(', ');
    return `  insert into public.${table} (${list})\n    select ${list} from jsonb_populate_recordset(null::public.${table}, pg_temp.fill(${dollar(JSON.stringify(rows))}));`;
  }).join('\n');
  return `begin;
${removeSql()}create temporary table sample_owner (id uuid, email text, name text) on commit drop;
insert into sample_owner ${pick};
do $$ begin
  if not exists (select 1 from sample_owner) then raise exception 'Sample event: owner account not found'; end if;
end $$;
create or replace function pg_temp.fill(j text) returns jsonb language sql as $f$
  -- Names and emails go in JSON-escaped (to_jsonb), so a quote in a name cannot break the data.
  select replace(replace(replace(j, '${OWNER}', o.id::text),
                 '__OWNER_EMAIL__', (select substr(x, 2, length(x) - 2) from (select to_jsonb(o.email)::text) e(x))),
                 '__OWNER_NAME__', (select substr(x, 2, length(x) - 2) from (select to_jsonb(coalesce(nullif(o.name, ''), split_part(o.email, '@', 1)))::text) n(x)))::jsonb
  from sample_owner o
$f$;
${inserts}
commit;
select (select count(*) from public.contacts where event_id = '${SAMPLE_EVENT_ID}') as contacts,
       (select count(*) from public.payments where event_id = '${SAMPLE_EVENT_ID}') as payments,
       (select count(*) from public.cards where event_id = '${SAMPLE_EVENT_ID}') as cards,
       (select count(*) from public.messages where event_id = '${SAMPLE_EVENT_ID}' and status = 'queued') as queued_messages;
`;
}

async function main() {
  const args = process.argv.slice(2);
  const printOnly = args[0] === 'sql';
  const action = printOnly ? args[1] : args[0];
  if (action !== 'load' && action !== 'remove') {
    console.error('Usage: sample-event.mjs [sql] load|remove');
    process.exit(2);
  }
  const sql = action === 'load' ? loadSql(process.env.SAMPLE_OWNER_EMAIL || '') : removeSql();
  if (printOnly) { process.stdout.write(sql); return; }
  const token = process.env.SUPABASE_ACCESS_TOKEN, ref = process.env.PROJECT_REF;
  if (!token || !ref) { console.error('Set SUPABASE_ACCESS_TOKEN and PROJECT_REF (or use "sql" to print the SQL).'); process.exit(1); }
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) { console.error(`Supabase said ${res.status}: ${text.slice(0, 800)}`); process.exit(1); }
  console.log(action === 'load' ? `Sample event loaded: ${text}` : 'Sample event removed.');
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
