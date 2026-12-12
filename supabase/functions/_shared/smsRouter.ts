// Which SMS gateway sends a text, and automatic failover between them.
//
// Kept in integrations row "sms_gateway" (all fields encrypted like any key):
//   order   "nextsms,beem"  priority; the first one is "in use" (field `use` mirrors it for older code)
//   auto    "on" | "off"    on (default): if the gateway in use refuses a text, the next one with keys tries,
//                           and a gateway that works moves to the top. off: only the first one sends.
//   health_<gateway>        JSON { ok, at, error? } from the last test or send that changed it
//
// Only a clear refusal (Refused: bad keys, rejected sender, 4xx) moves on to the next gateway. A timeout or
// dropped connection may still have delivered the text, so it is never sent again through another gateway.
import { encrypt } from './crypto.ts';
import {
  GATEWAY_CARD, gatewayHasKeys, isRefused, Refused, SMS_GATEWAY_SEND, SMS_GATEWAYS,
  type Send, type Settings, type SmsGateway,
} from './providers.ts';
import { settingsFor, type Store } from './store.ts';

export type Health = { ok: boolean; at: string; error?: string };
export interface GatewayState {
  order: SmsGateway[];
  auto: boolean;
  health: Partial<Record<SmsGateway, Health>>;
}
export const ROW = 'sms_gateway';
const isGateway = (g: unknown): g is SmsGateway => (SMS_GATEWAYS as readonly unknown[]).includes(g);
const NAMES: Record<SmsGateway, string> = { beem: 'Beem', nextsms: 'NextSMS' };
export const gatewayName = (g: SmsGateway) => NAMES[g];

/** Reads the row; works with rows saved before the order existed (only `use`). Beem first by default. */
export async function readState(store: Pick<Store, 'integration'>, key: Uint8Array): Promise<GatewayState> {
  const f = await settingsFor(store, key, ROW);
  const listed = String(f.order ?? '').split(',').map((s) => s.trim()).filter(isGateway);
  const first = isGateway(f.use) ? f.use : listed[0] ?? 'beem';
  const order = [...new Set<SmsGateway>([first, ...listed, ...SMS_GATEWAYS])];
  const health: GatewayState['health'] = {};
  for (const g of SMS_GATEWAYS) {
    try { if (f[`health_${g}`]) health[g] = JSON.parse(f[`health_${g}`]); } catch { /* ignore a bad value */ }
  }
  return { order, auto: f.auto !== 'off', health };
}

/** Writes only the given parts, re-reading the row first so a concurrent change to other parts is kept. */
export async function writeState(
  store: Pick<Store, 'integration' | 'saveIntegration'>, key: Uint8Array, patch: Partial<GatewayState>, by: string | null, now = Date.now(),
) {
  const fields = await store.integration(ROW);
  const at = new Date(now).toISOString();
  const put = (k: string, v: string) => { fields[k] = { ...encrypt(key, v), at }; };
  if (patch.order) { put('order', patch.order.join(',')); put('use', patch.order[0]); }
  if (patch.auto != null) put('auto', patch.auto ? 'on' : 'off');
  for (const [g, h] of Object.entries(patch.health ?? {})) if (h) put(`health_${g}`, JSON.stringify(h));
  await store.saveIntegration(ROW, fields, by);
}

export const toTop = (order: SmsGateway[], g: SmsGateway): SmsGateway[] => [g, ...order.filter((x) => x !== g)];

/** Keys for every gateway, by gateway. */
export async function gatewayKeys(store: Pick<Store, 'integration'>, key: Uint8Array): Promise<Record<SmsGateway, Settings>> {
  const out = {} as Record<SmsGateway, Settings>;
  for (const g of SMS_GATEWAYS) out[g] = await settingsFor(store, key, GATEWAY_CARD[g]);
  return out;
}

/**
 * After a Send test: should the tested gateway take over? Yes when switching is automatic, the test worked,
 * and the one in use has no keys or has not been seen working (its last test/send failed, or none yet).
 */
