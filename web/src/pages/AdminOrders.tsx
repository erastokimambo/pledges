import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Chip, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { store } from '../data';
import { DataTable, date } from '../components/ui';
import { CAN_PAY } from '../components/Upgrade';
import type { EventDoc, OrderDoc } from '../domain/types';
import { tzs } from '../site/pricing';

// Super admin: payments customers made to the platform's Lipa number for a plan or SMS bundle.
// Check the money arrived (in the M-Pesa / Mixx / Airtel / HaloPesa statement), then confirm.
// Confirming upgrades the event or adds the SMS straight away; each order can be confirmed once.


export default function AdminOrders({ events }: { events: EventDoc[] }) {
  const { t } = useTranslation();
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [onlyPending, setOnlyPending] = useState(true);
  const [msg, setMsg] = useState<{ sev: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const eventName = (id: string) => events.find((e) => e.id === id)?.name ?? id;

  const load = useCallback(() => {
    store.listOrders?.(onlyPending).then(setOrders).catch((e) => setMsg({ sev: 'error', text: (e as Error).message }));
  }, [onlyPending]);
  useEffect(load, [load]);

  async function decide(o: OrderDoc, d: 'paid' | 'rejected') {
    const what = o.kind === 'plan' ? t('orders.whatPlan', { event: eventName(o.eventId), plan: o.plan }) : t('orders.whatSms', { sms: o.sms, event: eventName(o.eventId) });
    if (d === 'paid' && !confirm(t('orders.confirmAsk', { amount: tzs(o.amount), reference: o.reference, what }))) return;
    const note = d === 'rejected' ? prompt(t('orders.why'), t('orders.notReceived')) ?? undefined : undefined;
    setBusy(o.id);
    try {
      await store.decideOrder!(o.id, d, note);
      setMsg({ sev: 'success', text: d === 'paid' ? t('orders.confirmed', { what }) : t('orders.rejected', { reference: o.reference }) });
      load();
    } catch (e) {
      setMsg({ sev: 'error', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  if (!CAN_PAY) {
    return <Alert severity="info" variant="outlined" sx={{ mb: 3 }}>{t('orders.notLive')}</Alert>;
  }

  return (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 240 }}>
          Customers pay your Lipa number (set under Public prices) and enter the transaction reference. Check it arrived, then confirm.
        </Typography>
        <ToggleButtonGroup size="small" exclusive value={onlyPending ? 'p' : 'a'} onChange={(_, v) => v && setOnlyPending(v === 'p')}>
          <ToggleButton value="p">{t('orders.waiting')}</ToggleButton>
          <ToggleButton value="a">{t('more.all')}</ToggleButton>
        </ToggleButtonGroup>
        <Button size="small" onClick={load}>{t('orders.refresh')}</Button>
      </Stack>
      {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)} sx={{ mb: 2 }}>{msg.text}</Alert>}
      <DataTable
        rows={orders}
        empty={onlyPending ? t('orders.emptyWaiting') : t('orders.empty')}
        columns={[
          { key: 'd', label: t('common.date'), render: (o) => date(o.createdAt) },
          { key: 'e', label: t('more.event'), render: (o) => eventName(o.eventId), text: (o) => eventName(o.eventId) },
          { key: 'k', label: t('orders.for'), render: (o) => (o.kind === 'plan' ? t('orders.planFor', { plan: o.plan }) : t('upgrade.smsCount', { sms: (o.sms ?? 0).toLocaleString('en-US') })) },
          { key: 'a', label: t('common.amount'), align: 'right', render: (o) => tzs(o.amount) },
          { key: 'm', label: t('orders.paidWith'), render: (o) => [t(`payments.methods.${o.method}`, { defaultValue: o.method }), o.payerPhone].filter(Boolean).join(' · ') },
          { key: 'r', label: t('more.reference'), render: (o) => o.reference, text: (o) => o.reference },
          {
            key: 's', label: '', render: (o) => o.status === 'pending' ? (
              <Stack direction="row" spacing={1}>
                <Button size="small" variant="contained" disabled={busy === o.id} onClick={() => decide(o, 'paid')}>{t('orders.confirm')}</Button>
                <Button size="small" color="error" disabled={busy === o.id} onClick={() => decide(o, 'rejected')}>{t('orders.reject')}</Button>
              </Stack>
            ) : <Chip size="small" variant="outlined" label={o.status === 'paid' ? 'Confirmed' : 'Rejected'} color={o.status === 'paid' ? 'success' : 'error'} title={o.note} />,
          },
        ]}
      />
    </>
  );
}
