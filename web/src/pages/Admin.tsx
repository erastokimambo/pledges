import { useEffect, useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, Stack, TextField, Typography, Chip } from '@mui/material';
import { API_URL, LIVE, MODE, store } from '../data';
import { idToken } from '../auth/AuthContext';
import { useCollection } from '../data/hooks';
import { DataTable, PageHeader, date } from '../components/ui';
import { resetDemo } from '../data/local';
import AdminPricing from './AdminPricing';
import AdminOrders from './AdminOrders';
import { PLAN_IDS, planOf } from '../domain/plans';
import type { PlanId } from '../domain/types';

// Integration keys are entered here, never in the code or in GitHub.
// The browser only ever sends a key to the API, which encrypts it and stores it;
// afterwards only the last four characters come back.
type Field = { key: string; label: string; secret?: boolean; help?: string };
const PROVIDERS: { id: string; name: string; canTest?: boolean; fields: Field[] }[] = [
  { id: 'sms', name: 'Beem Africa SMS', canTest: true, fields: [
    { key: 'apiKey', label: 'API key', secret: true },
    { key: 'secretKey', label: 'Secret key', secret: true },
    { key: 'senderId', label: 'Sender name', help: 'Leave empty to use Mdala. Must be approved in Beem.' },
  ] },
  { id: 'whatsapp', name: 'WhatsApp Business API', canTest: true, fields: [
    { key: 'accessToken', label: 'Access token', secret: true },
    { key: 'phoneNumberId', label: 'Phone number ID' },
    { key: 'verifyToken', label: 'Webhook verify token', secret: true },
  ] },
  { id: 'payments', name: 'Payment aggregator (later)', fields: [
    { key: 'clientId', label: 'Client ID' },
    { key: 'clientSecret', label: 'Client secret', secret: true },
  ] },
];

type Masked = Record<string, Record<string, string>>; // provider -> field -> "••••1234"

async function api(path: string, init?: RequestInit, otp?: string) {
  const token = await idToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(otp ? { 'X-OTP': otp } : {}), ...init?.headers },
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json();
}

