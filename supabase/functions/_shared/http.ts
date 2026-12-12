// CORS and JSON helpers shared by the functions the web app calls.

export const DEFAULT_ORIGINS = ['https://pledges-8xs.pages.dev', 'http://localhost:5173'];

export function origins(env: string | undefined): string[] {
  const list = (env ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_ORIGINS;
}

/** CORS headers for an allowed origin (any *.pledges-8xs.pages.dev branch preview counts too). */
export function cors(req: Request, allowed: string[]): Record<string, string> {
  const o = req.headers.get('origin') ?? '';
  const ok = allowed.includes('*') || allowed.includes(o) || /^https:\/\/[a-z0-9-]+\.pledges-8xs\.pages\.dev$/.test(o);
  return ok && o
    ? {
      'Access-Control-Allow-Origin': o,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-otp',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      Vary: 'Origin',
    }
    : {};
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
