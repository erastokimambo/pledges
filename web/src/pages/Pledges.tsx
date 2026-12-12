import { useMemo, useState } from 'react';
import { Button, Chip, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, Stat, StatusChip, date, money } from '../components/ui';
import { pledgeStatus, type PledgeStatus } from '../domain/money';
import { formatPhone } from '../domain/phone';
import { ContactActions } from '../components/ContactActions';
import { TEMPLATES, fillTemplate } from '../domain/messages';
import type { ContactDoc, PledgeDoc } from '../domain/types';
import { FormDialog, NewButton, useDirty, useNewParam } from '../components/actions';
import { ContactPicker, DateField, MoneyField } from '../components/fields';
import { useFeedback } from '../components/feedback';

const sumOf = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);

export default function Pledges() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, pledges, contacts, contactById, paid } = useEventData();
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith('sw') ? 'sw' : 'en';
  const [filter, setFilter] = useState<'all' | PledgeStatus>('all');
  const [edit, setEdit] = useState<(Partial<PledgeDoc> & { contact?: ContactDoc | null }) | null>(null);
  const fb = useFeedback();
  const dirty = useDirty(edit, !!edit);
  useNewParam(() => setEdit({ contact: null }));

  const all = useMemo(
    () =>
      pledges
        .map((p) => {
          const got = paid.get(p.id) ?? 0;
          return { ...p, contact: contactById.get(p.contactId), got, balance: p.amount - got, st: pledgeStatus(p.amount, got) };
        })
        .sort((a, b) => b.balance - a.balance),
    [pledges, paid, contactById],
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length, pledged: 0, part_paid: 0, paid: 0, overpaid: 0 };
    all.forEach((r) => { c[r.st]++; });
    return c;
  }, [all]);
  const rows = useMemo(() => all.filter((r) => filter === 'all' || r.st === filter), [all, filter]);
  const pledgedAll = sumOf(all, (r) => r.amount);
  const pctPaid = pledgedAll ? Math.round((sumOf(all, (r) => Math.min(r.got, r.amount)) / pledgedAll) * 100) : 0;

  async function save() {
    if (!edit?.amount || !(edit.contact || edit.contactId)) return;
    const contactId = edit.contact?.id ?? edit.contactId!;
    if (edit.id) await store.update('pledges', edit.id, { amount: edit.amount, dueOn: edit.dueOn, contactId });
    else await store.create('pledges', { eventId, contactId, amount: edit.amount, dueOn: edit.dueOn, pledgedOn: new Date().toISOString().slice(0, 10) });
    await audit(eventId, user!.uid, edit.id ? 'edit_pledge' : 'add_pledge', `${contactById.get(contactId)?.name}: ${edit.amount}`);
    setEdit(null);
    fb.toast({ kind: 'success', text: t('ui.saved') });
  }

  return (
    <>
      <PageHeader
        title={t('nav.pledges')}
        subtitle={t('pledges.subtitle')}
        actions={<NewButton what="pledge" onClick={() => setEdit({ contact: null })} />}
      />
      {/* Summary of every pledge (the table's own total row follows the filter). */}
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, mb: 2 }}>
        <Stat label={t('pledges.sumPledged', { count: all.length })} value={sumOf(all, (r) => r.amount)} />
        <Stat label={t('pledges.sumPaid', { pct: pctPaid })} value={sumOf(all, (r) => Math.min(r.got, r.amount))} tone="good" />
        <Stat label={t('pledges.sumBalance', { count: all.filter((r) => r.balance > 0).length })} value={sumOf(all, (r) => Math.max(0, r.balance))} tone={all.some((r) => r.balance > 0) ? 'bad' : 'neutral'} />
        <Stat label={t('pledges.sumAverage')} value={all.length ? Math.round(sumOf(all, (r) => r.amount) / all.length) : 0} />
      </Stack>
      {/* Status filters are pills with counts. */}
      <Stack direction="row" sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }} role="group" aria-label={t('common.status')}>
        {(['all', 'pledged', 'part_paid', 'paid', 'overpaid'] as const).map((s) => (
          <Chip key={s} clickable aria-pressed={filter === s} color={filter === s ? 'primary' : 'default'} variant={filter === s ? 'filled' : 'outlined'}
            onClick={() => setFilter(s)} label={`${s === 'all' ? t('more.all') : t(`status.${s}`)} ${counts[s]}`} sx={{ minHeight: 32 }} />
        ))}
      </Stack>
      <DataTable
        rows={rows}
        onRowClick={(r) => setEdit({ ...r, contact: r.contact ?? null })}
        columns={[
          { key: 'name', label: t('common.name'), render: (r) => r.contact?.name ?? '—', text: (r) => r.contact?.name ?? '' },
          { key: 'phone', label: t('common.phone'), render: (r) => (r.contact ? formatPhone(r.contact.phone) : ''), text: (r) => r.contact?.phone ?? '' },
          { key: 'amount', label: t('totals.pledged'), align: 'right', render: (r) => money(r.amount), sort: (r) => r.amount, total: (rs) => money(sumOf(rs, (r) => r.amount)) },
          { key: 'got', label: t('more.paid'), align: 'right', render: (r) => money(r.got), sort: (r) => r.got, total: (rs) => money(sumOf(rs, (r) => r.got)) },
          { key: 'bal', label: t('more.balance'), align: 'right', render: (r) => money(Math.max(0, r.balance)), sort: (r) => r.balance, total: (rs) => money(sumOf(rs, (r) => Math.max(0, r.balance))) },
          { key: 'due', label: t('more.due'), render: (r) => date(r.dueOn), sort: (r) => r.dueOn ?? '' },
          { key: 'st', label: t('common.status'), render: (r) => <StatusChip status={r.st} label={t(`status.${r.st}`)} /> },
          // Message or call from your own phone: a reminder when something is still owed, a thank-you once paid.
          { key: 'reach', label: t('contactActions.column'), noSort: true, render: (r) => r.contact && (
            <ContactActions phone={r.contact.phone} name={r.contact.name}
              text={fillTemplate(TEMPLATES[r.balance > 0 ? 'reminder' : 'thank_you'][lang], { name: r.contact.name, event: event?.name ?? '', date: date(event?.date), pledged: r.amount, paid: r.got }, 'whatsapp')} />
          ) },
        ]}
      />
      <FormDialog
        open={!!edit} dirty={dirty} onClose={() => setEdit(null)} onSave={save}
        title={edit?.id ? t('pledges.edit') : t('pledges.add')}
        saveDisabled={!edit?.amount || !edit?.contact}
        left={edit?.id && (
          <Button color="error" onClick={async () => {
            const name = edit.contact?.name ?? '';
            if (!await fb.confirm({ title: t('ui.deletePledge', { name, amount: money(edit.amount ?? 0) }), confirmLabel: t('common.delete'), destructive: true })) return;
            try { await store.remove('pledges', edit.id!); await audit(eventId, user!.uid, 'delete_pledge', `${name}: ${edit.amount}`); setEdit(null); fb.toast({ kind: 'success', text: t('ui.deleted') }); }
            catch (e) { fb.fail(e); }
          }}>{t('common.delete')}</Button>
        )}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <ContactPicker contacts={contacts} value={edit?.contact ?? null} onChange={(v) => setEdit({ ...edit, contact: v })} label={t('more.contact')} autoFocus={!edit?.id} />
          <MoneyField label={t('more.amountTzs')} value={edit?.amount} onChange={(v) => setEdit({ ...edit, amount: v ?? undefined })} />
          <DateField label={t('pledges.dueDate')} value={edit?.dueOn} onChange={(v) => setEdit({ ...edit, dueOn: v })} />
        </Stack>
      </FormDialog>
    </>
  );
}