export default function Admin() {
  const { rows: events } = useCollection('events', null);
  const [masked, setMasked] = useState<Masked>({});
  const [draft, setDraft] = useState<Record<string, Record<string, string>>>({});
  const [otp, setOtp] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const [msg, setMsg] = useState<{ sev: 'success' | 'error' | 'info'; text: string } | null>(null);
  const live = LIVE && !!API_URL;

  useEffect(() => { if (live) api('/admin/integrations').then(setMasked).catch((e) => setMsg({ sev: 'error', text: String(e.message) })); }, [live]);

  async function save(provider: string) {
    try {
      const out = await api(`/admin/integrations/${provider}`, { method: 'PUT', body: JSON.stringify(draft[provider] ?? {}) }, otp);
      setMasked({ ...masked, [provider]: out });
      setDraft({ ...draft, [provider]: {} });
      setMsg({ sev: 'success', text: 'Saved and encrypted.' });
    } catch (e) {
      setMsg({ sev: 'error', text: (e as Error).message });
    }
  }

  async function sendTest(provider: string) {
    try {
      await api(`/admin/integrations/${provider}/test`, { method: 'POST', body: JSON.stringify({ phone: testPhone }) }, otp);
      setMsg({ sev: 'success', text: `Test message sent to ${testPhone}.` });
    } catch (e) {
      setMsg({ sev: 'error', text: (e as Error).message });
    }
  }

  return (
    <>
      <PageHeader title="Super admin" subtitle="Customers, events, public prices and integration keys." />
      {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)} sx={{ mb: 2 }}>{msg.text}</Alert>}

      <Typography variant="subtitle2" sx={{ mb: 1 }}>Customer payments</Typography>
      <Box sx={{ mb: 3 }}><AdminOrders events={events} /></Box>

      <Typography variant="subtitle2" sx={{ mb: 1 }}>Public prices</Typography>
      <AdminPricing />

      <Typography variant="subtitle2" sx={{ mb: 1 }}>Integration keys</Typography>
      {!live && <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>Keys can be saved once the app runs on Supabase (VITE_DATA_MODE=supabase) with the admin-integrations function deployed.</Alert>}
      <Paper sx={{ p: 3, mb: 3 }}>
        <TextField label="Authenticator code (2FA)" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} sx={{ maxWidth: 240, mb: 3 }}
          helperText="Needed every time a key is saved, changed or tested." />
        <TextField label="Test phone number" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} sx={{ maxWidth: 240, mb: 3, ml: { md: 2 } }}
          placeholder="+2557…" helperText="Where test messages go." />
        <Stack spacing={3}>
          {PROVIDERS.map((p) => (
            <Box key={p.id}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.5 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{p.name}</Typography>
                <Chip label={masked[p.id] ? 'Connected' : 'Not set'} color={masked[p.id] ? 'success' : 'default'} variant="outlined" />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
                {p.fields.map((f) => (
                  <TextField key={f.key} label={f.label} type={f.secret ? 'password' : 'text'} autoComplete="off" placeholder={masked[p.id]?.[f.key] ?? ''}
                    helperText={f.help} value={draft[p.id]?.[f.key] ?? ''} disabled={!live}
                    onChange={(e) => setDraft({ ...draft, [p.id]: { ...draft[p.id], [f.key]: e.target.value } })} />
                ))}
                <Button variant="contained" disabled={!live || otp.length !== 6 || !Object.values(draft[p.id] ?? {}).some(Boolean)} onClick={() => save(p.id)}>Save</Button>
                {p.canTest && <Button variant="outlined" disabled={!live || otp.length !== 6 || !masked[p.id] || !testPhone} onClick={() => sendTest(p.id)}>Send test</Button>}
              </Stack>
            </Box>
          ))}
        </Stack>
      </Paper>

      <Typography variant="subtitle2" sx={{ mb: 1 }}>All events</Typography>
      <DataTable
        rows={events}
        columns={[
          { key: 'n', label: 'Event', render: (e) => e.name, text: (e) => e.name },
          { key: 'd', label: 'Date', render: (e) => date(e.date) },
          { key: 's', label: 'Status', render: (e) => e.status },
          {
            key: 'plan', label: 'Plan', render: (e) => (
              <TextField select size="small" value={planOf(e)} disabled={!store.setEventPlan} sx={{ minWidth: 100 }}
                onChange={async (ev) => {
                  const p = ev.target.value as PlanId;
                  if (!confirm(`Put ${e.name} on ${p} without a payment?`)) return;
                  try { await store.setEventPlan!(e.id, p); setMsg({ sev: 'success', text: `${e.name} is now on ${p}.` }); }
                  catch (err) { setMsg({ sev: 'error', text: (err as Error).message }); }
                }}>
                {PLAN_IDS.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
              </TextField>
            ),
          },
          { key: 'sms', label: 'SMS credits', align: 'right', render: (e) => e.smsCredits },
          { key: 'wa', label: 'WhatsApp credits', align: 'right', render: (e) => e.whatsappCredits },
          {
            key: 'x', label: '', render: (e) => (
              <Stack direction="row" spacing={1}>
                <Button size="small" onClick={() => store.update('events', e.id, { smsCredits: e.smsCredits + 100 })}>+100 SMS</Button>
                <Button size="small" onClick={() => store.update('events', e.id, { whatsappCredits: e.whatsappCredits + 100 })}>+100 WA</Button>
                <Button size="small" onClick={() => store.update('events', e.id, { status: e.status === 'active' ? 'closed' : 'active' })}>{e.status === 'active' ? 'Close' : 'Reopen'}</Button>
              </Stack>
            ),
          },
        ]}
      />
      {MODE === 'demo' && <Button sx={{ mt: 2 }} color="error" onClick={() => confirm('Reset all demo data?') && resetDemo()}>Reset demo data</Button>}
    </>
  );
}
