// An event's lifetime in the app: the "time to archive" / "archived" banner on every event page,
// one-tap Archive and Restore, and Settings → Event details (name, date, venue, map link, lifetime).

import { useEffect, useMemo, useState } from 'react';
import { Alert, AlertTitle, Box, Button, Link, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { store, MODE } from '../data';
import { audit, useEventData } from '../data/event';
import { useCollection } from '../data/hooks';
import { archiveDue, archiveDueOn, canManage, isArchived, mapsLink } from '../domain/lifecycle';
import { formatDate } from '../domain/dates';
import type { EventDoc, EventType } from '../domain/types';
import { ActionButton } from './actions';
import { DateField } from './fields';
import { useFeedback } from './feedback';

const TYPES: EventType[] = ['wedding', 'sendoff', 'kitchen_party', 'graduation', 'other'];

/** Whether the signed-in person may manage this event (owner, manager, super admin). */
export function useCanManage(event?: EventDoc | null): boolean {
  const { user } = useAuth();
  const members = useCollection('members', event?.id).rows;
  return useMemo(() => canManage(event, members, user), [event, members, user]);
}

/** Archive (asks once, naming the event) and restore. Both go through the database, which checks who may. */
export function useArchive(event?: EventDoc | null) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const fb = useFeedback();
  return {
    async archive() {
      if (!event || !fb.online()) return;
      if (!(await fb.confirm({ title: t('archive.confirmTitle', { name: event.name }), body: t('archive.confirmBody'), confirmLabel: t('archive.archive') }))) return;
      try {
        if (store.archiveEvent) await store.archiveEvent(event.id);
        else await store.update('events', event.id, { status: 'closed', archivedAt: new Date().toISOString() });
        if (MODE !== 'supabase' && user) await audit(event.id, user.uid, 'archive_event', '').catch(() => undefined);
        fb.toast({ kind: 'success', text: t('archive.archived') });
      } catch (e) { fb.fail(e, t('archive.archive')); }
    },
    async restore() {
      if (!event || !fb.online()) return;
      try {
        if (store.restoreEvent) await store.restoreEvent(event.id);
        else await store.update('events', event.id, { status: 'active', archivedAt: undefined });
        fb.toast({ kind: 'success', text: t('archive.restored') });
      } catch (e) { fb.fail(e, t('archive.restore')); }
    },
  };
}

/** Top of every event page: archived (read-only), or 3 months after the day and time to archive. */
export function ArchiveBanner({ event }: { event: EventDoc }) {
  const { t } = useTranslation();
  const can = useCanManage(event);
  const { archive, restore } = useArchive(event);
  if (isArchived(event)) {
    return (
      <Alert severity="info" sx={{ mb: 2, displayPrint: 'none' }}
        action={can ? <Button color="inherit" size="small" onClick={restore}>{t('archive.restore')}</Button> : undefined}>
        <AlertTitle>{t('archive.archivedTitle')}</AlertTitle>
        {can ? t('archive.archivedBodyCan') : t('archive.archivedBody')}
      </Alert>
    );
  }
  if (!archiveDue(event)) return null;
  const vars = { name: event.name, date: formatDate(event.date) };
  return (
    <Alert severity="warning" sx={{ mb: 2, displayPrint: 'none' }}
      action={can ? <Button color="inherit" size="small" variant="outlined" onClick={archive}>{t('archive.archive')}</Button> : undefined}>
      <AlertTitle>{t('archive.dueTitle')}</AlertTitle>
      {can ? t('archive.dueBody', vars) : t('archive.dueBodyMember', vars)}
    </Alert>
  );
}

/** Settings → Event details: name, type, date, venue and its map link; then the event's lifetime and Archive/Restore. */
export function EventDetails() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const fb = useFeedback();
  const { eventId, event } = useEventData();
  const can = useCanManage(event);
  const { archive, restore } = useArchive(event);
  const saved = { name: event?.name ?? '', type: event?.type ?? 'other', date: event?.date ?? '', venue: event?.venue ?? '', venueUrl: event?.venueUrl ?? '' };
  const [f, setF] = useState(saved);
  useEffect(() => { setF(saved); }, [JSON.stringify(saved)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!event) return null;
  const link = mapsLink(f.venueUrl);
  const changed = JSON.stringify(f) !== JSON.stringify(saved);
  const locked = !can || isArchived(event);
  const due = archiveDueOn(event.date);

  return (
    <Stack spacing={2} sx={{ maxWidth: 640 }}>
      <Paper sx={{ p: 2.5 }}>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">{t('details.intro')}</Typography>
          {!can && <Alert severity="info">{t('details.readOnly')}</Alert>}
          <TextField label={t('events.name')} value={f.name} disabled={locked} required error={!f.name.trim()}
            onChange={(e) => setF({ ...f, name: e.target.value })} />
          <TextField select label={t('more.type')} value={f.type} disabled={locked} onChange={(e) => setF({ ...f, type: e.target.value as EventType })}>
            {TYPES.map((v) => <MenuItem key={v} value={v}>{t(`events.types.${v}`)}</MenuItem>)}
          </TextField>
          <DateField label={t('common.date')} value={f.date} onChange={(v) => setF({ ...f, date: v ?? '' })} required disabled={locked} />
          <TextField label={t('more.venue')} value={f.venue} disabled={locked} onChange={(e) => setF({ ...f, venue: e.target.value })} />
          <TextField label={t('details.mapLink')} value={f.venueUrl} disabled={locked} placeholder="https://maps.app.goo.gl/…"
            error={link === null} helperText={link === null ? t('details.mapInvalid') : t('details.mapHelp')}
            slotProps={{ htmlInput: { 'aria-invalid': link === null || undefined, inputMode: 'url', autoComplete: 'off' } }}
            onChange={(e) => setF({ ...f, venueUrl: e.target.value })} />
          {!!link && (
            <Link href={link} target="_blank" rel="noopener noreferrer" variant="body2" sx={{ alignSelf: 'flex-start', mt: -1 }}>{t('details.openMap')}</Link>
          )}
          {!locked && (
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
              {changed && <Button onClick={() => setF(saved)}>{t('common.cancel')}</Button>}
              <ActionButton kind="save" variant="contained" disabled={!changed || !f.name.trim() || !f.date || link === null} run={async () => {
                await store.update('events', eventId, { name: f.name.trim(), type: f.type, date: f.date, venue: f.venue.trim(), venueUrl: link ?? '' });
                await audit(eventId, user!.uid, 'event_details', f.name.trim()).catch(() => undefined);
                // Show the link as stored (coordinates become a map link).
                setF({ ...f, venueUrl: link ?? '' });
                fb.toast({ kind: 'success', text: t('details.saved') });
              }}>{t('common.save')}</ActionButton>
            </Stack>
          )}
        </Stack>
      </Paper>
      <Paper sx={{ p: 2.5 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('details.lifetime')}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, textWrap: 'pretty' }}>
          {isArchived(event)
            ? t('archive.archivedOn', { date: event.archivedAt ? formatDate(event.archivedAt.slice(0, 10)) : '—' })
            : due ? t('archive.activeUntil', { date: formatDate(due) }) : t('archive.noDate')}
        </Typography>
        {can ? (
          <Box>
            {isArchived(event)
              ? <Button variant="outlined" onClick={restore}>{t('archive.restore')}</Button>
              : <Button variant={archiveDue(event) ? 'contained' : 'outlined'} onClick={archive}>{t('archive.archive')}</Button>}
          </Box>
        ) : <Typography variant="caption" color="text.secondary">{t('archive.onlyManagers')}</Typography>}
      </Paper>
    </Stack>
  );
}
