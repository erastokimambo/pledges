import FlagOutlined from '@mui/icons-material/FlagOutlined';
import EventAvailableOutlined from '@mui/icons-material/EventAvailableOutlined';
import DonutLargeOutlined from '@mui/icons-material/DonutLargeOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import AccountBalanceWalletOutlined from '@mui/icons-material/AccountBalanceWalletOutlined';
import ChecklistOutlined from '@mui/icons-material/ChecklistOutlined';
import ConfirmationNumberOutlined from '@mui/icons-material/ConfirmationNumberOutlined';
import { useMemo, useState } from 'react';
import { Box, Button, Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Paper, Stack, Tooltip, Typography } from '@mui/material';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import PrintOutlined from '@mui/icons-material/PrintOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import EventOutlined from '@mui/icons-material/EventOutlined';
import './reports.css';
import EditOutlined from '@mui/icons-material/EditOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import AddIcon from '@mui/icons-material/Add';
import { PayVendorDialog } from '../components/MoneyDialogs';
import { BudgetItemDialog } from '../components/BudgetItemDialog';
import { ThemeSummary } from '../components/EventTheme';
import { useAuth } from '../auth/AuthContext';
import { NewButton } from '../components/actions';
import type { BudgetItemDoc } from '../domain/types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useEventData } from '../data/event';
import { useCollection } from '../data/hooks';
import { planReport, type Risk } from '../domain/plan';
import { StatusChip } from '../components/ui';
import { date, money } from '../components/ui';
import { ContactActions } from '../components/ContactActions';
import { downloadText, toCsv } from '../domain/csv';
import { pledgeStatus } from '../domain/money';
import { formatPhone } from '../domain/phone';
import { formatDate } from '../domain/dates';
import { buildReport } from '../domain/report';
import { Locked, useUpgrade } from '../components/Upgrade';
import { usePlan } from '../site/pricing';
import { deliveryByContact, eventSteps, guestActivity, guestStats } from '../domain/guests';
import { EventStepsList, GuestActivityList, InvitationRings } from '../components/GuestOverview';
import TimelineOutlined from '@mui/icons-material/TimelineOutlined';
import FormatListBulletedOutlined from '@mui/icons-material/FormatListBulletedOutlined';
import FavoriteBorderOutlined from '@mui/icons-material/FavoriteBorderOutlined';
import { GuestLists, WishesList } from '../components/GuestReport';
import { useCanManage } from '../components/EventLifecycle';
import { rsvpOf } from '../domain/guests';
import PlaylistAddCheckOutlined from '@mui/icons-material/PlaylistAddCheckOutlined';

// One colour per pledge status, the same as the status pills elsewhere.
const STATUS_COLORS = { paid: 'var(--pl-good)', part_paid: 'var(--pl-amber)', pledged: 'var(--pl-pledged)', overpaid: 'var(--pl-warn)' } as const;
const ORDER = ['paid', 'part_paid', 'pledged', 'overpaid'] as const;


const RISK_COLORS: Record<Risk, { bg: string; fg: string }> = {
  high: { bg: 'var(--pl-bad-bg)', fg: 'var(--pl-bad)' }, medium: { bg: 'var(--pl-warn-bg)', fg: 'var(--pl-warn)' }, low: { bg: 'var(--pl-muted-bg)', fg: 'var(--pl-muted)' },
};
function RiskChip({ risk }: { risk: Risk }) {
  const { t } = useTranslation();
  const c = RISK_COLORS[risk];
  return <Box sx={{ bgcolor: c.bg, color: c.fg, borderRadius: 1, px: 1, py: 0.25, fontSize: 12, fontWeight: 600, minWidth: 64, textAlign: 'center', flexShrink: 0 }}>{t(`plan.risk.${risk}`)}</Box>;
}

function Card({ title, icon, accent = 'green', hint, children, action, breakable, wide }: { title: string; icon: React.ReactNode; accent?: 'green' | 'gold' | 'rose'; hint?: string; children: React.ReactNode; action?: React.ReactNode; breakable?: boolean; wide?: boolean }) {
  return (
    <Paper component="article" className="report-card report-section" data-accent={accent} sx={{ breakInside: breakable ? 'auto' : 'avoid', ...(wide ? { gridColumn: '1 / -1' } : {}) }}>
      <header className="report-card-header">
        <div className="report-card-heading">
          <span className="report-card-icon" aria-hidden="true">{icon}</span>
          <div>
            <Typography component="h2" className="report-card-title">{title}</Typography>
            {hint && <Typography component="p" variant="caption" color="text.secondary">{hint}</Typography>}
          </div>
        </div>
        {action}
      </header>
      {children}
    </Paper>
  );
}

