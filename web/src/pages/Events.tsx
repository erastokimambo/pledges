import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { memberId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, date } from '../components/ui';
import type { EventType } from '../domain/types';

const TYPES: [EventType, string][] = [['wedding', 'Wedding'], ['sendoff', 'Send-off'], ['kitchen_party', 'Kitchen party'], ['graduation', 'Graduation'], ['other', 'Other']];

export default function Events() {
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
      <PageHeader title="My events" subtitle="Each event runs for about six months, then becomes read-only." actions={<Button variant="contained" onClick={() => setOpen(true)}>New event</Button>} />
      <DataTable
        rows={mine}
        onRowClick={(e) => nav(`/e/${e.id}`)}
        empty="No events yet. Create your first one."
        columns={[
          { key: 'name', label: 'Event', render: (e) => e.name, text: (e) => e.name },
          { key: 'type', label: 'Type', render: (e) => TYPES.find((t) => t[0] === e.type)?.[1] },
          { key: 'date', label: 'Date', render: (e) => date(e.date) },
          { key: 'venue', label: 'Venue', render: (e) => e.venue, text: (e) => e.venue },
          { key: 'status', label: 'Status', render: (e) => (e.status === 'active' ? 'Active' : 'Closed (read-only)') },
        ]}
      />
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>New event</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label="Event name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Harusi ya Neema & Daudi" />
            <TextField select label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as EventType })}>
              {TYPES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            <TextField label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField label="Venue" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={!f.name || !f.date} onClick={create}>Create</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