export function shouldTakeOver(state: GatewayState, tested: SmsGateway, keys: Record<SmsGateway, Settings>): boolean {
  const cur = state.order[0];
  if (!state.auto || cur === tested) return false;
  return !gatewayHasKeys(cur, keys[cur]) || !state.health[cur]?.ok;
}

export interface RouterDeps {
  store: Store;
  key: Uint8Array;
  send?: Record<SmsGateway, Send>;
  now?: () => number;
  fetchFn?: typeof fetch;
}

export type Sent = { gateway: SmsGateway };

/**
 * Sends texts through the gateways in priority order. Create one per job run or request: it reads the
 * row once and keeps it in memory, writing back only changes (health flips, a takeover), one at a time.
 */
export function smsRouter(d: RouterDeps) {
  const send = d.send ?? SMS_GATEWAY_SEND;
  const now = d.now ?? Date.now;
  let ready: Promise<{ state: GatewayState; keys: Record<SmsGateway, Settings> }> | null = null;
  const load = () => (ready ??= Promise.all([readState(d.store, d.key), gatewayKeys(d.store, d.key)]).then(([state, keys]) => ({ state, keys })));
  let writes: Promise<unknown> = Promise.resolve();
  const queue = (fn: () => Promise<unknown>) => {
    writes = writes.then(fn).catch((e) => console.error('sms gateway: could not save state', e));
    return writes;
  };

  function note(state: GatewayState, g: SmsGateway, ok: boolean, error?: string) {
    const prev = state.health[g];
    if (prev && prev.ok === ok && (ok || prev.error === error)) return; // unchanged: no write
    const h: Health = { ok, at: new Date(now()).toISOString(), ...(error ? { error: error.slice(0, 300) } : {}) };
    state.health[g] = h;
    queue(() => writeState(d.store, d.key, { health: { [g]: h } }, null, now()));
  }

  return {
    /** Gateways that would be tried, in order (only the first when switching is not automatic). */
    async candidates(): Promise<SmsGateway[]> {
      const { state, keys } = await load();
      const withKeys = state.order.filter((g) => gatewayHasKeys(g, keys[g]));
      return state.auto ? withKeys : withKeys.slice(0, 1).filter((g) => g === state.order[0]);
    },
    /** True when at least one gateway could send. */
    async canSend() { return (await this.candidates()).length > 0; },

    async send(msg: { phone: string; body: string }): Promise<Sent> {
      const { state, keys } = await load();
      const tries = await this.candidates();
      if (!tries.length) throw new Refused(state.auto ? 'No SMS gateway has its keys set' : `${gatewayName(state.order[0])} keys not set`);
      const refusals: string[] = [];
      for (const g of tries) {
        try {
          await send[g]({ ...keys[g], gateway: g }, msg, d.fetchFn);
        } catch (e) {
          const why = String((e as Error)?.message ?? e);
          if (!isRefused(e)) {
            // Might have gone out: stop here, never try another gateway.
            throw new Error(refusals.length ? `${refusals.join('; ')}; then ${why}` : why);
          }
          note(state, g, false, why);
          refusals.push(why);
          continue;
        }
        note(state, g, true);
        const cur = state.order[0];
        if (g !== cur && state.auto) {
          // The one in use refused and this one worked: it takes over, so later texts go here first.
          state.order = toTop(state.order, g);
          const order = state.order;
          queue(async () => {
            await writeState(d.store, d.key, { order }, null, now());
            await d.store.audit(null, 'auto_switch_sms_gateway', `${gatewayName(cur)} → ${gatewayName(g)} (${refusals[0] ?? 'refused'})`.slice(0, 500));
          });
        }
        return { gateway: g };
      }
      throw new Refused(refusals.join('; '));
    },
    /** Waits for state writes (call before the function returns). */
    flush: () => writes,
  };
}
