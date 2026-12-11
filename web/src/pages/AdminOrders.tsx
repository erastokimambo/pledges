import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Chip, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { store } from '../data';
import { DataTable, date } from '../components/ui';
import { CAN_PAY } from '../components/Upgrade';
import type { EventDoc, OrderDoc } from '../domain/types';
import { tzs } from '../site/pricing';

// Super admin: payments customers made to the platform's Lipa number for a plan or SMS bundle.
// Check the money arrived (in the M-Pesa / Mixx / Airtel / HaloPesa statement), then confirm.
// Confirming upgrades the event or adds the SMS straight away; each order can be confirmed once.

const METHOD: Record<string, string> = { mpesa: 'M-Pesa', mixx: 'Mixx', airtel: 'Airtel Money', halopesa: 'HaloPesa', bank: 'Bank', other: 'Other', cash: 'Cash' };

export default function AdminOrders({ events }: { events: EventDoc[] }) {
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
    const what = o.kind === 'plan' ? `upgrade ${eventName(o.eventId)} to ${o.plan}` : `add ${o.sms} SMS to ${eventName(o.eventId)}`;
    if (d === 'paid' && !confirm(`Confirm ${tzs(o.amount)} (ref ${o.reference}) arrived, and ${what}?`)) return;
    const note = d === 'rejected' ? prompt('Why? (shown to you only)', 'Payment not received') ?? undefined : undefined;
    setBusy(o.id);
    try {
      await store.decideOrder!(o.id, d, note);
      setMsg({ sev: 'success', text: d === 'paid' ? `Confirmed: ${what}.` : `Rejected ${o.reference}.` });
      load();
    } catch (e) {
      setMsg({ sev: 'error', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  if (!CAN_PAY) {
    return <Alert severity="info" variant="outlined" sx={{ mb: 3 }}>Customer payments are recorded once the app runs on Supabase.</Alert>;
  }

  return (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 240 }}>
          Customers pay your Lipa number (set under Public prices) and enter the transaction reference. Check it arrived, then confirm.
        </Typography>
        <ToggleButtonGroup size="small" exclusive value={onlyPending ? 'p' : 'a'} onChange={(_, v) => v && setOnlyPending(v === 'p')}>
          <ToggleButton value="p">Waiting</ToggleButton>
          <ToggleButton value="a">All</ToggleButton>
        </ToggleButtonGroup>
        <Button size="small" onClick={load}>Refresh</Button>
      </Stack>
      {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)} sx={{ mb: 2 }}>{msg.text}</Alert>}
      <DataTable
        rows={orders}
        empty={onlyPending ? 'No payments waiting.' : 'No payments yet.'}
        columns={[
          { key: 'd', label: 'Date', render: (o) => date(o.createdAt) },
          { key: 'e', label: 'Event', render: (o) => eventName(o.eventId), text: (o) => eventName(o.eventId) },
          { key: 'k', label: 'For', render: (o) => (o.kind === 'plan' ? `Plan: ${o.plan}` : `${(o.sms ?? 0).toLocaleString('en-US')} SMS`) },
          { key: 'a', label: 'Amount', align: 'right', render: (o) => tzs(o.amount) },
          { key: 'm', label: 'Paid with', render: (o) => [METHOD[o.method] ?? o.method, o.payerPhone].filter(Boolean).join(' · ') },
          { key: 'r', label: 'Reference', render: (o) => o.reference, text: (o) => o.reference },
          {
            key: 's', label: '', render: (o) => o.status === 'pending' ? (
              <Stack direction="row" spacing={1}>
                <Button size="small" variant="contained" disabled={busy === o.id} onClick={() => decide(o, 'paid')}>Confirm</Button>
                <Button size="small" color="error" disabled={busy === o.id} onClick={() => decide(o, 'rejected')}>Reject</Button>
              </Stack>
            ) : <Chip size="small" variant="outlined" label={o.status === 'paid' ? 'Confirmed' : 'Rejected'} color={o.status === 'paid' ? 'success' : 'error'} title={o.note} />,
          },
        ]}
      />
    </>
  );
}
