// One-time setup for a super admin:
//   node scripts/setup-2fa.js admin@example.com
// Marks the account as super admin and prints an authenticator link to scan.
// Run with Google credentials for the project (gcloud auth application-default login).
import crypto from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { base32Encode } from '../src/crypto.js';

const email = process.argv[2];
if (!email) { console.error('Usage: node scripts/setup-2fa.js <email>'); process.exit(1); }

initializeApp();
const u = await getAuth().getUserByEmail(email);
await getAuth().setCustomUserClaims(u.uid, { ...(u.customClaims ?? {}), superAdmin: true });
const secret = base32Encode(crypto.randomBytes(20));
await getFirestore().doc(`adminSecrets/${u.uid}`).set({ totpSecret: secret, createdAt: new Date().toISOString() });
console.log(`Super admin set for ${email}.`);
console.log('Add this to Google Authenticator or Authy (scan as QR or paste):');
console.log(`otpauth://totp/Pledges:${encodeURIComponent(email)}?secret=${secret}&issuer=Pledges`);
console.log('Sign out and back in so the new role takes effect.');
process.exit(0);
