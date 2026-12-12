import { useEffect, useState } from 'react';
import AddOutlined from '@mui/icons-material/AddOutlined';
import EventOutlined from '@mui/icons-material/EventOutlined';
import EventAvailableOutlined from '@mui/icons-material/EventAvailableOutlined';
import SmsOutlined from '@mui/icons-material/SmsOutlined';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import WhatsApp from '@mui/icons-material/WhatsApp';
import './admin.css';
import { Alert, Box, Button, Menu, MenuItem, Stack, TextField, Typography, Chip } from '@mui/material';
import { API_URL, LIVE, MODE, store } from '../data';
import { adminApi } from '../data/adminApi';
import { useCollection } from '../data/hooks';
import { DataTable, date } from '../components/ui';
import { useFeedback } from '../components/feedback';
import { resetDemo } from '../data/local';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import AdminPricing from './AdminPricing';
import AdminOrders from './AdminOrders';
import AdminVendors from './AdminVendors';
import AdminSetup from './AdminSetup';
import AdminSecrets from './AdminSecrets';
import AdminErrors from './AdminErrors';
import { PROVIDER_SPECS, type ProviderId } from './secretSpecs';
import { adminPath } from '../site/host';
import { sectionsFor, type AdminSectionId as SectionId } from './adminSections';
import AdminUsers from './AdminUsers';
import { useAuth } from '../auth/AuthContext';
import { PLAN_IDS, planOf } from '../domain/plans';
import { archiveDue } from '../domain/lifecycle';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import type { PlanId } from '../domain/types';

// Integration keys are entered here, never in the code or in GitHub (see AdminSecrets).
// A provider shows once it has saved secrets, or once it is picked from "Add new".
const PROVIDER_ICONS: Record<ProviderId, typeof SmsOutlined> = { sms: SmsOutlined, nextsms: SmsOutlined, whatsapp: WhatsApp, payments: PaymentsOutlined };

