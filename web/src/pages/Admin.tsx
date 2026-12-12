import { useEffect, useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, Stack, TextField, Typography, Chip } from '@mui/material';
import { API_URL, LIVE, MODE, store } from '../data';
import { adminApi } from '../data/adminApi';
import { useCollection } from '../data/hooks';
import { DataTable, PageHeader, date } from '../components/ui';
import { useFeedback } from '../components/feedback';
import { PhoneField } from '../components/fields';
import { normalizePhone } from '../domain/phone';
import { resetDemo } from '../data/local';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import AdminPricing from './AdminPricing';
import AdminOrders from './AdminOrders';
import AdminVendors from './AdminVendors';
import AdminSetup from './AdminSetup';
import { adminPath } from '../site/host';
import { ADMIN_SECTIONS, type AdminSectionId as SectionId } from './adminSections';
import { PLAN_IDS, planOf } from '../domain/plans';
import type { PlanId } from '../domain/types';

// Integration keys are entered here, never in the code or in GitHub.
// The browser only ever sends a key to the API, which encrypts it and stores it;
// afterwards only the last four characters come back.
// Labels come from admin.providers.<id> and admin.fields.<key> in i18n.ts.
type Field = { key: string; secret?: boolean; help?: string };
const PROVIDERS: { id: string; canTest?: boolean; fields: Field[] }[] = [
  { id: 'sms', canTest: true, fields: [
    { key: 'apiKey', secret: true },
    { key: 'secretKey', secret: true },
    { key: 'senderId', help: 'senderHelp' },
  ] },
  { id: 'whatsapp', canTest: true, fields: [
    { key: 'accessToken', secret: true },
    { key: 'phoneNumberId' },
    { key: 'verifyToken', secret: true },
  ] },
  { id: 'payments', fields: [
    { key: 'clientId' },
    { key: 'clientSecret', secret: true },
  ] },
];


type Masked = Record<string, Record<string, string>>; // provider -> field -> "••••1234"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const api = (path: string, init?: RequestInit, otp?: string) => adminApi<any>(path, init, otp);

