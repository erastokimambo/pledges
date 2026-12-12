import { useMemo, useState, type ReactNode } from 'react';
import WhatsApp from '@mui/icons-material/WhatsApp';
import SmsOutlined from '@mui/icons-material/SmsOutlined';
import './reports.css';
import './billing.css';
import { Alert, Box, Button, Chip, Paper, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEventData } from '../data/event';
import { useCollection } from '../data/hooks';
import { DataTable } from '../components/ui';
import { CAN_PAY, PlanPanel, useUpgrade } from '../components/Upgrade';
import { messageRates, tzs, usePlan } from '../site/pricing';
import { BILLING_TIME_ZONE, billingDay, statement, usageByKind, type StatementLine, type UsageRow } from '../domain/billing';

const num = (n: number) => n.toLocaleString('en-US');
const LOW_SMS = 50;
/** WhatsApp messages queue but don't send until a provider is added (see messaging notes). */
const WHATSAPP_LIVE = false;

/** Billing: prepaid SMS/WhatsApp balance, the plan, rates, where credits went, and a statement. */
export default function Billing() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith('sw') ? 'sw' : 'en';
  const { event, eventId, contacts, pledges, paid } = useEventData();
  const members = useCollection('members', eventId).rows;
  const messages = useCollection('messages', eventId).rows;
  const orders = useCollection('orders', CAN_PAY ? eventId : undefined).rows;
  const { pricing } = usePlan(event);
  const up = useUpgrade(event);
  const rate = messageRates(pricing);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filtered = Boolean(from || to);
  const invalidRange = Boolean(from && to && from > to);
  const activity = useMemo(() => {
    const includes = (timestamp: string) => {
      if (!filtered) return true;
      const day = billingDay(timestamp);
      return (!from || day >= from) && (!to || day <= to);
    };
    const selectedMessages = messages.filter((message) => includes(message.sentAt ?? message.createdAt));
    const selectedOrders = orders.filter((order) => includes(order.createdAt));
    const usage = usageByKind(selectedMessages);
    return {
      usage: filtered && !selectedMessages.some((message) => message.status !== 'failed') ? [] : usage,
      lines: statement(selectedOrders, selectedMessages),
    };
  }, [filtered, from, to, messages, orders]);
  const statementDate = new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    dateStyle: 'medium', timeZone: BILLING_TIME_ZONE,
  });
  // People a reminder would go to: anyone who still owes on a pledge.
  const owing = useMemo(() => new Set(pledges.filter((p) => p.amount - (paid.get(p.id) ?? 0) > 0).map((p) => p.contactId)).size, [pledges, paid]);
  if (!event) return null;

  const sms = event.smsCredits ?? 0;
  const wa = event.whatsappCredits ?? 0;
  const smsTone = sms === 0 ? 'error' : sms < LOW_SMS || sms < owing ? 'warning' : undefined;
  const pending = orders.filter((o) => o.status === 'pending' && o.kind === 'sms');
  const kind = (k: string) => t(`messages.kinds.${k}`);
  const planName = (id?: string) => pricing.plans.find((x) => x.id === id)?.name[lang] ?? id ?? '';
  const cost = (r: UsageRow) => r.sms.units * rate.sms + r.whatsapp.units * rate.whatsapp;
  const sum = (rows: UsageRow[], f: (r: UsageRow) => number) => rows.reduce((a, r) => a + f(r), 0);

  const wallet = (label: string, icon: ReactNode, left: number, perUnit: number, note: ReactNode, action?: ReactNode, tone?: 'error' | 'warning') => (
    <Paper component="article" className="report-card report-section billing-wallet">
      <header className="report-card-heading">
        <span className="report-card-icon" aria-hidden="true">{icon}</span>
        <Typography component="h2" className="report-card-title">{label}</Typography>
      </header>
      <Typography component="p" className="billing-balance" sx={{ color: tone ? `${tone}.main` : 'var(--report-ink)' }}>{num(left)}</Typography>
      <Typography variant="body2" color="text.secondary">{t('billing.worth', { cost: tzs(left * perUnit) })}</Typography>
      <footer className="billing-wallet-footer">{note}{action}</footer>
    </Paper>
  );

  return (
    <div className="report-root billing-root">
      <header className="report-hero billing-hero">
        <div className="report-hero-copy">
          <Typography className="report-eyebrow">{event.name}</Typography>
          <h1>{t('billing.title')}</h1>
          <Typography component="p" className="report-event-date">{t('billing.subtitle')}</Typography>
        </div>
        <Button variant="contained" className="report-export" onClick={() => up.buySms()}>
          {t('billing.buySms')}
        </Button>
      </header>

      {pending.map((o) => (
        <Alert key={o.id} severity="warning" sx={{ mb: 2 }}>{t('billing.pendingTopUp', { sms: num(o.sms ?? 0), amount: tzs(o.amount) })}</Alert>
      ))}

      {/* Prepaid balances */}
      <div className="billing-wallets">
        {wallet(t('billing.smsLeft'), <SmsOutlined />, sms, rate.sms, (
          <Stack sx={{ gap: 0.5 }}>
            {smsTone && <Typography variant="body2" color={`${smsTone}.main`} sx={{ fontWeight: 600 }}>{sms === 0 ? t('billing.empty') : t('billing.low')}</Typography>}
            <Typography variant="body2" color="text.secondary">{t('billing.owing', { n: owing })} · {t('billing.enough', { n: num(sms) })}</Typography>
          </Stack>
        ), undefined, smsTone)}
        {wallet(t('billing.waLeft'), <WhatsApp />, wa, rate.whatsapp, (
          !WHATSAPP_LIVE && <Typography variant="body2" color="text.secondary">{t('billing.waOff')}</Typography>
        ), (
          <Tooltip title={WHATSAPP_LIVE ? '' : t('billing.waOff')}>
            <span><Button size="small" variant="outlined" disabled={!WHATSAPP_LIVE}>{t('billing.buyMore')}</Button></span>
          </Tooltip>
        ))}
      </div>
      <Typography component="p" variant="body2" className="billing-prepaid">{t('billing.prepaid')}</Typography>

      {/* Plan and limits */}
      <Box className="billing-plan">
        <PlanPanel event={event} contributors={contacts.length} committee={members.filter((m) => m.role !== 'owner').length} />
      </Box>

      <Paper component="fieldset" className="report-card report-section billing-filter">
        <Typography component="legend" className="report-card-title">{t('billing.dateRange')}</Typography>
        <div className="billing-filter-fields">
          <TextField type="date" label={t('billing.from')} value={from} onChange={(e) => setFrom(e.target.value)}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: to || undefined } }} />
          <TextField type="date" label={t('billing.to')} value={to} onChange={(e) => setTo(e.target.value)}
            error={invalidRange} helperText={invalidRange ? t('billing.invalidRange') : undefined}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: from || undefined } }} />
          <Button disabled={!filtered} onClick={() => { setFrom(''); setTo(''); }}>{t('billing.clearDates')}</Button>
        </div>
      </Paper>

      {/* Rates and where credits went */}
      <Paper component="article" className="report-card report-section billing-section">
        <header className="report-card-header billing-usage-header">
          <Box>
            <Typography component="h2" className="report-card-title">{t('billing.usage')}</Typography>
            <Typography variant="body2" color="text.secondary">{t('billing.usageHint')}</Typography>
          </Box>
          <Box className="billing-rates">
            <Typography variant="overline" color="text.secondary">{t('billing.rates')}</Typography>
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              <Chip size="small" label={`${t('billing.smsRate')} ${tzs(rate.sms)} ${t('billing.perSms')}`} />
              <Chip size="small" label={`${t('billing.waRate')} ${tzs(rate.whatsapp)} ${t('billing.perWa')}`} />
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, maxWidth: 360 }}>{t('billing.rateHint')}</Typography>
          </Box>
        </header>
        <DataTable<UsageRow> rows={activity.usage} empty={t(filtered ? 'billing.noActivity' : 'billing.none')} columns={[
          { key: 'k', label: t('billing.use'), render: (r) => kind(r.id), total: () => <b>{t('billing.total')}</b> },
          { key: 'sn', label: `SMS · ${t('billing.sent')}`, align: 'right', render: (r) => r.sms.n ? num(r.sms.n) : '—', sort: (r) => r.sms.n, total: (rs) => num(sum(rs, (r) => r.sms.n)) },
          { key: 'su', label: `SMS · ${t('billing.units')}`, align: 'right', render: (r) => r.sms.units ? num(r.sms.units) : '—', sort: (r) => r.sms.units, total: (rs) => num(sum(rs, (r) => r.sms.units)) },
          { key: 'wn', label: `WhatsApp · ${t('billing.sent')}`, align: 'right', render: (r) => r.whatsapp.n ? num(r.whatsapp.n) : '—', sort: (r) => r.whatsapp.n, total: (rs) => num(sum(rs, (r) => r.whatsapp.n)) },
          { key: 'c', label: t('billing.cost'), align: 'right', render: (r) => cost(r) ? tzs(cost(r)) : '—', sort: cost, total: (rs) => <b>{tzs(sum(rs, cost))}</b> },
        ]} />
        <Button component={RouterLink} to={`/e/${eventId}/messages`} size="small" sx={{ mt: 1 }}>{t('billing.seeAll')}</Button>
      </Paper>

      {/* Statement: top-ups and use */}
      <Paper component="article" className="report-card report-section billing-section">
        <header className="report-card-header">
          <div>
            <Typography component="h2" className="report-card-title">{t('billing.statement')}</Typography>
            <Typography variant="body2" color="text.secondary">{t('billing.statementHint')}</Typography>
          </div>
        </header>
        <DataTable<StatementLine> rows={activity.lines} empty={t(filtered ? 'billing.noActivity' : 'billing.none')} columns={[
          { key: 'at', label: t('billing.when'), render: (l) => { const instant = new Date(l.at); return Number.isNaN(instant.getTime()) ? '—' : statementDate.format(instant); }, sort: (l) => l.at },
          { key: 'what', label: t('billing.what'), render: (l) => l.type === 'order'
            ? <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                <span>{l.order.kind === 'sms' ? t('billing.topUp', { sms: num(l.order.sms ?? 0) }) : l.order.kind === 'design' ? t('billing.cardDesign') : t('billing.planUp', { plan: planName(l.order.plan) })} · {tzs(l.order.amount)}</span>
                {l.order.status !== 'paid' && <Chip size="small" variant="outlined" color={l.order.status === 'pending' ? 'warning' : 'error'} label={t(l.order.status === 'pending' ? 'billing.pendingTag' : 'billing.rejectedTag')} />}
              </Stack>
            : t('billing.usedFor', { what: `${kind(l.kind)} (${l.channel === 'sms' ? 'SMS' : 'WhatsApp'})`, n: l.n }) },
          { key: 'ch', label: t('billing.change'), align: 'right', sort: (l) => l.change,
            render: (l) => l.change === 0 ? '—' : <Box component="span" sx={{ color: l.change > 0 ? 'success.main' : 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{l.change > 0 ? '+' : '−'}{num(Math.abs(l.change))}</Box> },
          { key: 'cost', label: t('billing.cost'), align: 'right', sort: (l) => (l.type === 'use' ? -l.change * (l.channel === 'sms' ? rate.sms : rate.whatsapp) : 0),
            render: (l) => l.type === 'use' ? tzs(-l.change * (l.channel === 'sms' ? rate.sms : rate.whatsapp)) : '—' },
        ]} />
      </Paper>
      {up.dialog}
    </div>
  );
}
