// Supabase Management API, for the auth settings a super admin changes from the app (email sending).
// Needs PLEDGES_MANAGEMENT_TOKEN (a Supabase access token, set by the deploy workflow).
// https://supabase.com/docs/reference/api/v1-update-auth-service-config

export interface Mgmt {
  getAuthConfig(): Promise<Record<string, unknown>>;
  patchAuthConfig(body: Record<string, unknown>): Promise<void>;
}

/** Project ref from https://<ref>.supabase.co */
export const projectRef = (supabaseUrl: string) => new URL(supabaseUrl).hostname.split('.')[0];

export function mgmtFor(token: string | undefined, ref: string, fetchFn: typeof fetch = fetch): Mgmt | null {
  if (!token) return null;
  const url = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const check = async (res: Response) => {
    if (!res.ok) throw new Error(`Supabase settings ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  };
  return {
    async getAuthConfig() {
      return (await check(await fetchFn(url, { headers }))).json();
    },
    async patchAuthConfig(body) {
      await check(await fetchFn(url, { method: 'PATCH', headers, body: JSON.stringify(body) }));
    },
  };
}

/** The SMTP fields the Super admin page edits: app name -> Management API name. */
export const SMTP_FIELDS: Record<string, string> = {
  host: 'smtp_host', port: 'smtp_port', user: 'smtp_user', pass: 'smtp_pass', adminEmail: 'smtp_admin_email', senderName: 'smtp_sender_name',
};
