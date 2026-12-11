// Calls the Pledges Edge Functions as the signed-in user, for things the database rules keep
// away from every client, such as the encrypted integration keys.

export function makeApi(baseUrl: string | undefined, idToken: () => Promise<string>, fetchFn: typeof fetch = fetch) {
  if (!baseUrl) return undefined;
  return async (path: string, init: { method?: string; body?: unknown; otp?: string } = {}) => {
    const res = await fetchFn(`${baseUrl.replace(/\/$/, '')}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await idToken()}`,
        ...(init.otp ? { 'X-OTP': init.otp } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
    return data;
  };
}