export default function Admin() {
  const { t } = useTranslation();
  const { section } = useParams();
  const { rows: events } = useCollection('events', null);
  const [masked, setMasked] = useState<Masked>({});
  const [draft, setDraft] = useState<Record<string, Record<string, string>>>({});
  const [otp, setOtp] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const fb = useFeedback();
  // Outcomes go to the toast region, never a banner that pushes the page down.
  const setMsg = (m: { sev: 'success' | 'error' | 'info'; text: string } | null) => { if (m) fb.toast({ kind: m.sev, text: m.text }); };
  const live = LIVE && !!API_URL;

  useEffect(() => { if (live) api('/admin/integrations').then(setMasked).catch((e) => setMsg({ sev: 'error', text: String(e.message) })); }, [live]);

  async function save(provider: string) {
    try {
      const out = await api(`/admin/integrations/${provider}`, { method: 'PUT', body: JSON.stringify(draft[provider] ?? {}) }, otp);
      setMasked({ ...masked, [provider]: out });
      setDraft({ ...draft, [provider]: {} });
      setMsg({ sev: 'success', text: t('admin.saved') });
    } catch (e) {
      setMsg({ sev: 'error', text: (e as Error).message });
    }
  }

  async function sendTest(provider: string) {
    try {
      await api(`/admin/integrations/${provider}/test`, { method: 'POST', body: JSON.stringify({ phone: normalizePhone(testPhone) ?? testPhone }) }, otp);
      setMsg({ sev: 'success', text: t('admin.testSent', { phone: testPhone }) });
    } catch (e) {
      setMsg({ sev: 'error', text: (e as Error).message });
    }
  }

  const current = ADMIN_SECTIONS.find((s) => s.id === section);
  if (!current) return <Navigate to={adminPath('events')} replace />;
  const is = (id: SectionId) => current.id === id;
  const otpField = (
    <TextField label={t('admin.otp')} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} sx={{ maxWidth: 240, mb: 3 }}
      helperText={t('admin.otpHelp')} />
  );

  return (
    <>
      <PageHeader title={t(`admin.${current.labelKey}`)} subtitle={t('nav.admin')} />

      {is('orders') && <Box sx={{ mb: 3 }}><AdminOrders events={events} /></Box>}

      {is('vendors') && <AdminVendors events={events} />}

      {is('prices') && <AdminPricing />}

      {is('setup') && (live ? <><Box>{otpField}</Box><AdminSetup otp={otp} onMessage={setMsg} /></>
        : <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>{t('admin.notLive')}</Alert>)}

      {is('keys') && <>
      {!live && <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>{t('admin.notLive')}</Alert>}
      <Paper sx={{ p: 3, mb: 3 }}>
        {otpField}
        <PhoneField label={t('admin.testPhone')} value={testPhone} onChange={setTestPhone} sx={{ maxWidth: 300, mb: 3, ml: { md: 2 } }}
          helperText={t('admin.testPhoneHelp')} />
        <Stack spacing={3}>
          {PROVIDERS.map((p) => (
            <Box key={p.id}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.5 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{t(`admin.providers.${p.id}`)}</Typography>
                <Chip label={masked[p.id] ? t('admin.connected') : t('admin.notSet')} color={masked[p.id] ? 'success' : 'default'} variant="outlined" />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
                {p.fields.map((f) => (
                  <TextField key={f.key} label={t(`admin.fields.${f.key}`)} type={f.secret ? 'password' : 'text'} autoComplete="off" placeholder={masked[p.id]?.[f.key] ?? ''}
                    helperText={f.help && t(`admin.fields.${f.help}`)} value={draft[p.id]?.[f.key] ?? ''} disabled={!live}
                    onChange={(e) => setDraft({ ...draft, [p.id]: { ...draft[p.id], [f.key]: e.target.value } })} />
                ))}
                <Button variant="contained" disabled={!live || otp.length !== 6 || !Object.values(draft[p.id] ?? {}).some(Boolean)} onClick={() => save(p.id)}>{t('common.save')}</Button>
                {p.canTest && <Button variant="outlined" disabled={!live || otp.length !== 6 || !masked[p.id] || !testPhone} onClick={() => sendTest(p.id)}>{t('admin.sendTest')}</Button>}
              </Stack>
            </Box>
          ))}
        </Stack>
      </Paper>
      </>}

      {is('events') && <>
      <DataTable
        rows={events}
        columns={[
          { key: 'n', label: t('more.event'), render: (e) => e.name, text: (e) => e.name },
          { key: 'd', label: t('common.date'), render: (e) => date(e.date) },
          { key: 's', label: t('common.status'), render: (e) => (e.status === 'active' ? t('events.active') : t('events.closed')) },
          {
            key: 'plan', label: t('admin.plan'), render: (e) => (
              <TextField select size="small" value={planOf(e)} disabled={!store.setEventPlan} sx={{ minWidth: 100 }}
                onChange={async (ev) => {
                  const p = ev.target.value as PlanId;
                  if (!await fb.confirm({ title: t('admin.planConfirm', { event: e.name, plan: p }), confirmLabel: t('common.confirm') })) return;
                  try { await store.setEventPlan!(e.id, p); setMsg({ sev: 'success', text: t('admin.planSet', { event: e.name, plan: p }) }); }
                  catch (err) { setMsg({ sev: 'error', text: (err as Error).message }); }
                }}>
                {PLAN_IDS.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
              </TextField>
            ),
          },
          { key: 'sms', label: t('admin.smsCredits'), align: 'right', render: (e) => e.smsCredits },
          { key: 'wa', label: t('admin.waCredits'), align: 'right', render: (e) => e.whatsappCredits },
          {
            key: 'x', label: '', render: (e) => (
              <Stack direction="row" spacing={1}>
                <Button size="small" onClick={() => store.update('events', e.id, { smsCredits: e.smsCredits + 100 })}>+100 SMS</Button>
                <Button size="small" onClick={() => store.update('events', e.id, { whatsappCredits: e.whatsappCredits + 100 })}>+100 WA</Button>
                <Button size="small" onClick={() => store.update('events', e.id, { status: e.status === 'active' ? 'closed' : 'active' })}>{e.status === 'active' ? t('admin.close') : t('admin.reopen')}</Button>
              </Stack>
            ),
          },
        ]}
      />
      {MODE === 'demo' && <Button sx={{ mt: 2 }} color="error" onClick={async () => { if (await fb.confirm({ title: t('admin.confirmReset'), confirmLabel: t('admin.resetDemo'), destructive: true })) resetDemo(); }}>{t('admin.resetDemo')}</Button>}
      </>}
    </>
  );
}
