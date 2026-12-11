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

const ROLES: Role[] = ['owner', 'chairperson', 'treasurer', 'secretary', 'member'];

export default function Committee() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event } = useEventData();
  const { rows } = useCollection('members', eventId);
  const [add, setAdd] = useState<{ name: string; email: string; role: Role } | null>(null);

  return (
    <>
      <PageHeader title={t('nav.committee')} subtitle={t('committee.subtitle')} actions={<Button variant="contained" onClick={() => setAdd({ name: '', email: '', role: 'member' })}>{t('more.invite')}</Button>} />
      <DataTable
        rows={rows}
        columns={[
          { key: 'n', label: t('common.name'), render: (m) => m.name, text: (m) => m.name },
          { key: 'e', label: t('more.email'), render: (m) => m.email, text: (m) => m.email },
          { key: 'r', label: t('more.role'), render: (m) => t(`committee.roles.${m.role}.name`) },
          { key: 'd', label: t('committee.can'), render: (m) => t(`committee.roles.${m.role}.can`) },
          {
            key: 'x', label: '', render: (m) => m.role !== 'owner' && (
              <Button size="small" color="error" onClick={async () => {
                await store.remove('members', m.id);
                if (m.userId && event) await store.update('events', eventId, { memberIds: event.memberIds.filter((id) => id !== m.userId) });
                await audit(eventId, user!.uid, 'remove_member', m.email);
              }}>{t('more.remove')}</Button>
            ),
          },
        ]}
      />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>{t('committee.note')}</Typography>
      <Dialog open={!!add} onClose={() => setAdd(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('committee.inviteTitle')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label={t('common.name')} value={add?.name ?? ''} onChange={(e) => setAdd({ ...add!, name: e.target.value })} />
            <TextField label={t('more.email')} type="email" value={add?.email ?? ''} onChange={(e) => setAdd({ ...add!, email: e.target.value })} />
            <TextField select label={t('more.role')} value={add?.role ?? 'member'} onChange={(e) => setAdd({ ...add!, role: e.target.value as Role })}>
              {ROLES.filter((r) => r !== 'owner').map((v) => <MenuItem key={v} value={v}>{t(`committee.roles.${v}.name`)}</MenuItem>)}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAdd(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={!add?.name || !/^\S+@\S+\.\S+$/.test(add?.email ?? '')} onClick={async () => {
            await store.create('members', { id: memberId(eventId, add!.email), eventId, email: add!.email.toLowerCase(), name: add!.name, role: add!.role });
            await audit(eventId, user!.uid, 'invite_member', `${add!.email} as ${add!.role}`);
            setAdd(null);
          }}>{t('more.invite')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
