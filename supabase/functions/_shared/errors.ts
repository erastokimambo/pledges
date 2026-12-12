// Server failures go to the same error list as the app's (Super admin → Errors), like The Table's server does:
// the person gets a plain answer with a short support reference, the log and the list get the real reason under
// that reference, so "my code is K7Q2MX" finds the exact failure. See supabase/migrations/20261216000000_app_errors.sql.

/** Six characters people can read out on a call (no 0/O, 1/I). Same alphabet as web/src/domain/errors.ts. */
export function newRef(): string {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => a[b % a.length]).join('');
}

export interface ServerError { message: string; action: string; ref: string; raw: string; userId?: string | null }
/** Writes one failure to the list. Must never throw into the caller. */
export type ErrorLog = (x: ServerError) => Promise<unknown>;

type Rpc = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }> };

/** The list, through the service-role client. */
export function errorLogFor(client: Rpc): ErrorLog {
  return async (x) => {
    const { error } = await client.rpc('record_server_error', {
      p_message: x.message, p_action: x.action, p_ref: x.ref, p_raw: x.raw, p_user_id: x.userId ?? null,
    });
    if (error) console.error('error list: could not record', error.message);
  };
}

/**
 * Logs a failure under a new reference (console + the list) and returns the reference for the answer.
 * `message` is what the list shows; the thrown error's own text goes in as the reason.
 */
export async function serverFailure(log: ErrorLog | undefined, e: unknown, action: string, message = 'Server error', userId?: string | null): Promise<string> {
  const ref = newRef();
  const raw = String((e as Error)?.stack ?? (e as Error)?.message ?? e).slice(0, 500);
  console.error(`[pledges] ref ${ref} ${action}:`, e);
  try { await log?.({ message, action, ref, raw, userId }); } catch (err) { console.error('error list: could not record', err); }
  return ref;
}

/**
 * Texts the admin about new errors when public.claim_error_alert says it's time (at most one per 30 minutes,
 * quiet at night: the rules live in the database). Returns true when a text went out. Never throws.
 */
export async function sendErrorAlert(
  claim: () => Promise<{ phone: string; body: string } | null>,
  send: (msg: { phone: string; body: string }) => Promise<unknown>,
): Promise<boolean> {
  try {
    const msg = await claim();
    if (!msg?.phone || !msg.body) return false;
    await send(msg);
    return true;
  } catch (e) {
    console.error('error alert text failed', (e as Error)?.message ?? e);
    return false;
  }
}
