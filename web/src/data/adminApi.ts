import { API_URL } from './index';
import { idToken } from '../auth/AuthContext';
import { responseError } from '../domain/errors';

/** Calls the super admin API (the "admin" Edge Function) as the signed-in user. `otp` is a fresh authenticator code. */
export async function adminApi<T = unknown>(path: string, init?: RequestInit, otp?: string): Promise<T> {
  const token = await idToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(otp ? { 'X-OTP': otp } : {}), ...init?.headers },
  });
  // Keeps the server's support reference, so the toast and Super admin → Errors show the same one.
  if (!res.ok) throw await responseError(res);
  return res.json();
}
