// Error tracking, the way The Table does it: when the app shows someone an error, it tells Super admin → Errors
// who it was (when known), what they were doing, what they saw and the support reference they were given, so
// support can follow up and "my code is K7Q2MX" finds the exact failure. No outside service.
// Covers failures shown through useFeedback().fail, sign-in failures, pages that crash (ErrorBoundary), scripts
// that break and promises nobody caught. Never sends passwords, codes or what people type, only the name, email
// and phone typed into the sign-in boxes while signed out (signed-in people are known from their session).
// The database keeps the same "left out" lists (supabase/migrations/20261216000000_app_errors.sql).

export type ReportKind = 'crash' | 'failed' | 'signin' | 'answer';
export interface ErrorReport {
  kind: ReportKind;
  message: string;
  action?: string;
  ref?: string | null;
  status?: number | null;
  eventId?: string | null;
}
export interface ReportBody extends ErrorReport {
  source: 'web' | 'android';
  page: string;
  device: string;
  visitor: string;
  name?: string;
  email?: string;
  phone?: string;
}

/** Prompts that are the right answer (the person knows what to do next). */
export const EXPECTED = /^(Enter the 6-digit code|That code isn.t right|Please wait \d+ seconds?)/i;
/** Noise from the visitor's own browser: wallet extensions, translators, in-app browsers, harmless resize loops. */
export const NOISE = /ethereum|web3|solana|phantom|metamask|tronweb|__gCrWeb|__firefox__|webkit\.messageHandlers|chrome-extension:|moz-extension:|safari-(web-)?extension:|_META\.IAB|IABInnerFrame|FBNav|ResizeObserver loop|^(The page broke: |Something didn.t finish: )?(Translation Error|Script error\.?)$/i;

export const ignored = (message: string, action = '') => !message.trim() || EXPECTED.test(message) || NOISE.test(message) || NOISE.test(action);

/** A short device label from the user agent (never the whole string). */
export function deviceOf(ua: string, native = false): string {
  if (native) return 'Velaro Events app (Android)';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\/|Opera/.test(ua) ? 'Opera' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ');
}

/** The event a path is about: /e/<id>/... */
export const eventOf = (path: string): string | null => (path.match(/^\/e\/([^/?#]+)/) ?? [])[1] ?? null;

type Send = (body: ReportBody) => Promise<unknown>;
interface Env {
  send: Send | null;
  native: boolean;
  /** Who the person typed into the sign-in boxes (signed out only). */
  typed(): { name?: string; email?: string; phone?: string };
  now(): number;
}

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
function visitorId(): string {
  let v = store.get('pl-visitor');
  if (!v) { v = Math.random().toString(36).slice(2, 12); store.set('pl-visitor', v); }
  return v;
}

const val = (sel: string) => {
  if (typeof document === 'undefined') return '';
  for (const i of document.querySelectorAll<HTMLInputElement>(sel)) { const v = (i.value || '').trim(); if (v) return v; }
  return '';
};
function typedOnPage() {
  const email = val('input[type="email"], input[autocomplete="email"], input[autocomplete="username"]');
  return {
    name: val('input[autocomplete="name"]'),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    phone: val('input[type="tel"], input[autocomplete="tel"], input[autocomplete="tel-national"]'),
  };
}

let env: Env = { send: null, native: false, typed: typedOnPage, now: () => Date.now() };
/** Called once at start-up with the sender (null in demo mode: errors then only go to the console). */
export function configureReporting(p: Partial<Env>) { env = { ...env, ...p }; }

const recent = new Map<string, number>();
let signedIn = false;
/** The app tells the reporter whether someone is signed in (then nothing typed is sent). */
export function setSignedIn(v: boolean) { signedIn = v; }

/** Sends one error to Super admin → Errors. Never throws; the same error twice within 5 seconds goes once. */
export function report(x: ErrorReport): void {
  try {
    const message = String(x.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const action = String(x.action ?? '').slice(0, 160);
    if (ignored(message, action)) return;
    const key = `${x.kind}|${message}|${action}`;
    const now = env.now();
    if (now - (recent.get(key) ?? 0) < 5000) return;
    recent.set(key, now);
    if (recent.size > 200) recent.clear();
    if (!env.send) return;
    const path = typeof location === 'undefined' ? '' : location.pathname + location.search;
    const body: ReportBody = {
      kind: x.kind, message, action, ref: x.ref ?? null, status: x.status ?? null,
      eventId: x.eventId ?? eventOf(path),
      source: env.native ? 'android' : 'web',
      page: path.slice(0, 160),
      device: deviceOf(typeof navigator === 'undefined' ? '' : navigator.userAgent, env.native),
      visitor: visitorId(),
      ...(signedIn ? {} : env.typed()),
    };
    env.send(body).catch(() => { /* reporting must never cause another error */ });
  } catch { /* never */ }
}

let installed = false;
/** Scripts that break and promises nobody caught, on the whole page. Call once. */
export function installGlobalHandlers(target: Window = window) {
  if (installed) return;
  installed = true;
  target.addEventListener('error', (e: ErrorEvent) => {
    if (!e.message || /^Script error\.?$/.test(e.message)) return;            // other sites' scripts give no detail
    if (e.filename && !String(e.filename).startsWith(target.location.origin)) return;  // an extension's script, not ours
    report({ kind: 'crash', message: `The page broke: ${e.message}`, action: e.filename ? `${String(e.filename).replace(target.location.origin, '')}:${e.lineno}` : '' });
  });
  target.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    const r = e.reason as { message?: string; name?: string; reported?: boolean } | undefined;
    if (!r || r.reported) return;
    const m = r.message || String(r);
    if (!m || r.name === 'AbortError' || /AbortError|The user aborted|Failed to fetch|NetworkError|Load failed/i.test(m)) return;
    report({ kind: 'failed', message: `Something didn't finish: ${m}` });
  });
}
