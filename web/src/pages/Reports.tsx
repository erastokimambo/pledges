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
        return { Name: c?.name ?? '', Phone: c ? formatPhone(c.phone) : '', Group: c ? t(`groups.${c.group}`) : '', Pledged: p.amount, Paid: got, Balance: Math.max(0, p.amount - got), Status: t(`status.${st}`), _st: st };
      })
      .filter((r) => !filter || r._st === filter)
      .map(({ _st, ...r }) => r);

  const reports: [string, string, () => void][] = [
    ['All pledges', 'Every pledge with paid and balance', () => downloadText(`${slug}-pledges.csv`, toCsv(pledgeRows()))],
    ['Not yet paid', 'People who have pledged but paid nothing', () => downloadText(`${slug}-not-paid.csv`, toCsv(pledgeRows('pledged')))],
    ['Part paid', 'People with a remaining balance', () => downloadText(`${slug}-part-paid.csv`, toCsv(pledgeRows('part_paid')))],
    ['Paid in full', 'People who have completed their pledge', () => downloadText(`${slug}-paid.csv`, toCsv(pledgeRows('paid')))],
    ['Payments', 'Every payment received, with reference', () => downloadText(`${slug}-payments.csv`, toCsv(payments.map((p) => ({ Date: date(p.receivedAt), Name: p.contactId ? contactById.get(p.contactId)?.name : '', Sender: p.payerName ?? '', Amount: p.amount, Via: p.method, Reference: p.reference ?? '', Status: p.status }))))],
    ['Budget', 'Items, vendors, deposits and balances', () => downloadText(`${slug}-budget.csv`, toCsv(budget.map((b) => ({ Item: b.category, Description: b.description, Vendor: b.vendor ?? '', Agreed: b.agreedAmount, Paid: b.paidAmount, Balance: b.agreedAmount - b.paidAmount, Due: b.balanceDueOn ?? '' }))))],
    ['Guest list', 'Cards, headcounts and RSVPs', () => downloadText(`${slug}-guests.csv`, toCsv(cards.map((c) => ({ Name: contactById.get(c.contactId)?.name, Type: c.type, Headcount: c.headcount, RSVP: c.rsvp, 'Checked in': c.checkedIn }))))],
  ];

  return (
    <>
      <PageHeader title={t('nav.reports')} subtitle="Download any list as CSV; it opens in Excel." actions={<Button variant="outlined" onClick={() => window.print()}>Print / save as PDF</Button>} />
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
            <Button size="small" variant="outlined" disabled={!limits.export} onClick={run}>Download</Button>
          </Stack>
        ))}
      </Paper>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>Audit log</Typography>
      <DataTable
        rows={auditRows.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
        columns={[
          { key: 'd', label: 'When', render: (a) => new Date(a.createdAt).toLocaleString('en-GB') },
          { key: 'a', label: 'Action', render: (a) => a.action.replace(/_/g, ' '), text: (a) => a.action },
          { key: 't', label: 'Details', render: (a) => a.target, text: (a) => a.target },
          { key: 'u', label: 'By', render: (a) => a.actorId },
        ]}
      />
    </>
  );
}
