import { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { memberId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader } from '../components/ui';
import type { Role } from '../domain/types';
import { LimitAlert, useUpgrade } from '../components/Upgrade';
import { planLimitError, roomLeft, type Gate } from '../domain/plans';
import { usePlan } from '../site/pricing';

const ROLES: [Role, string, string][] = [
  ['owner', 'Event owner', 'Sees and manages everything'],
  ['chairperson', 'Chairperson', 'Pledges, budget and reports'],
  ['treasurer', 'Treasurer', 'Records and confirms payments'],
  ['secretary', 'Secretary', 'Guests, cards, reminders, minutes'],
  ['member', 'Committee member', 'Views progress, adds pledges'],
];

export default function Committee() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event } = useEventData();
  const { rows } = useCollection('members', eventId);
  const [add, setAdd] = useState<{ name: string; email: string; role: Role } | null>(null);
  const { limits } = usePlan(event);
  const up = useUpgrade(event);
  const [limitHit, setLimitHit] = useState<Gate | null>(null);
  const committee = rows.filter((m) => m.role !== 'owner').length;
  const room = roomLeft(limits.committee, committee);

  return (
    <>
      <PageHeader title={t('nav.committee')} subtitle={`Invite the kamati and give each person a role.${limits.committee != null ? ` ${committee} of ${limits.committee} on your plan.` : ''}`}
        actions={<Button variant="contained" onClick={() => (room > 0 ? setAdd({ name: '', email: '', role: 'member' }) : setLimitHit('committee'))}>Invite</Button>} />
      <LimitAlert gate={limitHit} onClose={() => setLimitHit(null)} onUpgrade={() => { up.upgrade('committee', 1, committee); setLimitHit(null); }} />
      {up.dialog}
      <DataTable
        rows={rows}
        columns={[
          { key: 'n', label: 'Name', render: (m) => m.name, text: (m) => m.name },
          { key: 'e', label: 'Email', render: (m) => m.email, text: (m) => m.email },
          { key: 'r', label: 'Role', render: (m) => ROLES.find((r) => r[0] === m.role)?.[1] },
          { key: 'd', label: 'Can', render: (m) => ROLES.find((r) => r[0] === m.role)?.[2] },
          {
            key: 'x', label: '', render: (m) => m.role !== 'owner' && (
              <Button size="small" color="error" onClick={async () => {
                await store.remove('members', m.id);
                if (m.userId && event) await store.update('events', eventId, { memberIds: event.memberIds.filter((id) => id !== m.userId) });
                await audit(eventId, user!.uid, 'remove_member', m.email);
              }}>Remove</Button>
            ),
          },
        ]}
      />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>Invited people get access when they sign in with the same email.</Typography>
      <Dialog open={!!add} onClose={() => setAdd(null)} fullWidth maxWidth="xs">
        <DialogTitle>Invite to the committee</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label="Name" value={add?.name ?? ''} onChange={(e) => setAdd({ ...add!, name: e.target.value })} />
            <TextField label="Email" type="email" value={add?.email ?? ''} onChange={(e) => setAdd({ ...add!, email: e.target.value })} />
            <TextField select label="Role" value={add?.role ?? 'member'} onChange={(e) => setAdd({ ...add!, role: e.target.value as Role })}>
              {ROLES.filter((r) => r[0] !== 'owner').map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAdd(null)}>Cancel</Button>
          <Button variant="contained" disabled={!add?.name || !/^\S+@\S+\.\S+$/.test(add?.email ?? '')} onClick={async () => {
            try {
              await store.create('members', { id: memberId(eventId, add!.email), eventId, email: add!.email.toLowerCase(), name: add!.name, role: add!.role });
            } catch (e) {
              const g = planLimitError(e);
              if (!g) throw e;
              setLimitHit(g); setAdd(null); return;
            }
            await audit(eventId, user!.uid, 'invite_member', `${add!.email} as ${add!.role}`);
            setAdd(null);
          }}>Invite</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
