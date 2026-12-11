// Upgrade prompts and the "pay and record your payment" dialog.
// Until a payment gateway is connected, customers pay the platform's Lipa number (set on the
// Super admin page) and type the transaction reference here; a super admin confirms it.
import { useState, type ReactNode } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack,
  TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { store } from '../data';
import { useCollection } from '../data/hooks';
import { planOf, planRank, planThatAllows, upgradeCost, validReference, type Gate } from '../domain/plans';
import type { EventDoc, PaymentMethod, PlanId } from '../domain/types';
import { planPrice, tzs, usePlan } from '../site/pricing';
import { date } from './ui';

const METHODS: [PaymentMethod, string][] = [
  ['mpesa', 'M-Pesa'], ['mixx', 'Mixx by Yas'], ['airtel', 'Airtel Money'], ['halopesa', 'HaloPesa'], ['bank', 'Bank'], ['other', 'Other'],
];
const methodName = (m: PaymentMethod) => METHODS.find(([v]) => v === m)?.[1] ?? m;

export const GATE_TEXT: Record<Gate, string> = {
  contributors: 'You have reached the number of contributors your plan allows.',
  committee: 'You have reached the number of committee members your plan allows.',
  cards: 'Invitation cards with QR code and RSVP come with the Event and Plus plans.',
  smsMatching: 'Reading payments from M-Pesa, Mixx, Airtel Money and HaloPesa SMS comes with the Event and Plus plans.',
  export: 'CSV export for Excel comes with the Event and Plus plans.',
};

/** Payments to the platform are recorded only on the Supabase backend (and the demo). */
export const CAN_PAY = !!store.requestOrder;

type Want = { kind: 'plan'; plan?: 'event' | 'plus' } | { kind: 'sms'; sms?: number };

/** Opens the upgrade dialog from anywhere on an event page. */
export function useUpgrade(event?: EventDoc) {
  const [state, setState] = useState<{ want: Want; gate?: Gate } | null>(null);
  const { limitsOf } = usePlan(event);
  return {
    /** Upgrade to lift a gate (picks the cheapest plan that does). */
    upgrade(gate?: Gate, need = 1, used = 0) {
      const p = gate ? planThatAllows(gate, planOf(event), limitsOf, need, used) : null;
      setState({ want: { kind: 'plan', plan: (p ?? undefined) as 'event' | 'plus' | undefined }, gate });
    },
    buySms() { setState({ want: { kind: 'sms' } }); },
    dialog: event && state ? <PayDialog event={event} want={state.want} gate={state.gate} onClose={() => setState(null)} /> : null,
  };
}

