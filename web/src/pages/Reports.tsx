import { Button, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData } from '../data/event';
import { useCollection } from '../data/hooks';
import { PageHeader, Stat, DataTable, date } from '../components/ui';
import { downloadText, toCsv } from '../domain/csv';
import { pledgeStatus } from '../domain/money';
import { formatPhone } from '../domain/phone';

import { Locked, useUpgrade } from '../components/Upgrade';
import { usePlan } from '../site/pricing';

export default function Reports() {
  const { t } = useTranslation();
  const { eventId, event, totals, pledges, payments, contactById, paid, budget, cards } = useEventData();
  const { rows: auditRows } = useCollection('audit', eventId);
  const { limits } = usePlan(event);
  const up = useUpgrade(event);
  const slug = (event?.name ?? 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const pledgeRows = (filter?: string) =>
    pledges
      .map((p) => {
        const c = contactById.get(p.contactId);
        const got = paid.get(p.id) ?? 0;
        const st = pledgeStatus(p.amount, got);
        return { [t('common.name')]: c?.name ?? '', [t('common.phone')]: c ? formatPhone(c.phone) : '', [t('more.group')]: c ? t(`groups.${c.group}`) : '', [t('totals.pledged')]: p.amount, [t('more.paid')]: got, [t('more.balance')]: Math.max(0, p.amount - got), [t('common.status')]: t(`status.${st}`), _st: st };
      })
      .filter((r) => !filter || r._st === filter)
      .map(({ _st, ...r }) => r);

  const L = (k: string): [string, string] => [t(`reports.lists.${k}.t`), t(`reports.lists.${k}.d`)];
  const reports: [string, string, () => void][] = [
    [...L('all'), () => downloadText(`${slug}-pledges.csv`, toCsv(pledgeRows()))],
    [...L('not_paid'), () => downloadText(`${slug}-not-paid.csv`, toCsv(pledgeRows('pledged')))],
    [...L('part_paid'), () => downloadText(`${slug}-part-paid.csv`, toCsv(pledgeRows('part_paid')))],
    [...L('paid'), () => downloadText(`${slug}-paid.csv`, toCsv(pledgeRows('paid')))],
    [...L('payments'), () => downloadText(`${slug}-payments.csv`, toCsv(payments.map((p) => ({ [t('common.date')]: date(p.receivedAt), [t('common.name')]: p.contactId ? contactById.get(p.contactId)?.name : '', [t('payments.sender')]: p.payerName ?? '', [t('common.amount')]: p.amount, [t('payments.via')]: t(`payments.methods.${p.method}`, { defaultValue: p.method }), [t('more.reference')]: p.reference ?? '', [t('common.status')]: t(`status.${p.status}`) }))))],
    [...L('budget'), () => downloadText(`${slug}-budget.csv`, toCsv(budget.map((b) => ({ [t('more.item')]: t(`budget.categories.${b.category}`, { defaultValue: b.category }), [t('more.description')]: b.description, [t('more.vendor')]: b.vendor ?? '', [t('budget.agreed')]: b.agreedAmount, [t('more.paid')]: b.paidAmount, [t('more.balance')]: b.agreedAmount - b.paidAmount, [t('more.dueOn')]: b.balanceDueOn ?? '' }))))],
    [...L('guests'), () => downloadText(`${slug}-guests.csv`, toCsv(cards.map((c) => ({ [t('common.name')]: contactById.get(c.contactId)?.name, [t('more.type')]: t(`cards.types.${c.type}`), [t('cards.headcount')]: c.headcount, [t('cards.rsvp')]: t(`cards.rsvps.${c.rsvp ?? 'pending'}`), [t('reports.checkedIn')]: c.checkedIn }))))],
  ];

  return (
    <>
      <PageHeader title={t('nav.reports')} subtitle={t('reports.subtitle')} actions={<Button variant="outlined" onClick={() => window.print()}>{t('reports.print')}</Button>} />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, mb: 3 }}>
        <Stat label={t('totals.pledged')} value={totals.pledged} />
        <Stat label={t('totals.collected')} value={totals.collected} tone="good" />
        <Stat label={t('totals.spent')} value={totals.spent} />
        <Stat label={t('totals.unallocated')} value={totals.unallocated} />
      </Stack>
      {!limits.export && <Locked gate="export" onUpgrade={() => up.upgrade('export')} />}
      {up.dialog}
      <Paper sx={{ mb: 3 }}>
        {reports.map(([title, desc, run]) => (
          <Stack key={title} direction="row" sx={{ px: 2.5, py: 1.5, borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 'none' }, alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
            <div><Typography variant="body2" sx={{ fontWeight: 600 }}>{title}</Typography><Typography variant="caption" color="text.secondary">{desc}</Typography></div>
            <Button size="small" variant="outlined" disabled={!limits.export} onClick={run}>{t('more.download')}</Button>
          </Stack>
        ))}
      </Paper>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('reports.audit')}</Typography>
      <DataTable
        rows={auditRows.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
        columns={[
          { key: 'd', label: t('reports.when'), render: (a) => new Date(a.createdAt).toLocaleString('en-GB') },
          { key: 'a', label: t('reports.action'), render: (a) => t(`reports.actions.${a.action}`, { defaultValue: a.action.replace(/_/g, ' ') }), text: (a) => a.action },
          { key: 't', label: t('reports.details'), render: (a) => a.target, text: (a) => a.target },
          { key: 'u', label: t('reports.by'), render: (a) => a.actorId },
        ]}
      />
    </>
  );
}
