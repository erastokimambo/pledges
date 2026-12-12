// Integration secrets, shown like GitHub repository secrets: a list of named values that are write-only
// (after saving, only the last four characters and the save time come back), each marked Required or Optional.
// The Edge Function (supabase/functions/_shared/admin.ts) encrypts them; the keys a provider knows are in
// supabase/functions/_shared/providers.ts (PROVIDER_FIELDS) and must match the `key`s below.
// Labels come from admin.fields.<key> and help from admin.fields.<key>Help in i18n.ts.

export type ProviderId = 'sms' | 'nextsms' | 'whatsapp' | 'payments';
/** SMS gateways: 'sms' is Beem Africa (its id predates NextSMS). The one chosen on the page sends all texts. */
export const SMS_PROVIDERS: ProviderId[] = ['sms', 'nextsms'];
export const gatewayOf = (id: ProviderId) => (id === 'nextsms' ? 'nextsms' : 'beem');

export interface SecretSpec {
  key: string;
  required?: boolean;
  /** Not secret (e.g. a sender name): the value box is plain text. Still stored encrypted. */
  plain?: boolean;
  /** i18n key under admin.fields for a help line, e.g. 'senderHelp'. */
  help?: string;
}

export interface ProviderSpec { id: ProviderId; canTest?: boolean; docs?: string; secrets: SecretSpec[] }

export const PROVIDER_SPECS: ProviderSpec[] = [
  { id: 'sms', canTest: true, docs: 'https://login.beem.africa', secrets: [
    { key: 'apiKey', required: true, help: 'apiKeyHelp' },
    { key: 'secretKey', required: true, help: 'apiKeyHelp' },
    { key: 'senderId', plain: true, help: 'senderHelp' },
    { key: 'endpoint', plain: true, help: 'endpointHelp' },
  ] },
  { id: 'nextsms', canTest: true, docs: 'https://nextsms.co.tz/api-docs', secrets: [
    { key: 'apiToken', required: true, help: 'apiTokenHelp' },
    { key: 'senderId', required: true, plain: true, help: 'nextsmsSenderHelp' },
    { key: 'endpoint', plain: true, help: 'nextsmsEndpointHelp' },
  ] },
  { id: 'whatsapp', canTest: true, secrets: [
    { key: 'accessToken', required: true },
    { key: 'phoneNumberId', required: true, plain: true },
    { key: 'verifyToken' },
  ] },
  { id: 'payments', secrets: [
    { key: 'clientId', required: true, plain: true },
    { key: 'clientSecret', required: true },
  ] },
];

export const specFor = (id: string) => PROVIDER_SPECS.find((p) => p.id === id);

/** What the API returns per secret with ?detail=1. */
export interface SavedSecret { mask: string; updatedAt: string | null }
export type SavedSecrets = Record<string, SavedSecret>;

export interface SecretRow {
  key: string;
  /** Known to the app (has a label and a Required/Optional mark); false for a secret added by hand. */
  known: boolean;
  required: boolean;
  plain: boolean;
  help?: string;
  saved?: SavedSecret;
}

/** Required first, then optional, then extra secrets added by hand (A–Z), like GitHub's list. */
export function secretRows(spec: ProviderSpec, saved: SavedSecrets = {}): SecretRow[] {
  const known: SecretRow[] = spec.secrets.map((s) => ({
    key: s.key, known: true, required: !!s.required, plain: !!s.plain, help: s.help, saved: saved[s.key],
  }));
  const names = new Set(spec.secrets.map((s) => s.key));
  const extra: SecretRow[] = Object.keys(saved).filter((k) => !names.has(k)).sort((a, b) => a.localeCompare(b))
    .map((k) => ({ key: k, known: false, required: false, plain: false, saved: saved[k] }));
  return [...known.filter((r) => r.required), ...known.filter((r) => !r.required), ...extra];
}

/** Required secrets that have no value yet. */
export const missingRequired = (spec: ProviderSpec, saved: SavedSecrets = {}) =>
  spec.secrets.filter((s) => s.required && !saved[s.key]).map((s) => s.key);

/** Same rule as the server: letters, numbers and _, starting with a letter, at most 50. */
export const SECRET_NAME = /^[A-Za-z][A-Za-z0-9_]{0,49}$/;

/** What someone types as a name: spaces and dashes become _, anything else is dropped. */
export const cleanSecretName = (s: string) => s.trim().replace(/[\s-]+/g, '_').replace(/[^A-Za-z0-9_]/g, '').slice(0, 50);
