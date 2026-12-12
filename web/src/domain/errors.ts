// One reader for every failure, however the server shaped it ({errors}, {message}, {error}, a Postgres code,
// a dropped connection), turned into a plain answer people can act on. Never a stack trace.

export type ErrorKind = 'network' | 'duplicate' | 'denied' | 'generic' | 'message';

/** The server's own words, whichever field it put them in. */
export function readError(body: unknown): string | null {
  if (!body) return null;
  if (typeof body === 'string') return body;
  const b = body as Record<string, unknown>;
  if (Array.isArray(b.errors) && b.errors.length) {
    return b.errors.map((x) => (typeof x === 'string' ? x : (x as { message?: string })?.message ?? '')).filter(Boolean).join(' ') || null;
  }
  if (b.errors && typeof b.errors === 'object') return Object.values(b.errors as Record<string, unknown>).flat().join(' ') || null;
  for (const k of ['message', 'error_description', 'error', 'msg']) {
    const v = b[k];
    if (typeof v === 'string' && v) return v;
    if (v && typeof v === 'object') { const inner = readError(v); if (inner) return inner; }
  }
  return null;
}

/** Reads a failed fetch Response into an Error carrying the server's words (and its support reference, if any). */
export async function responseError(res: Response): Promise<Error> {
  const body = await res.json().catch(() => null);
  const ref = refOf(body);
  return Object.assign(new Error(readError(body) ?? res.statusText ?? `HTTP ${res.status}`), { status: res.status, ...(ref ? { ref } : {}) });
}

/** The support reference a server answer carried ({ error, ref }), so the person and the error list show the same one. */
export function refOf(e: unknown): string | null {
  const r = (e as { ref?: unknown } | null)?.ref;
  return typeof r === 'string' && /^[A-Z0-9]{4,12}$/i.test(r) ? r.toUpperCase() : null;
}

export function classifyError(e: unknown): { kind: ErrorKind; text: string } {
  const err = e as { code?: string; status?: number; message?: string; name?: string } | null;
  const text = readError(err) ?? String(e ?? '');
  const code = String(err?.code ?? '');
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError' || /failed to fetch|networkerror|load failed|network request failed|fetch failed|timed? ?out/i.test(text)
    || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { kind: 'network', text };
  if (code === '23505' || /duplicate key|already exists/i.test(text)) return { kind: 'duplicate', text };
  if (code === '42501' || err?.status === 403 || /row-level security|permission denied|not allowed|forbidden/i.test(text)) return { kind: 'denied', text };
  // Short, human sentences from our own code and Edge Functions are shown as they are.
  if (text && text.length <= 160 && !/\bat\s+\S+\s*\(|\n\s+at\s|Error:|undefined|null|\{|\[object/.test(text)) return { kind: 'message', text };
  return { kind: 'generic', text };
}

/** A short code shown to the person and written to the console, so support can find the exact failure. */
export function supportRef(): string {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => a[Math.floor(Math.random() * a.length)]).join('');
}