/** A thin horizontal bar: `value` out of `max`, with an optional second, lighter value behind it. */
function Bar({ value, max, color, back }: { value: number; max: number; color: string; back?: number }) {
  const pct = (n: number) => `${max > 0 ? Math.min(100, (n / max) * 100) : 0}%`;
  return (
    <Box sx={{ position: 'relative', height: 8, borderRadius: 4, bgcolor: 'var(--pl-track)', overflow: 'hidden' }}>
      {back != null && <Box sx={{ position: 'absolute', inset: 0, width: pct(back), bgcolor: color, opacity: 0.25 }} />}
      <Box sx={{ position: 'absolute', inset: 0, width: pct(value), bgcolor: color, borderRadius: 4 }} />
    </Box>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <Paper component="article" className="report-metric">
      <Typography component="h2" variant="body2" className="report-metric-label">{label}</Typography>
      <Typography component="p" className="report-metric-value" sx={{ color: tone }}>{value}</Typography>
      {sub && <Typography variant="caption" color="text.secondary">{sub}</Typography>}
    </Paper>
  );
}

/** A4 print: no app menus or buttons, flat bordered cards, colours kept, page numbers in the footer. */
function printCss(footer: string, page: string) {
  const q = (v: string) => JSON.stringify(v);
  return `@media print {
  @page { size: A4; margin: 14mm 12mm 16mm;
    @bottom-left { content: ${q(footer)}; font: 9px system-ui, sans-serif; color: #6b7280; }
    @bottom-right { content: ${q(page)} " " counter(page) " / " counter(pages); font: 9px system-ui, sans-serif; color: #6b7280; } }
  html, body { background: #fff !important; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  .report-root { zoom: 0.8; }
  .report-root .MuiPaper-root { box-shadow: none !important; border: 1px solid #e6dcc8; }
  .report-root .report-card h6, .report-root .report-card .MuiTypography-subtitle1 { color: #141414; }
  .report-root table { font-size: 12px !important; }
  .report-root table td, .report-root table th { white-space: normal !important; padding: 5px 6px !important; }
  .report-root thead { display: table-header-group; }
  .report-root tr { break-inside: avoid; }
  .MuiTooltip-popper, .MuiSnackbar-root { display: none !important; }
}`;
}

/** Shown only on paper: the brand band, event name, date and venue, and who printed it when. */
function PrintHeader({ name, when, printedBy }: { name: string; when: string; printedBy: string }) {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: 'none', displayPrint: 'block', mb: 3 }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', bgcolor: '#141414', color: '#FAF8F5', px: 3, py: 1.5, borderRadius: '8px 8px 0 0' }}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1.25 }}>
          <Box sx={{ width: 26, height: 26, borderRadius: '50%', border: '3px solid #C5A059', borderRightColor: 'transparent', transform: 'rotate(-45deg)' }} />
          <Typography sx={{ fontWeight: 700, fontSize: 18, letterSpacing: '0.02em' }}>Pledges</Typography>
          <Typography sx={{ fontSize: 13, opacity: 0.75 }}>· Velaro Events</Typography>
        </Stack>
        <Typography sx={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.12em', color: '#C5A059', fontWeight: 600 }}>{t('report.printTitle')}</Typography>
      </Stack>
      <Box sx={{ height: 4, bgcolor: '#C5A059' }} />
      <Box sx={{ px: 3, pt: 2, pb: 1.5, border: '1px solid #e6dcc8', borderTop: 0, borderRadius: '0 0 8px 8px', bgcolor: '#FAF8F5' }}>
        <Typography sx={{ fontSize: 26, fontWeight: 700, color: '#141414', lineHeight: 1.2 }}>{name}</Typography>
        <Typography sx={{ fontSize: 14, color: '#141414', mt: 0.5 }}>{when}</Typography>
        <Typography sx={{ fontSize: 11.5, color: '#6b7280', mt: 1 }}>{printedBy}</Typography>
      </Box>
    </Box>
  );
}

