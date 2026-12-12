import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button, Chip, MenuItem, Stack, TextField } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { archiveDue, isArchived } from '../domain/lifecycle';
import { FormDialog, NewButton, useDirty, useNewParam } from '../components/actions';
import { DateField } from '../components/fields';
import { useFeedback } from '../components/feedback';

import { useCollection } from '../data/hooks';
import { store } from '../data';
import { memberId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import { useTranslation } from 'react-i18next';
import type { EventType } from '../domain/types';

const TYPES: EventType[] = ['wedding', 'sendoff', 'kitchen_party', 'graduation', 'other'];

export default function Events() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const nav = useNavigate();
  const { rows } = useCollection('events', null);
  const all = rows.filter((e) => user?.superAdmin || e.memberIds.includes(user!.uid));
  // Archived events (read-only, restorable) sit behind their own filter, kept in the URL.
  const [params, setParams] = useSearchParams();
  const showArchived = params.get('archived') === '1';
  const archived = all.filter(isArchived);
  const mine = showArchived ? archived : all.filter((e) => !isArchived(e));
  const [open, setOpen] = useState(false);
  const blank = { name: '', type: 'wedding' as EventType, date: '', venue: '' };
  const [f, setF] = useState(blank);
  const dirty = useDirty(f, open);
  useFeedback();
  useNewParam(() => { setF(blank); setOpen(true); });

  async function create() {
    const ev = await store.create('events', {
      ...f, ownerId: user!.uid, memberIds: [user!.uid], status: 'active', smsCredits: 0, whatsappCredits: 0,
    });
    await store.create('members', { id: memberId(ev.id, user!.email || user!.phone), eventId: ev.id, userId: user!.uid, email: user!.email, name: user!.name, role: 'owner' });
    setOpen(false);
    nav(`/e/${ev.id}`);
  }

  return (
    <>
      <PageHeader title={t('nav.events')} subtitle={t('events.subtitle')} actions={<NewButton what="event" onClick={() => { setF(blank); setOpen(true); }} />} />
      {(archived.length > 0 || showArchived) && (
        <Stack direction="row" sx={{ gap: 1, mb: 1.5 }}>
          <Button size="small" variant={showArchived ? 'text' : 'contained'} onClick={() => setParams({}, { replace: true })}>{t('events.showActive')}</Button>
          <Button size="small" variant={showArchived ? 'contained' : 'text'} onClick={() => setParams({ archived: '1' }, { replace: true })}>{t('events.showArchived', { count: archived.length })}</Button>
        </Stack>
      )}
      <DataTable
        rows={mine}
        onRowClick={(e) => nav(`/e/${e.id}`)}
        empty={showArchived ? t('events.noArchived') : t('events.empty')}
        columns={[
          { key: 'name', label: t('more.event'), render: (e) => e.name, text: (e) => e.name },
          { key: 'type', label: t('more.type'), render: (e) => t(`events.types.${e.type}`) },
          { key: 'date', label: t('common.date'), render: (e) => date(e.date), sort: (e) => e.date ?? '' },
          { key: 'venue', label: t('more.venue'), render: (e) => e.venue, text: (e) => e.venue },
          { key: 'status', label: t('common.status'), render: (e) => (
            <Box component="span" sx={{ display: 'inline-flex', gap: 0.75, alignItems: 'center', flexWrap: 'wrap' }}>
              {isArchived(e) ? t('events.closed') : t('events.active')}
              {archiveDue(e) && <Chip size="small" color="warning" variant="outlined" label={t('events.archiveDue')} />}
            </Box>
          ), text: (e) => (isArchived(e) ? t('events.closed') : t('events.active')) },
        ]}
      />
      <FormDialog open={open} dirty={dirty} onClose={() => setOpen(false)} onSave={create} title={t('events.new')} saveLabel={t('more.create')} saveDisabled={!f.name || !f.date}>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label={t('events.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Harusi ya Neema & Daudi" autoFocus />
          <TextField select label={t('more.type')} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as EventType })}>
            {TYPES.map((v) => <MenuItem key={v} value={v}>{t(`events.types.${v}`)}</MenuItem>)}
          </TextField>
          <DateField label={t('common.date')} value={f.date} onChange={(v) => setF({ ...f, date: v ?? '' })} required />
          <TextField label={t('more.venue')} value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} />
        </Stack>
      </FormDialog>
    </>
  );
}
