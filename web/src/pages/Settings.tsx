import { useEffect, useState } from 'react';
import { Box, Button, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { NavLink, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { SETTINGS_GROUPS, SETTINGS_PAGES, type SettingsPageId } from '../components/nav';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader } from '../components/ui';
import { ActionButton } from '../components/actions';
import { useFeedback } from '../components/feedback';
import { ThemeTab } from '../components/EventTheme';
import { AutoMessagesSettings } from '../components/AutoMessagesSettings';
import { EventDataPanel } from '../components/DataRights';
import { EventDetails } from '../components/EventLifecycle';
import { videoKind } from '../domain/meetings';
import type { VideoProvider, VideoSettings } from '../domain/types';



/** Event settings: one page per item of the side menu's SETTINGS group (/e/:id/settings/<page>). Old ?tab= links still work. */
export default function Settings() {
  const { t } = useTranslation();
  const { section, eventId } = useParams();
  const [params] = useSearchParams();
  const ids = SETTINGS_PAGES.map((p) => p.id as string);
  // Plan & SMS moved to its own Billing page.
  if (section === 'plan' || params.get('tab') === 'plan') return <Navigate to={`/e/${eventId}/billing`} replace />;
  if (!section || !ids.includes(section)) {
    const tab = params.get('tab');
    return <Navigate to={ids.includes(tab ?? '') ? tab! : ids[0]} replace />;
  }
  const page = section as SettingsPageId;
  // The sub menu: grouped list on the left (on phones, above the page). Built from SETTINGS_PAGES, so it can grow.
  const menu = (
    <Paper component="nav" aria-label={t('settings.title')} sx={{ py: 1, alignSelf: 'flex-start', position: { md: 'sticky' }, top: { md: 80 }, width: { xs: '100%', md: 240 }, flexShrink: 0 }}>
      {SETTINGS_GROUPS.map((g) => (
        <List key={g} dense disablePadding subheader={<ListSubheader disableSticky sx={{ lineHeight: '28px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em', bgcolor: 'transparent' }}>{t(`settings.groups.${g}`)}</ListSubheader>}>
          {SETTINGS_PAGES.filter((p) => p.group === g).map((p) => (
            <ListItemButton key={p.id} component={NavLink} to={`/e/${eventId}/settings/${p.id}`} selected={p.id === page} aria-current={p.id === page ? 'page' : undefined} sx={{ mx: 1, borderRadius: 1, minHeight: 40 }}>
              <ListItemIcon sx={{ minWidth: 34 }}>{p.icon}</ListItemIcon>
              <ListItemText primary={t(`settings.tabs.${p.id}`)} />
            </ListItemButton>
          ))}
        </List>
      ))}
    </Paper>
  );
  return (
    <>
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ gap: 3, alignItems: 'flex-start' }}>
        {menu}
        <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
          <Typography variant="h6" sx={{ mb: 1.5 }}>{t(`settings.tabs.${page}`)}</Typography>
          {page === 'details' ? <EventDetails /> : page === 'theme' ? <ThemeTab /> : page === 'audit' ? <AuditLog /> : page === 'auto' ? <AutoMessagesSettings /> : page === 'data' ? <DataTab /> : <VideoCalls />}
        </Box>
      </Stack>
    </>
  );
}

function DataTab() {
  const { event } = useEventData();
  return event ? <EventDataPanel event={event} /> : null;
}

function AuditLog() {
  const { t } = useTranslation();
  const { eventId } = useEventData();
  const { rows } = useCollection('audit', eventId);
  const { rows: members } = useCollection('members', eventId);
  const who = (uid: string) => members.find((m) => m.userId === uid)?.name || uid;
  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t('settings.auditIntro')}</Typography>
      <DataTable
        rows={rows.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
        columns={[
          { key: 'd', label: t('reports.when'), render: (a) => new Date(a.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }), sort: (a) => a.createdAt },
          { key: 'a', label: t('reports.action'), render: (a) => t(`reports.actions.${a.action}`, { defaultValue: a.action.replace(/_/g, ' ') }), text: (a) => a.action },
          { key: 't', label: t('reports.details'), render: (a) => a.target, text: (a) => a.target },
          { key: 'u', label: t('reports.by'), render: (a) => who(a.actorId), text: (a) => who(a.actorId) },
        ]}
      />
    </>
  );
}

function VideoCalls() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event } = useEventData();
  const fb = useFeedback();
  const saved: VideoSettings = { provider: 'none', zoomLink: '', meetLink: '', ...(event?.videoSettings ?? {}) };
  const [form, setForm] = useState<VideoSettings>(saved);
  useEffect(() => { setForm(saved); }, [JSON.stringify(event?.videoSettings ?? {})]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = JSON.stringify(form) !== JSON.stringify(saved);
  const bad = (v?: string) => !!v && videoKind(v) === null;
  return (
    <Paper sx={{ p: 2.5, maxWidth: 640 }}>
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary">{t('meetings.settingsIntro')}</Typography>
        <TextField label={t('meetings.meetLink')} placeholder="https://meet.google.com/abc-defg-hij" value={form.meetLink ?? ''} type="url"
          error={bad(form.meetLink)} helperText={bad(form.meetLink) ? t('meetings.badLink') : t('meetings.meetHint')}
          onChange={(e) => setForm({ ...form, meetLink: e.target.value.trim() })} />
        <TextField label={t('meetings.zoomLink')} placeholder="https://zoom.us/j/1234567890" value={form.zoomLink ?? ''} type="url"
          error={bad(form.zoomLink)} helperText={bad(form.zoomLink) ? t('meetings.badLink') : t('meetings.zoomHint')}
          onChange={(e) => setForm({ ...form, zoomLink: e.target.value.trim() })} />
        <TextField select label={t('meetings.defaultProvider')} value={form.provider ?? 'none'} onChange={(e) => setForm({ ...form, provider: e.target.value as VideoProvider })}>
          {(['none', 'meet', 'zoom'] as const).map((p) => (
            <MenuItem key={p} value={p} disabled={p !== 'none' && !(p === 'zoom' ? form.zoomLink : form.meetLink)}>{t(`meetings.providers.${p}`)}</MenuItem>
          ))}
        </TextField>
        <Typography variant="caption" color="text.secondary">{t('meetings.autoLater')}</Typography>
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          {changed && <Button onClick={() => setForm(saved)}>{t('common.cancel')}</Button>}
          <ActionButton kind="save" variant="contained" disabled={!changed || bad(form.meetLink) || bad(form.zoomLink)} run={async () => {
            await store.update('events', eventId, { videoSettings: form });
            await audit(eventId, user!.uid, 'video_settings', form.provider ?? 'none');
            fb.toast({ kind: 'success', text: t('ui.saved') });
          }}>{t('common.save')}</ActionButton>
        </Stack>
      </Stack>
    </Paper>
  );
}