export default function Reports() {
  const { t, i18n } = useTranslation();
  const { eventId, event, totals, pledges, payments, contacts, contactById, paid, budget, cards } = useEventData();
  const { rows: meetings } = useCollection('meetings', eventId);
  const { rows: messages } = useCollection('messages', eventId);
  const { rows: wishes } = useCollection('wishes', eventId);
  const canModerate = useCanManage(event);
  const shownWishes = wishes.filter((w) => !w.hidden);
  const gStats = useMemo(() => guestStats(cards), [cards]);
  const activity = useMemo(() => guestActivity(cards, 8), [cards]);
  const steps = useMemo(() => eventSteps({ contacts, cards, delivery: deliveryByContact(messages, cards) }), [contacts, cards, messages]);
  const toReview = payments.filter((p) => p.status !== 'matched').length;
  const [edit, setEdit] = useState<Partial<BudgetItemDoc> | null>(null);
  const [paying, setPaying] = useState<BudgetItemDoc | null>(null);
  // Several lines under one category: ⚙ / + first ask which one.
  const [pick, setPick] = useState<{ anchor: HTMLElement; items: BudgetItemDoc[]; act: 'edit' | 'pay' } | null>(null);
  const plan = useMemo(() => planReport({ eventDate: event?.date, budget, pledges, paidByPledge: paid, collected: totals.collected + totals.otherIn, spent: totals.spentFromPledges, cards, meetings, toReview }),
    [event?.date, budget, pledges, paid, totals.collected, totals.otherIn, totals.spentFromPledges, cards, meetings, toReview]);
  const { limits } = usePlan(event);
  const up = useUpgrade(event);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const slug = (event?.name ?? 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const r = useMemo(() => buildReport({ pledges, payments, contactById, budget, cards }), [pledges, payments, contactById, budget, cards]);
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const { user } = useAuth();
  const eventWhen = event?.date ? `${new Date(`${event.date}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${event.venue ? ` · ${event.venue}` : ''}` : t('plan.noDate');
  const issueVars = (v?: Record<string, string | number>) => {
    if (!v) return {};
    const out: Record<string, string | number> = { ...v };
    if (typeof v.what === 'string') out.what = t(`budget.categories.${v.what}`, { defaultValue: v.what });
    if (typeof v.amount === 'number') out.amount = money(v.amount);
    return out;
  };

  // ---- Exports (the old download list, now behind the Export menu)
  const pledgeRows = (filter?: string) =>
    pledges
      .map((p) => {
        const c = contactById.get(p.contactId);
        const got = paid.get(p.id) ?? 0;
        const st = pledgeStatus(p.amount, got);
        return { [t('common.name')]: c?.name ?? '', [t('common.phone')]: c ? formatPhone(c.phone) : '', [t('more.group')]: c ? t(`groups.${c.group}`) : '', [t('totals.pledged')]: p.amount, [t('more.paid')]: got, [t('more.balance')]: Math.max(0, p.amount - got), [t('common.status')]: t(`status.${st}`), _st: st };
      })
      .filter((x) => !filter || x._st === filter)
      .map(({ _st, ...x }) => x);
  const L = (k: string): [string, string] => [t(`reports.lists.${k}.t`), t(`reports.lists.${k}.d`)];
  const exports: [string, string, () => void][] = [
    [...L('all'), () => downloadText(`${slug}-pledges.csv`, toCsv(pledgeRows()))],
    [...L('not_paid'), () => downloadText(`${slug}-not-paid.csv`, toCsv(pledgeRows('pledged')))],
    [...L('part_paid'), () => downloadText(`${slug}-part-paid.csv`, toCsv(pledgeRows('part_paid')))],
    [...L('paid'), () => downloadText(`${slug}-paid.csv`, toCsv(pledgeRows('paid')))],
    [...L('payments'), () => downloadText(`${slug}-payments.csv`, toCsv(payments.map((p) => ({ [t('common.date')]: date(p.receivedAt), [t('common.name')]: p.contactId ? contactById.get(p.contactId)?.name : '', [t('payments.sender')]: p.payerName ?? '', [t('common.amount')]: p.amount, [t('payments.via')]: t(`payments.methods.${p.method}`, { defaultValue: p.method }), [t('more.reference')]: p.reference ?? '', [t('common.status')]: t(`status.${p.status}`) }))))],
    [...L('budget'), () => downloadText(`${slug}-budget.csv`, toCsv(budget.map((b) => ({ [t('more.item')]: t(`budget.categories.${b.category}`, { defaultValue: b.category }), [t('more.description')]: b.description, [t('more.vendor')]: b.vendor ?? '', [t('budget.agreed')]: b.agreedAmount, [t('more.paid')]: b.paidAmount, [t('more.balance')]: b.agreedAmount - b.paidAmount, [t('more.dueOn')]: b.balanceDueOn ?? '' }))))],
    // Every card: the answer and when, whether the card was opened, and who came.
    [...L('guests'), () => downloadText(`${slug}-guests.csv`, toCsv(cards.map((c) => ({
      [t('common.name')]: contactById.get(c.contactId)?.name ?? c.guestName ?? '', [t('common.phone')]: formatPhone(contactById.get(c.contactId)?.phone ?? ''),
      [t('more.type')]: t(`cards.types.${c.type}`), [t('cards.headcount')]: c.headcount, [t('cards.codeLabel')]: c.code,
      [t('guestLists.rsvpCol')]: t(`cards.rsvps.${rsvpOf(c)}`), [t('guestLists.answered')]: c.rsvpAt ? date(c.rsvpAt) : '',
      [t('guestLists.openedCol')]: c.openedAt ? date(c.openedAt) : '',
      [t('reports.checkedIn')]: c.checkedIn, [t('guestLists.arrivedCol')]: c.arrivedAt ? date(c.arrivedAt) : '',
    }))))],
    [...L('wishes'), () => downloadText(`${slug}-wishes.csv`, toCsv(shownWishes.map((w) => ({ [t('wishes.when')]: date(w.createdAt), [t('wishes.from')]: w.guestName, [t('wishes.wish')]: w.body }))))],
  ];

  const pct = totals.pledged > 0 ? Math.round((Math.min(totals.collected, totals.pledged) / totals.pledged) * 100) : 0;
  const owedVendors = r.budget.reduce((s, b) => s + Math.max(0, b.agreed - b.paid), 0);
  const maxGroup = Math.max(1, ...r.groups.map((g) => g.pledged));
  const maxBudget = Math.max(1, ...r.budget.map((b) => b.agreed));

  return (
    <Box className="report-root">
      <style>{printCss(`${event?.name ?? ''} · ${t('report.printFooter')}`, t('report.page'))}</style>
      <PrintHeader name={event?.name ?? ''} when={eventWhen}
        printedBy={[t('report.printedOn', { date: formatDate(new Date().toISOString().slice(0, 10)) }), user?.name ? t('report.printedBy', { name: user.name }) : ''].filter(Boolean).join(' ')} />
      <header className="report-hero">
        <div className="report-hero-copy">
          {event && <Typography className="report-eyebrow">{t('nav.dashboard')}</Typography>}
          <h1>{event?.name ?? t('nav.dashboard')}</h1>
          <Typography component="p" className="report-event-date">
            <EventOutlined fontSize="small" />
            {eventWhen}
          </Typography>
        </div>
        <div className="report-hero-actions">
          <Button variant="contained" startIcon={<FileDownloadOutlined />} endIcon={<ArrowDropDown />} onClick={(e) => setMenu(e.currentTarget)}
            aria-haspopup="menu" aria-expanded={!!menu} className="report-export">{t('report.export')}</Button>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            slotProps={{ paper: { sx: { width: 320, maxWidth: 'calc(100vw - 32px)' } } }}>
            {!limits.export && (
              <MenuItem onClick={() => { setMenu(null); up.upgrade('export'); }}>
                <ListItemIcon><LockOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('report.locked')} />
              </MenuItem>
            )}
            {exports.map(([title, desc, run]) => (
              <MenuItem key={title} disabled={!limits.export} onClick={() => { setMenu(null); run(); }}>
                <ListItemIcon><FileDownloadOutlined fontSize="small" /></ListItemIcon>
                <ListItemText primary={title} secondary={desc} slotProps={{ secondary: { sx: { fontSize: 12 } } }} />
              </MenuItem>
            ))}
            <Divider />
            <MenuItem onClick={() => { setMenu(null); setTimeout(() => window.print(), 50); }}>
              <ListItemIcon><PrintOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('report.print')} />
            </MenuItem>
          </Menu>
        </div>
      </header>
      {up.dialog}

      {/* Countdown and three headline progress bars. */}
      <Paper className="report-progress" sx={{ p: { xs: 2, sm: 3 }, mb: 2, display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, gap: { xs: 2, md: 4 }, alignItems: { lg: 'center' }, breakInside: 'avoid', '@media print': { flexDirection: 'row', alignItems: 'center', gap: 4 } }}>
        <Box className="report-countdown">
          <Typography sx={{ fontSize: { xs: 34, sm: 44 }, fontFamily: 'Georgia, serif', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', color: plan.daysLeft !== null && plan.daysLeft <= 14 && plan.daysLeft >= 0 ? 'var(--pl-bad)' : 'primary.main' }}>
            {plan.daysLeft === null ? '—' : plan.daysLeft === 0 ? t('plan.today') : plan.daysLeft > 0 ? t('plan.daysToGo', { count: plan.daysLeft }) : t('plan.past', { count: -plan.daysLeft })}
          </Typography>
        </Box>
        <Box sx={{ flex: 1, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 2, '@media print': { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } }}>
          {([
            [t('plan.moneyVsBudget'), totals.collected, Math.max(1, totals.budget), `${money(totals.collected)} / ${money(totals.budget)}`, 'var(--pl-good)'],
            [t('plan.essentials'), plan.essentials.booked, plan.essentials.total, `${plan.essentials.booked} / ${plan.essentials.total}`, 'var(--pl-info)'],
            [t('plan.tasks'), plan.committee.done, Math.max(1, plan.committee.total), `${plan.committee.done} / ${plan.committee.total}`, 'var(--pl-gold)'],
          ] as const).map(([label, v, max, text, color]) => (
            <Box key={label} className="report-progress-item">
              <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.5, gap: 1 }}>
                <Typography variant="caption" color="text.secondary">{label}</Typography>
                <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{Math.round((v / max) * 100)}%</Typography>
              </Stack>
              <Bar value={v} max={max} color={color} />
              <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{text}</Typography>
            </Box>
          ))}
        </Box>
      </Paper>

      <div className="report-metrics">
        <Kpi label={t('totals.pledged')} value={money(totals.pledged)} sub={t('report.people', { count: r.people })} />
        <Kpi label={t('report.collected')} value={money(totals.collected)} sub={t('report.ofPledged', { pct })} tone="var(--pl-good)" />
        <Kpi label={t('report.outstanding')} value={money(totals.outstanding)} tone={totals.outstanding > 0 ? 'var(--pl-warn)' : undefined} />
        <Kpi label={t('report.spent')} value={money(totals.spent)} sub={totals.hostPaid ? t('budget.ofWhichHost', { amount: money(totals.hostPaid) }) : undefined} />
        <Kpi label={t('report.cash')} value={money(totals.cash)} sub={t('report.cashHint')} tone={totals.cash < 0 ? 'var(--pl-bad)' : undefined} />
      </div>

      {/* Risks, highest first, each with a way to go and fix it. */}
      <Box sx={{ mb: 2 }}>
        <Card breakable title={t('plan.attention')} icon={<FlagOutlined />} accent="rose" hint={plan.issues.length ? t('plan.attentionHint') : undefined}>
          {plan.issues.length === 0 ? <Typography variant="body2" color="text.secondary">{t('plan.allGood')}</Typography> : (
            <Stack divider={<Divider flexItem />}>
              {plan.issues.map((i, n) => (
                <Stack key={n} direction="row" className="report-issue" sx={{ alignItems: 'center', gap: 1.5, py: 1.25, flexWrap: 'wrap', '& .MuiButton-root': { ml: 'auto' } }}>
                  <RiskChip risk={i.risk} />
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{t(`plan.issues.${i.key}`, issueVars(i.vars))}</Typography>
                  {i.itemId ? <Button size="small" variant="outlined" onClick={() => setEdit(budget.find((b) => b.id === i.itemId) ?? null)} sx={{ displayPrint: 'none', flexShrink: 0 }}>{t('plan.update')}</Button>
                    : i.category ? <Button size="small" variant="outlined" onClick={() => setEdit({ category: i.category as BudgetItemDoc['category'], paidAmount: 0 })} sx={{ displayPrint: 'none', flexShrink: 0 }}>{t('plan.add')}</Button>
                    : i.link && <Button size="small" component={RouterLink} to={`/e/${eventId}/${i.link}`} sx={{ displayPrint: 'none', flexShrink: 0 }}>{t('plan.open')}</Button>}
                </Stack>
              ))}
            </Stack>
          )}
        </Card>
      </Box>

      {/* Every arrangement agreed so far: vendor, contact, money and due date, riskiest first. */}
      <Box sx={{ mb: 2 }}>
        <Card breakable title={t('plan.arrangements')} icon={<EventAvailableOutlined />} accent="gold" hint={t('plan.arrangementsHint')}
          action={<Stack direction="row" sx={{ gap: 1, displayPrint: 'none' }}>
            <Button size="small" component={RouterLink} to={`/e/${eventId}/budget`}>{t('plan.open')}</Button>
            <NewButton what="budgetItem" size="small" onClick={() => setEdit({ category: 'venue', paidAmount: 0 })} />
          </Stack>}>
          {plan.arrangements.length === 0 ? <Typography variant="body2" color="text.secondary">{t('report.noBudget')}</Typography> : (
            <Box sx={{ overflowX: 'auto', mx: -1, '@media print': { overflow: 'visible' } }}>
              <Box component="table" className="report-vendor-table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, fontVariantNumeric: 'tabular-nums', '& td, & th': { px: 1, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', textAlign: 'left', verticalAlign: 'middle', whiteSpace: 'nowrap' }, '& th': { fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'text.secondary', fontWeight: 500 }, '& .r': { textAlign: 'right' } }}>
                <thead><tr>
                  <th />
                  <th>{t('more.item')}</th><th>{t('more.vendor')}</th><th>{t('vendor.contactCol')}</th>
                  <th className="r">{t('budget.agreed')}</th><th className="r">{t('more.paid')}</th><th className="r">{t('more.balance')}</th>
                  <th>{t('more.dueOn')}</th><th>{t('common.status')}</th><Box component="th" sx={{ displayPrint: 'none' }} />
                </tr></thead>
                <tbody>
                  {plan.arrangements.map((a) => (
                    <Box component="tr" key={a.item.id} onClick={(e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('a, button')) setEdit(a.item); }}
                      sx={{ cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' }, '@media print': { cursor: 'auto' } }}>
                      <td style={{ width: 8 }}>{a.risk && <Tooltip title={t(`plan.risk.${a.risk}`)}><Box sx={{ width: 8, height: 8, borderRadius: 4, bgcolor: RISK_COLORS[a.risk].fg }} /></Tooltip>}</td>
                      <td><b>{t(`budget.categories.${a.item.category}`, { defaultValue: a.item.category })}</b>{a.item.description && <Box component="span" sx={{ color: 'text.secondary' }}> · {a.item.description}</Box>}</td>
                      <td>{a.item.vendor || '—'}{a.item.vendorLocation && <Box sx={{ fontSize: 12, color: 'text.secondary' }}>{a.item.vendorLocation}</Box>}</td>
                      <td>
                        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
                          <Box>{a.item.vendorContact || ''}{a.item.vendorPhone && <Box sx={{ fontSize: 12, color: 'text.secondary' }}>{formatPhone(a.item.vendorPhone)}</Box>}</Box>
                          {a.item.vendorPhone && <Box sx={{ displayPrint: 'none', '& .MuiIconButton-root': { width: 30, height: 30, minWidth: 30, minHeight: 30 } }}><ContactActions phone={a.item.vendorPhone} name={a.item.vendorContact || a.item.vendor || ''} whatsapp={!!a.item.vendorWhatsapp} /></Box>}
                        </Stack>
                      </td>
                      <td className="r">{money(a.item.agreedAmount)}</td>
                      <td className="r">{money(a.item.paidAmount)}</td>
                      <td className="r" style={{ fontWeight: a.balance ? 600 : 400 }}>{money(a.balance)}</td>
                      <td>{a.item.balanceDueOn ? <>{date(a.item.balanceDueOn)}{a.balance > 0 && a.daysToDue !== null && <Box sx={{ fontSize: 12, color: a.daysToDue < 0 ? 'var(--pl-bad)' : a.daysToDue <= 14 ? 'var(--pl-warn)' : 'text.secondary' }}>{a.daysToDue === 0 ? t('plan.dueToday') : a.daysToDue > 0 ? t('plan.dueIn', { count: a.daysToDue }) : t('plan.late', { count: -a.daysToDue })}</Box>}</> : '—'}</td>
                      <td><StatusChip status={a.state === 'paid' ? 'paid' : a.state === 'overdue' ? 'unmatched' : a.state === 'deposit' ? 'part_paid' : 'pledged'} label={t(`plan.state.${a.state}`)} /></td>
                      <Box component="td" sx={{ displayPrint: 'none', width: 40 }}>
                        <Tooltip title={t('plan.update')}>
                          <IconButton size="small" aria-label={t('plan.editItem', { name: a.item.vendor || a.item.description || t(`budget.categories.${a.item.category}`) })} onClick={() => setEdit(a.item)}
                            sx={{ width: 30, height: 30, minWidth: 30, minHeight: 30 }}><EditOutlined fontSize="small" /></IconButton>
                        </Tooltip>
                      </Box>
                    </Box>
                  ))}
                </tbody>
              </Box>
            </Box>
          )}
        </Card>
      </Box>

      <Box className="report-details" sx={{ display: 'grid', gap: 2, mb: 3, '@media print': { gridTemplateColumns: '1fr 1fr', gap: 1.5 } }}>
        {/* Where the pledges stand: one bar split by status, then a line per status. */}
        <Card title={t('report.progress')} icon={<DonutLargeOutlined />} accent="green">
          <Box sx={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', bgcolor: 'var(--pl-track)', mb: 2 }}>
            {ORDER.map((k) => r.status[k].pledged > 0 && (
              <Tooltip key={k} title={`${t(`report.status.${k}`)}: ${money(r.status[k].pledged)}`}>
                <Box sx={{ width: `${(r.status[k].pledged / Math.max(1, totals.pledged)) * 100}%`, bgcolor: STATUS_COLORS[k] }} />
              </Tooltip>
            ))}
          </Box>
          <Stack spacing={1.25}>
            {ORDER.map((k) => (k !== 'overpaid' || r.status.overpaid.count > 0) && (
              <Stack key={k} direction="row" sx={{ alignItems: 'center', gap: 1.5 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: STATUS_COLORS[k], flexShrink: 0 }} />
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{t(`report.status.${k}`)} · <Box component="span" sx={{ color: 'text.secondary' }}>{t('report.people', { count: r.status[k].count })}</Box></Typography>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                  {k === 'paid' || k === 'overpaid' ? money(r.status[k].paid) : k === 'part_paid' ? t('report.balanceOf', { amount: money(r.status[k].balance) }) : money(r.status[k].pledged)}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Card>

        {/* Who still owes the most. */}
        <Card title={t('report.biggest')} icon={<ReceiptLongOutlined />} accent="rose" hint={t('report.biggestHint')}>
          {r.balances.length === 0 ? <Typography variant="body2" color="text.secondary">{t('report.nobodyOwes')}</Typography> : (
            <Stack divider={<Divider flexItem />}>
              {r.balances.slice(0, 8).map((b) => (
                <Stack key={b.pledge.id} direction="row" sx={{ alignItems: 'center', gap: 1, py: 0.5 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.contact?.name ?? '—'}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{t('report.collectedOf', { paid: money(b.paid), pledged: money(b.pledge.amount) })}</Typography>
                  </Box>
                  <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: 'var(--pl-warn)', whiteSpace: 'nowrap' }}>{money(b.balance)}</Typography>
                  <Box sx={{ displayPrint: 'none', '& .MuiIconButton-root': { width: 32, height: 32, minWidth: 32, minHeight: 32 } }}>
                    {b.contact && <ContactActions phone={b.contact.phone} name={b.contact.name} />}
                  </Box>
                </Stack>
              ))}
            </Stack>
          )}
        </Card>

        {/* Pledged and collected per contact group. */}
        <Card title={t('report.byGroup')} icon={<GroupsOutlined />} accent="green">
          <Stack spacing={1.5}>
            {r.groups.map((g) => (
              <Box key={g.group}>
                <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1, mb: 0.5 }}>
                  <Typography variant="body2">{t(`groups.${g.group}`, { defaultValue: g.group })} <Box component="span" sx={{ color: 'text.secondary' }}>· {t('report.people', { count: g.people })}</Box></Typography>
                  <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{t('report.collectedOf', { paid: money(g.paid), pledged: money(g.pledged) })}</Typography>
                </Stack>
                <Bar value={g.paid} back={g.pledged} max={maxGroup} color="var(--pl-good)" />
              </Box>
            ))}
          </Stack>
        </Card>

        {/* Budget: agreed vs paid per category. */}
        <Card title={t('report.budget')} icon={<AccountBalanceWalletOutlined />} accent="gold" hint={owedVendors > 0 ? t('report.owed', { amount: money(owedVendors) }) : undefined}>
          {r.budget.length === 0 ? <Typography variant="body2" color="text.secondary">{t('report.noBudget')}</Typography> : (
            <Stack spacing={1.5}>
              {r.budget.map((b) => {
                const items = budget.filter((x) => x.category === b.category);
                const unpaid = items.filter((x) => x.agreedAmount > x.paidAmount);
                const name = t(`budget.categories.${b.category}`, { defaultValue: b.category });
                return (
                <Box key={b.category}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.5 }}>
                    <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{name}</Typography>
                    <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{t('report.collectedOf', { paid: money(b.paid), pledged: money(b.agreed) })}</Typography>
                    <Stack direction="row" sx={{ displayPrint: 'none', '& .MuiIconButton-root': { width: 30, height: 30, minWidth: 30, minHeight: 30 } }}>
                      <Tooltip title={t('plan.editItem', { name })}>
                        <IconButton size="small" aria-label={t('plan.editItem', { name })} onClick={(e) => (items.length === 1 ? setEdit(items[0]) : setPick({ anchor: e.currentTarget, items, act: 'edit' }))}><SettingsOutlined fontSize="small" /></IconButton>
                      </Tooltip>
                      <Tooltip title={unpaid.length ? t('money.payTitle', { vendor: name }) : t('report.allPaid')}>
                        <span>
                          <IconButton size="small" disabled={!unpaid.length} aria-label={t('money.payTitle', { vendor: name })}
                            onClick={(e) => (unpaid.length === 1 ? setPaying(unpaid[0]) : setPick({ anchor: e.currentTarget, items: unpaid, act: 'pay' }))}><AddIcon fontSize="small" /></IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
                  </Stack>
                  <Bar value={b.paid} back={b.agreed} max={maxBudget} color="var(--pl-info)" />
                </Box>
                );
              })}
            </Stack>
          )}
        </Card>

        {/* Committee: tasks and meetings. */}
        <Card title={t('plan.committee')} icon={<ChecklistOutlined />} accent="gold" action={<Button size="small" component={RouterLink} to={`/e/${eventId}/meetings`} sx={{ displayPrint: 'none' }}>{t('plan.open')}</Button>}>
          <Typography variant="body2" sx={{ mb: 0.5 }}>{t('plan.tasksOf', { done: plan.committee.done, total: plan.committee.total })}{plan.committee.late > 0 && <Box component="span" sx={{ color: 'var(--pl-bad)' }}> · {t('plan.lateTasks', { n: plan.committee.late })}</Box>}</Typography>
          <Bar value={plan.committee.done} max={Math.max(1, plan.committee.total)} color="var(--pl-gold)" />
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 6rem), 1fr))', gap: 1, mt: 2 }}>
            {([
              [t('plan.meetingsHeld'), String(plan.committee.meetingsHeld)],
              [t('plan.lastMeeting'), plan.committee.lastHeld ? date(plan.committee.lastHeld.startsAt) : '—'],
              [t('plan.nextMeeting'), plan.committee.nextMeeting ? date(plan.committee.nextMeeting.startsAt) : t('plan.none')],
            ] as const).map(([k, v]) => (
              <Box key={k} className="report-tile">
                <Typography sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{v}</Typography>
                <Typography variant="caption" color="text.secondary">{k}</Typography>
              </Box>
            ))}
          </Box>
        </Card>

        {/* The agreed theme: colours, dress code, style. */}
        <ThemeSummary />

        {/* Guests: cards opened, answers and who came, each with a way to the list behind it. */}
        <Card wide title={t('report.guests')} icon={<ConfirmationNumberOutlined />} accent="green" hint={t('guests.ringsHint', { cards: gStats.cards, people: gStats.people })} action={<Button size="small" variant="outlined" component={RouterLink} to={`/e/${eventId}/messages?preset=rsvp`} disabled={!r.guests.pending} sx={{ displayPrint: 'none' }}>{t('report.sendReminder')}</Button>}>
          <InvitationRings eventId={eventId} s={gStats} />
        </Card>

        {/* The names behind the rings: who came, opened, confirmed, maybe, won't attend, no answer. */}
        <Card wide title={t('guestLists.title')} icon={<FormatListBulletedOutlined />} accent="green" hint={t('guestLists.hint')}>
          <GuestLists eventId={eventId} cards={cards} contactById={contactById} />
        </Card>
        {/* Wishes guests left on their card pages; the owner and managers can hide or delete them. */}
        <Card wide breakable title={t('wishes.title')} icon={<FavoriteBorderOutlined />} accent="rose"
          hint={wishes.length > shownWishes.length && canModerate ? t('wishes.hintHidden', { count: wishes.length, hidden: wishes.length - shownWishes.length }) : t('wishes.hint', { count: shownWishes.length })}>
          <WishesList wishes={canModerate ? wishes : shownWishes} canModerate={canModerate} />
        </Card>

        {/* Guest steps from list to door, and what guests did last. */}
        <Card title={t('guests.stepsTitle')} icon={<PlaylistAddCheckOutlined />} accent="gold" hint={t('guests.stepsOf', { done: steps.filter((x) => x.done).length, total: steps.length })}>
          <EventStepsList eventId={eventId} steps={steps} />
        </Card>
        <Card title={t('guests.activityTitle')} icon={<TimelineOutlined />} accent="green" hint={t('guests.activityHint')}>
          <GuestActivityList items={activity} />
        </Card>
      </Box>
      {!limits.export && <Box className="report-export-gate" sx={{ displayPrint: 'none' }}><Locked gate="export" onUpgrade={() => up.upgrade('export')} /></Box>}
      <BudgetItemDialog eventId={eventId} budget={budget} edit={edit} setEdit={setEdit} />
      <PayVendorDialog item={paying} onClose={() => setPaying(null)} />
      <Menu anchorEl={pick?.anchor} open={!!pick} onClose={() => setPick(null)}>
        {pick?.items.map((x) => (
          <MenuItem key={x.id} onClick={() => { setPick(null); if (pick.act === 'edit') setEdit(x); else setPaying(x); }}>
            <ListItemText primary={x.vendor || x.description || x.category} secondary={t('report.collectedOf', { paid: money(x.paidAmount), pledged: money(x.agreedAmount) })} />
          </MenuItem>
        ))}
      </Menu>
      <Typography sx={{ display: 'none', displayPrint: 'block', textAlign: 'center', fontSize: 11, color: '#6b7280', mt: 2 }}>{t('report.printFooter')}</Typography>
    </Box>
  );
}
