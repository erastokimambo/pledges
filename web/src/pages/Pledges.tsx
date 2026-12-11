import { useMemo, useState } from 'react';
import { Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, StatusChip, date, money } from '../components/ui';
import { pledgeStatus, type PledgeStatus } from '../domain/money';
import { formatPhone } from '../domain/phone';
import type { ContactDoc, PledgeDoc } from '../domain/types';

export default function Pledges() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, pledges, contacts, contactById, paid } = useEventData();
  const [filter, setFilter] = useState<'all' | PledgeStatus>('all');
  const [edit, setEdit] = useState<(Partial<PledgeDoc> & { contact?: ContactDoc | null }) | null>(null);

  const rows = useMemo(
    () =>
      pledges
        .map((p) => {
          const got = paid.get(p.id) ?? 0;
          return { ...p, contact: contactById.get(p.contactId), got, balance: p.amount - got, st: pledgeStatus(p.amount, got) };
        })
        .filter((r) => filter === 'all' || r.st === filter)
        .sort((a, b) => b.balance - a.balance),
    [pledges, paid, contactById, filter],
  );

  async function save() {
    if (!edit?.amount || !(edit.contact || edit.contactId)) return;
    const contactId = edit.contact?.id ?? edit.contactId!;
    if (edit.id) await store.update('pledges', edit.id, { amount: edit.amount, dueOn: edit.dueOn, contactId });
    else await store.create('pledges', { eventId, contactId, amount: edit.amount, dueOn: edit.dueOn, pledgedOn: new Date().toISOString().slice(0, 10) });
    await audit(eventId, user!.uid, edit.id ? 'edit_pledge' : 'add_pledge', `${contactById.get(contactId)?.name}: ${edit.amount}`);
    setEdit(null);
  }

  return (
    <>
      <PageHeader
        title={t('nav.pledges')}
        subtitle={t('pledges.subtitle')}
        actions={<Button variant="contained" onClick={() => setEdit({ contact: null })}>{t('common.add')}</Button>}
      />
      <ToggleButtonGroup size="small" exclusive value={filter} onChange={(_, v) => v && setFilter(v)} sx={{ mb: 2, flexWrap: 'wrap' }}>
        <ToggleButton value="all">{t('more.all')}</ToggleButton>
        {(['pledged', 'part_paid', 'paid', 'overpaid'] as const).map((s) => <ToggleButton key={s} value={s}>{t(`status.${s}`)}</ToggleButton>)}
      </ToggleButtonGroup>
      <DataTable
        rows={rows}
        onRowClick={(r) => setEdit({ ...r, contact: r.contact ?? null })}
        columns={[
          { key: 'name', label: t('common.name'), render: (r) => r.contact?.name ?? '—', text: (r) => r.contact?.name ?? '' },
          { key: 'phone', label: t('common.phone'), render: (r) => (r.contact ? formatPhone(r.contact.phone) : ''), text: (r) => r.contact?.phone ?? '' },
          { key: 'amount', label: t('totals.pledged'), align: 'right', render: (r) => money(r.amount) },
          { key: 'got', label: t('more.paid'), align: 'right', render: (r) => money(r.got) },
          { key: 'bal', label: t('more.balance'), align: 'right', render: (r) => money(Math.max(0, r.balance)) },
          { key: 'due', label: t('more.due'), render: (r) => date(r.dueOn) },
          { key: 'st', label: t('common.status'), render: (r) => <StatusChip status={r.st} label={t(`status.${r.st}`)} /> },
        ]}
      />
      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>{edit?.id ? t('pledges.edit') : t('pledges.add')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Autocomplete
              options={contacts}
              getOptionLabel={(c) => `${c.name} · ${formatPhone(c.phone)}`}
              value={edit?.contact ?? null}
              onChange={(_, v) => setEdit({ ...edit, contact: v })}
              renderInput={(p) => <TextField {...p} label={t('more.contact')} />}
            />
            <TextField label={t('more.amountTzs')} type="number" value={edit?.amount ?? ''} onChange={(e) => setEdit({ ...edit, amount: Number(e.target.value) })} />
            <TextField label={t('pledges.dueDate')} type="date" value={edit?.dueOn ?? ''} onChange={(e) => setEdit({ ...edit, dueOn: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          {edit?.id && <Button color="error" sx={{ mr: 'auto' }} onClick={async () => { await store.remove('pledges', edit.id!); setEdit(null); }}>{t('common.delete')}</Button>}
          <Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={save} disabled={!edit?.amount || !edit?.contact}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