export default function Admin() {
  const { t, i18n } = useTranslation();
  const { section } = useParams();
  const { user } = useAuth();
  const { rows: events } = useCollection('events', null);
  const [saved, setSaved] = useState<ProviderId[]>([]);
  const [added, setAdded] = useState<ProviderId[]>([]);
  const [providerMenu, setProviderMenu] = useState<HTMLElement | null>(null);
  const fb = useFeedback();
  // Outcomes go to the toast region, never a banner that pushes the page down.
  const setMsg = (m: { sev: 'success' | 'error' | 'info'; text: string } | null) => { if (m) fb.toast({ kind: m.sev, text: m.text }); };
  const live = LIVE && !!API_URL;

  // Which providers already hold secrets (AdminSecrets loads the details itself).
  useEffect(() => {
    if (!live || section !== 'keys') return;
    adminApi<Record<string, Record<string, unknown>>>('/admin/integrations')
      .then((all) => setSaved(PROVIDER_SPECS.filter(({ id }) => Object.keys(all[id] ?? {}).length > 0).map(({ id }) => id)))
      .catch(() => { /* AdminSecrets reports load errors */ });
  }, [live, section]);

  const allowed = sectionsFor(user);
  const current = allowed.find((s) => s.id === section);
  if (!current) return <Navigate to={adminPath(allowed[0]?.id ?? 'events')} replace />;
  const is = (id: SectionId) => current.id === id;
  const number = new Intl.NumberFormat(i18n.language.startsWith('sw') ? 'sw-TZ' : 'en-TZ');
  const metrics = [
    [t('admin.allEvents'), events.length, <EventOutlined />],
    [t('admin.activeEvents'), events.filter((event) => event.status === 'active').length, <EventAvailableOutlined />],
    // 3 months after the day and still active: the owners have been reminded; nothing archives by itself.
    [t('events.archiveDue'), events.filter((event) => archiveDue(event)).length, <ArchiveOutlined />],
    [t('admin.smsCredits'), events.reduce((total, event) => total + (event.smsCredits ?? 0), 0), <SmsOutlined />],
    [t('admin.waCredits'), events.reduce((total, event) => total + (event.whatsappCredits ?? 0), 0), <WhatsApp />],
  ] as const;
  const shownProviders = PROVIDER_SPECS.map(({ id }) => id).filter((id) => saved.includes(id) || added.includes(id));
  const availableProviders = PROVIDER_SPECS.map(({ id }) => id).filter((id) => !shownProviders.includes(id));


  return (
    <div className="admin-workspace">
      <header className="admin-heading">
        <Typography component="p" className="admin-heading-label">{t('nav.admin')}</Typography>
        <h1>{t(`admin.${current.labelKey}`)}</h1>
        {is('events') && <Typography component="p" className="admin-heading-description">{t('admin.eventsOverview')}</Typography>}
      </header>

      {is('users') && <AdminUsers live={live} canEdit={!!user?.superAdmin} />}

      {is('orders') && <Box sx={{ mb: 3 }}><AdminOrders events={events} /></Box>}

      {is('vendors') && <AdminVendors events={events} />}

      {is('prices') && <AdminPricing />}

      {is('errors') && <AdminErrors />}

      {is('setup') && (live ? <AdminSetup />
        : <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>{t('admin.notLive')}</Alert>)}

      {is('keys') && (
        <div className="admin-keys">
          {availableProviders.length > 0 && (
            <div className="admin-keys-toolbar">
              <Button variant="contained" startIcon={<AddOutlined />} aria-haspopup="menu"
                aria-expanded={Boolean(providerMenu)} aria-controls={providerMenu ? 'admin-provider-menu' : undefined}
                onClick={(e) => setProviderMenu(e.currentTarget)}>
                {t('admin.addIntegration')}
              </Button>
              <Menu anchorEl={providerMenu} open={Boolean(providerMenu)} onClose={() => setProviderMenu(null)}
                slotProps={{ list: { id: 'admin-provider-menu', 'aria-label': t('admin.addIntegration') } }}>
                {availableProviders.map((id) => {
                  const Icon = PROVIDER_ICONS[id];
                  return (
                    <MenuItem key={id} onClick={() => { setProviderMenu(null); setAdded((list) => [...list, id]); }}>
                      <Icon fontSize="small" sx={{ mr: 1.25 }} />{t(`admin.providers.${id}`)}
                    </MenuItem>
                  );
                })}
              </Menu>
            </div>
          )}
          <AdminSecrets live={live} providers={shownProviders} />
        </div>
      )}

      {is('events') && <>
      <dl className="admin-metrics">
        {metrics.map(([label, value, icon]) => (
          <div key={label} className="admin-metric">
            <dt><span className="admin-metric-icon" aria-hidden="true">{icon}</span>{label}</dt>
            <dd>{number.format(value)}</dd>
          </div>
        ))}
      </dl>
      <section className="admin-directory" aria-labelledby="admin-directory-title">
        <header className="admin-directory-header">
          <Typography component="h2" id="admin-directory-title" variant="h6">{t('admin.eventDirectory')}</Typography>
        </header>
      <DataTable
        rows={events}
        columns={[
          { key: 'n', label: t('more.event'), render: (e) => <Box component="span" sx={{ fontWeight: 600, color: 'var(--pl-ink)' }}>{e.name}</Box>, text: (e) => e.name, sort: (e) => e.name },
          { key: 'd', label: t('common.date'), render: (e) => date(e.date) },
          { key: 's', label: t('common.status'), render: (e) => <Chip size="small" variant="outlined" color={e.status === 'active' ? 'success' : 'default'} label={t(e.status === 'active' ? 'events.active' : 'events.closed')} />, sort: (e) => e.status },
          {
            key: 'plan', label: t('admin.plan'), render: (e) => (
              <TextField select size="small" value={planOf(e)} slotProps={{ select: { inputProps: { 'aria-label': `${t('admin.plan')} · ${e.name}` } } }} disabled={!store.setEventPlan} sx={{ minWidth: 100 }}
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
          { key: 'sms', label: t('admin.smsCredits'), align: 'right', render: (e) => number.format(e.smsCredits ?? 0), sort: (e) => e.smsCredits ?? 0 },
          { key: 'wa', label: t('admin.waCredits'), align: 'right', render: (e) => number.format(e.whatsappCredits ?? 0), sort: (e) => e.whatsappCredits ?? 0 },
          {
            key: 'x', label: t('admin.eventActions'), noSort: true, render: (e) => (
              <Stack direction="row" useFlexGap spacing={0.5} sx={{ flexWrap: "wrap" }}>
                <Button size="small" onClick={() => store.update('events', e.id, { smsCredits: e.smsCredits + 100 })}>+100 SMS</Button>
                <Button size="small" onClick={() => store.update('events', e.id, { whatsappCredits: e.whatsappCredits + 100 })}>+100 WA</Button>
                <Button size="small" onClick={async () => {
                  try {
                    if (e.status === 'active') { if (store.archiveEvent) await store.archiveEvent(e.id); else await store.update('events', e.id, { status: 'closed' }); }
                    else if (store.restoreEvent) await store.restoreEvent(e.id); else await store.update('events', e.id, { status: 'active' });
                  } catch (err) { setMsg({ sev: 'error', text: (err as Error).message }); }
                }}>{e.status === 'active' ? t('admin.archive') : t('admin.restore')}</Button>
                {archiveDue(e) && <Chip size="small" color="warning" variant="outlined" label={t('events.archiveDue')} />}
              </Stack>
            ),
          },
        ]}
      />
      </section>
      {MODE === 'demo' && <Button sx={{ mt: 2 }} color="error" onClick={async () => { if (await fb.confirm({ title: t('admin.confirmReset'), confirmLabel: t('admin.resetDemo'), destructive: true })) resetDemo(); }}>{t('admin.resetDemo')}</Button>}
      </>}
    </div>
  );
}
