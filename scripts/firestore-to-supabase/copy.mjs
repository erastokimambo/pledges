#!/usr/bin/env node
// One-off copy of the Pledges data from Firebase (project pledges-c87df) into Supabase.
//
//   cd scripts/firestore-to-supabase && npm install
//   gcloud auth application-default login          # as the Google account that owns pledges-c87df
//   export SUPABASE_URL=https://zxxhsiklfjsgodenpgqu.supabase.co
//   export SUPABASE_SERVICE_ROLE_KEY=...            # Supabase → Project settings → API (keep it private)
//   node copy.mjs                                   # dry run: reads everything, writes nothing, prints a report
//   node copy.mjs --apply                           # copies accounts and data (safe to run again: it upserts)
//
// Options: --send-queued keeps unsent messages queued (by default they are marked failed so nothing goes out late).
//
// Accounts: every Firebase Auth user gets a Supabase account with the same email and/or phone number.
// Passwords cannot be carried over, so email users choose a new one with "Forgot password"; phone users
// just sign in with a texted code as before. Integration keys are not copied: enter them again on the
// Super admin page (they are encrypted with a new MASTER_KEY).
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createClient } from '@supabase/supabase-js';
import { ORDER, toAuthUser, toRow } from './transform.mjs';

const apply = process.argv.includes('--apply');
const sendQueued = process.argv.includes('--send-queued');
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, FIREBASE_PROJECT_ID = 'pledges-c87df' } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'); process.exit(1); }

initializeApp({ projectId: FIREBASE_PROJECT_ID });
const fs = getFirestore();
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

console.log(apply ? 'Copying Firebase -> Supabase.' : 'Dry run (nothing is written). Add --apply to copy.');

// ---- accounts
const fbUsers = [];
for (let page; ;) {
  const r = await getAuth().listUsers(1000, page);
  fbUsers.push(...r.users);
  if (!(page = r.pageToken)) break;
}
const existing = new Map(); // email or phone -> supabase id
for (let page = 1; ; page++) {
  const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) {
    if (u.email) existing.set(u.email.toLowerCase(), u.id);
    if (u.phone) existing.set(u.phone.replace(/^\+/, ''), u.id);
  }
  if (data.users.length < 1000) break;
}
const uidMap = new Map();
let created = 0, reused = 0;
for (const u of fbUsers) {
  const attrs = toAuthUser(u);
  const known = (attrs.email && existing.get(attrs.email)) || (attrs.phone && existing.get(attrs.phone));
  if (known) { uidMap.set(u.uid, known); reused++; continue; }
  if (!apply) { uidMap.set(u.uid, `new-account-for-${u.uid}`); created++; continue; }
  const { data, error } = await sb.auth.admin.createUser(attrs);
  if (error) { console.warn(`  account ${u.email ?? u.phoneNumber}: ${error.message}`); continue; }
  uidMap.set(u.uid, data.user.id);
  created++;
}
console.log(`Accounts: ${fbUsers.length} in Firebase, ${reused} already in Supabase, ${created} ${apply ? 'created' : 'to create'}.`);

// ---- data
const eventIds = new Set();
const droppedFields = new Map();
for (const [coll, table] of ORDER) {
  const snap = await fs.collection(coll).get();
  const rows = [];
  let orphans = 0;
  for (const d of snap.docs) {
    const { row, dropped } = toRow(table, d.id, d.data(), uidMap, { sendQueued });
    dropped.forEach((f) => droppedFields.set(`${coll}.${f}`, (droppedFields.get(`${coll}.${f}`) ?? 0) + 1));
    if (table === 'events') eventIds.add(row.id);
    else if (table !== 'audit' && !eventIds.has(row.event_id)) { orphans++; continue; }
    rows.push(row);
  }
  if (apply) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from(table).upsert(rows.slice(i, i + 500));
      if (error) throw new Error(`${table}: ${error.message}`);
    }
  }
  console.log(`${table.padEnd(13)} ${String(rows.length).padStart(6)} rows${orphans ? `, ${orphans} skipped (their event no longer exists)` : ''}`);
}

// ---- site settings (public prices)
const settings = await fs.collection('settings').get();
for (const d of settings.docs) {
  if (apply) {
    const { error } = await sb.from('settings').upsert({ key: d.id, value: d.data(), updated_at: new Date().toISOString() });
    if (error) throw new Error(`settings: ${error.message}`);
  }
}
console.log(`settings      ${String(settings.size).padStart(6)} rows`);

if (droppedFields.size) console.log('Fields with no column (not copied):', Object.fromEntries(droppedFields));
console.log(apply ? 'Done.' : 'Dry run finished. Run again with --apply to copy.');
process.exit(0);
