import { useState } from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField } from '@mui/material';
import { API_URL, LIVE, MODE, store } from '../data';
import { useCollection } from '../data/hooks';
import { DataTable, PageHeader, date } from '../components/ui';
import { useFeedback } from '../components/feedback';
import { resetDemo } from '../data/local';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import AdminPricing from './AdminPricing';
import AdminOrders from './AdminOrders';
import AdminVendors from './AdminVendors';
import AdminSetup from './AdminSetup';
import AdminSecrets from './AdminSecrets';
import { adminPath } from '../site/host';
import { ADMIN_SECTIONS, type AdminSectionId as SectionId } from './adminSections';
import { PLAN_IDS, planOf } from '../domain/plans';
import type { PlanId } from '../domain/types';

export default function Admin() {
  const { t } = useTranslation();
  const { section } = useParams();
  const { rows: events } = useCollection('events', null);
  const [otp, setOtp] = useState('');
  const fb = useFeedback();
  // Outcomes go to the toast region, never a banner that pushes the page down.
  const setMsg = (m: { sev: 'success' | 'error' | 'info'; text: string } | null) => { if (m) fb.toast({ kind: m.sev, text: m.text }); };
  const live = LIVE && !!API_URL;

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

      {is('keys') && <AdminSecrets live={live} />}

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