/** Shown instead of a page or a button when the plan does not include it. */
export function Locked({ gate, onUpgrade, children }: { gate: Gate; onUpgrade: () => void; children?: ReactNode }) {
  return (
    <Paper sx={{ p: 3, mb: 3, display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <LockOutlinedIcon color="action" />
      <Box sx={{ flex: '1 1 260px' }}>
        <Typography variant="subtitle2">Upgrade to use this</Typography>
        <Typography variant="body2" color="text.secondary">{GATE_TEXT[gate]}</Typography>
        {children}
      </Box>
      <Button variant="contained" onClick={onUpgrade}>See plans</Button>
    </Paper>
  );
}

/** Alert with an Upgrade button, for when an action was refused by the plan. */
export function LimitAlert({ gate, onUpgrade, onClose }: { gate: Gate | null; onUpgrade: () => void; onClose: () => void }) {
  if (!gate) return null;
  return (
    <Alert severity="warning" onClose={onClose} sx={{ mb: 2 }} action={<Button size="small" color="inherit" onClick={onUpgrade}>Upgrade</Button>}>
      {GATE_TEXT[gate]}
    </Alert>
  );
}

function PayDialog({ event, want, gate, onClose }: { event: EventDoc; want: Want; gate?: Gate; onClose: () => void }) {
  const { pricing, plan: current, limitsOf } = usePlan(event);
  const [kind, setKind] = useState<'plan' | 'sms'>(want.kind);
  const higher = (['event', 'plus'] as const).filter((p) => planRank(p) > planRank(current));
  const [plan, setPlan] = useState<'event' | 'plus' | undefined>(
    (want.kind === 'plan' && want.plan) || higher[0],
  );
  const [sms, setSms] = useState<number | undefined>((want.kind === 'sms' && want.sms) || pricing.smsBundles[0]?.sms);
  const [method, setMethod] = useState<PaymentMethod>('mpesa');
  const [phone, setPhone] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);

  const amount = kind === 'plan'
    ? plan ? upgradeCost(planPrice(pricing, current), planPrice(pricing, plan)) : 0
    : pricing.smsBundles.find((b) => b.sms === sms)?.price ?? 0;
  const canChoose = kind === 'plan' ? !!plan : !!sms;
  const payTo = (pricing.payTo ?? []).filter((p) => p.number.trim());
  const name = (p: PlanId) => pricing.plans.find((x) => x.id === p)?.name.en ?? p;
  const limitLine = (p: PlanId) => {
    const l = limitsOf(p);
    return `${l.contributors == null ? 'Unlimited' : l.contributors} contributors · ${l.committee == null ? 'unlimited' : l.committee} committee · ${l.sms} SMS included`;
  };

  async function submit() {
    setBusy(true); setErr('');
    try {
      await store.requestOrder!({
        eventId: event.id, kind, plan: kind === 'plan' ? plan : undefined, sms: kind === 'sms' ? sms : undefined,
        method, payerPhone: phone.trim(), reference,
      });
      setDone(true);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{kind === 'plan' ? 'Upgrade this event' : 'Buy SMS'}</DialogTitle>
      <DialogContent>
        {done ? (
          <Alert severity="success" sx={{ mt: 1 }}>
            Thank you. We have your payment of {tzs(amount)} (reference {reference.trim().toUpperCase()}). We'll confirm it shortly, and
            {kind === 'plan' ? ` the event moves to ${name(plan!)}` : ` ${sms!.toLocaleString('en-US')} SMS are added`} as soon as we do.
          </Alert>
        ) : (
          <Stack spacing={2.5} sx={{ mt: 1 }}>
            {gate && <Alert severity="info">{GATE_TEXT[gate]}</Alert>}
            <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, v) => v && setKind(v)}>
              <ToggleButton value="plan" disabled={!higher.length}>Upgrade plan</ToggleButton>
              <ToggleButton value="sms">Buy SMS</ToggleButton>
            </ToggleButtonGroup>

            {kind === 'plan' ? (
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">This event is on {name(current)}. You pay only the difference.</Typography>
                {higher.map((p) => (
                  <Paper key={p} variant="outlined" onClick={() => setPlan(p)}
                    sx={{ p: 1.5, cursor: 'pointer', borderColor: plan === p ? 'primary.main' : undefined, borderWidth: plan === p ? 2 : 1 }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                      <Typography variant="subtitle2">{name(p)}</Typography>
                      <Typography variant="subtitle2">{tzs(upgradeCost(planPrice(pricing, current), planPrice(pricing, p)))}</Typography>
                    </Stack>
                    <Typography variant="caption" color="text.secondary">{limitLine(p)}</Typography>
                  </Paper>
                ))}
              </Stack>
            ) : (
              <TextField select label="Bundle" value={sms ?? ''} onChange={(e) => setSms(Number(e.target.value))}>
                {pricing.smsBundles.map((b) => (
                  <MenuItem key={b.sms} value={b.sms}>{b.sms.toLocaleString('en-US')} SMS · {tzs(b.price)}</MenuItem>
                ))}
              </TextField>
            )}

            {!CAN_PAY ? (
              <Alert severity="info">Online upgrades open soon. To upgrade now, contact us on WhatsApp.</Alert>
            ) : !payTo.length ? (
              <Alert severity="info">Payment details are not set up yet. Contact us on WhatsApp to upgrade.</Alert>
            ) : (
              <>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 0.5 }}>1. Pay {tzs(amount)} to</Typography>
                  {payTo.map((p, i) => (
                    <Typography key={i} variant="body2">
                      {methodName(p.method)}: <b>{p.number}</b>{p.name ? ` (${p.name})` : ''}
                    </Typography>
                  ))}
                </Box>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>2. Enter the details from your payment SMS</Typography>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                    <TextField select label="Paid with" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} sx={{ minWidth: 160 }}>
                      {METHODS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
                    </TextField>
                    <TextField label="Phone that paid" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
                  </Stack>
                  <TextField label="Transaction reference" value={reference} onChange={(e) => setReference(e.target.value)}
                    helperText="The code at the start of the confirmation SMS, e.g. QWE12RTY34" fullWidth sx={{ mt: 1.5 }} />
                </Box>
                {err && <Alert severity="error">{err}</Alert>}
              </>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{done ? 'Close' : 'Cancel'}</Button>
        {!done && CAN_PAY && payTo.length > 0 && (
          <Button variant="contained" disabled={busy || !canChoose || !validReference(reference)} onClick={submit}>I have paid</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** Plan, usage and payments for one event (Dashboard). */
export function PlanPanel({ event, contributors, committee }: { event: EventDoc; contributors: number; committee: number }) {
  const { pricing, plan, limits } = usePlan(event);
  const up = useUpgrade(event);
  const orders = useCollection('orders', CAN_PAY ? event.id : undefined).rows;
  const name = pricing.plans.find((x) => x.id === plan)?.name.en ?? plan;
  const usage = (used: number, limit: number | null) => (limit == null ? `${used}` : `${used} of ${limit}`);
  const near = (used: number, limit: number | null) => limit != null && used >= limit * 0.9;

  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 1.5 }}>
        <Typography variant="subtitle2">Plan</Typography>
        <Chip size="small" label={name} color={plan === 'free' ? 'default' : 'primary'} />
        <Box sx={{ flex: 1 }} />
        <Button size="small" onClick={() => up.buySms()}>Buy SMS</Button>
        {plan !== 'plus' && <Button size="small" variant="contained" onClick={() => up.upgrade()}>Upgrade</Button>}
      </Stack>
      <Stack direction="row" sx={{ gap: 3, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h6" color={near(contributors, limits.contributors) ? 'warning.main' : undefined}>{usage(contributors, limits.contributors)}</Typography>
          <Typography variant="caption" color="text.secondary">Contributors</Typography>
        </Box>
        <Box>
          <Typography variant="h6" color={near(committee, limits.committee) ? 'warning.main' : undefined}>{usage(committee, limits.committee)}</Typography>
          <Typography variant="caption" color="text.secondary">Committee members</Typography>
        </Box>
        <Box>
          <Typography variant="h6">{event.smsCredits.toLocaleString('en-US')}</Typography>
          <Typography variant="caption" color="text.secondary">SMS left</Typography>
        </Box>
      </Stack>
      {orders.length > 0 && (
        <Box sx={{ mt: 2 }}>
          {[...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5).map((o) => (
            <Stack key={o.id} direction="row" sx={{ py: 0.75, borderTop: '1px solid', borderColor: 'divider', gap: 2, justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <Typography variant="body2">
                {o.kind === 'plan' ? `Upgrade to ${pricing.plans.find((x) => x.id === o.plan)?.name.en ?? o.plan}` : `${(o.sms ?? 0).toLocaleString('en-US')} SMS`}
                {' · '}{tzs(o.amount)} · {o.reference} · {date(o.createdAt)}
              </Typography>
              <Chip size="small" label={o.status === 'pending' ? 'Waiting for confirmation' : o.status === 'paid' ? 'Confirmed' : 'Not received'}
                color={o.status === 'paid' ? 'success' : o.status === 'rejected' ? 'error' : 'warning'} variant="outlined" />
            </Stack>
          ))}
        </Box>
      )}
      {up.dialog}
    </Paper>
  );
}
