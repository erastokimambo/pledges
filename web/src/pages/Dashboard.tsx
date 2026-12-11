import { Box, LinearProgress, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData } from '../data/event';
import { PageHeader, Stat, date, money } from '../components/ui';
import { pledgeStatus } from '../domain/money';
import { useCollection } from '../data/hooks';
import { PlanPanel } from '../components/Upgrade';

export default function Dashboard() {
  const { t } = useTranslation();
  const { eventId, event, totals, pledges, paid, payments, budget, contacts } = useEventData();
  const members = useCollection('members', eventId).rows;
  if (!event) return null;
  const pct = totals.pledged ? Math.round((totals.collected / totals.pledged) * 100) : 0;
  const counts = { pledged: 0, part_paid: 0, paid: 0, overpaid: 0 };
  pledges.forEach((p) => counts[pledgeStatus(p.amount, paid.get(p.id) ?? 0)]++);
  const review = payments.filter((p) => p.status !== 'matched').length;
  const dueSoon = budget
    .filter((b) => b.agreedAmount > b.paidAmount && b.balanceDueOn)
    .sort((a, b) => a.balanceDueOn!.localeCompare(b.balanceDueOn!))
    .slice(0, 5);

  return (
    <>
      <PageHeader title={event.name} subtitle={`${date(event.date)} · ${event.venue}`} />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, mb: 3 }}>
        <Stat label={t('totals.pledged')} value={totals.pledged} />
        <Stat label={t('totals.collected')} value={totals.collected} tone="good" />
        <Stat label={t('totals.outstanding')} value={totals.outstanding} />
        <Stat label={t('totals.budget')} value={totals.budget} />
        <Stat label={t('totals.gap')} value={totals.gap} tone={totals.gap >= 0 ? 'good' : 'bad'} />
      </Stack>

      <PlanPanel event={event} contributors={contacts.length} committee={members.filter((m) => m.role !== 'owner').length} />

      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="subtitle2">{t('dashboard.collectedSoFar')}</Typography>
          <Typography variant="subtitle2">{t('dashboard.pctOfPledges', { pct })}</Typography>
        </Stack>
        <LinearProgress variant="determinate" value={Math.min(100, pct)} sx={{ height: 10, borderRadius: 5, bgcolor: '#eef2f7' }} />
        <Stack direction="row" sx={{ gap: 3, mt: 2, flexWrap: 'wrap' }}>
          {(['paid', 'part_paid', 'pledged', 'overpaid'] as const).map((k) => (
            <Box key={k}><Typography variant="h6">{counts[k]}</Typography><Typography variant="caption" color="text.secondary">{t(`status.${k}`)}</Typography></Box>
          ))}
          <Box><Typography variant="h6" color={review ? 'warning.main' : undefined}>{review}</Typography><Typography variant="caption" color="text.secondary">{t('dashboard.toReview')}</Typography></Box>
        </Stack>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Typography variant="subtitle2" sx={{ mb: 1.5 }}>{t('dashboard.vendorTitle')}</Typography>
        {dueSoon.length === 0 && <Typography variant="body2" color="text.secondary">{t('dashboard.noVendor')}</Typography>}
        {dueSoon.map((b) => (
          <Stack key={b.id} direction="row" sx={{ py: 1, borderTop: '1px solid', borderColor: 'divider', justifyContent: 'space-between', gap: 2 }}>
            <Typography variant="body2" noWrap>{b.vendor || b.description} <Typography component="span" variant="body2" color="text.secondary">· {t(`budget.categories.${b.category}`)}</Typography></Typography>
            <Typography variant="body2" noWrap sx={{ fontVariantNumeric: 'tabular-nums' }}>{t('dashboard.dueBy', { amount: money(b.agreedAmount - b.paidAmount), date: date(b.balanceDueOn) })}</Typography>
          </Stack>
        ))}
      </Paper>
    </>
  );
}
