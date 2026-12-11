import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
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
  const mine = rows.filter((e) => user?.superAdmin || e.memberIds.includes(user!.uid));
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', type: 'wedding' as EventType, date: '', venue: '' });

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
      <PageHeader title={t('nav.events')} subtitle={t('events.subtitle')} actions={<Button variant="contained" onClick={() => setOpen(true)}>{t('events.new')}</Button>} />
      <DataTable
        rows={mine}
        onRowClick={(e) => nav(`/e/${e.id}`)}
        empty={t('events.empty')}
        columns={[
          { key: 'name', label: t('more.event'), render: (e) => e.name, text: (e) => e.name },
          { key: 'type', label: t('more.type'), render: (e) => t(`events.types.${e.type}`) },
          { key: 'date', label: t('common.date'), render: (e) => date(e.date) },
          { key: 'venue', label: t('more.venue'), render: (e) => e.venue, text: (e) => e.venue },
          { key: 'status', label: t('common.status'), render: (e) => (e.status === 'active' ? t('events.active') : t('events.closed')) },
        ]}
      />
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('events.new')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label={t('events.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Harusi ya Neema & Daudi" />
            <TextField select label={t('more.type')} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as EventType })}>
              {TYPES.map((v) => <MenuItem key={v} value={v}>{t(`events.types.${v}`)}</MenuItem>)}
            </TextField>
            <TextField label={t('common.date')} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField label={t('more.venue')} value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={!f.name || !f.date} onClick={create}>{t('more.create')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
