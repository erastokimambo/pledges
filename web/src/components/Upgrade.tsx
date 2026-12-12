// Upgrade prompts and the "pay and record your payment" dialog.
// Until a payment gateway is connected, customers pay the platform's Lipa number (set on the
// Super admin page) and type the transaction reference here; a super admin confirms it.
import { useState, type ReactNode } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack,
  TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import WorkspacePremiumOutlined from '@mui/icons-material/WorkspacePremiumOutlined';
import { useNavigate } from 'react-router-dom';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useTranslation } from 'react-i18next';
import { CopyButton } from './actions';
import { PhoneField } from './fields';
import { normalizePhone } from '../domain/phone';
import { store } from '../data';
import { useCollection } from '../data/hooks';
import { planOf, planRank, planThatAllows, upgradeCost, validReference, type Gate } from '../domain/plans';
import type { EventDoc, PaymentMethod, PlanId } from '../domain/types';
import { cardDesignPrice, planPrice, tzs, usePlan } from '../site/pricing';

// Labels and texts come from upgrade.* and payments.methods.* in i18n.ts.
const METHODS: PaymentMethod[] = ['mpesa', 'mixx', 'airtel', 'halopesa', 'bank', 'other'];

/** Payments to the platform are recorded only on the Supabase backend (and the demo). */
export const CAN_PAY = !!store.requestOrder;

type Want = { kind: 'plan'; plan?: 'event' | 'plus' } | { kind: 'sms'; sms?: number } | { kind: 'design' };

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
    /** Ask our designer to make the event's card, for the card design fee. */
    designCard() { setState({ want: { kind: 'design' } }); },
    dialog: event && state ? <PayDialog event={event} want={state.want} gate={state.gate} onClose={() => setState(null)} /> : null,
  };
}

/** Shown instead of a page or a button when the plan does not include it. */
export function Locked({ gate, onUpgrade, children }: { gate: Gate; onUpgrade: () => void; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Paper sx={{ p: 3, mb: 3, display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <LockOutlinedIcon color="action" />
      <Box sx={{ flex: '1 1 260px' }}>
        <Typography variant="subtitle2">{t('upgrade.lockedTitle')}</Typography>
        <Typography variant="body2" color="text.secondary">{t(`upgrade.gates.${gate}`)}</Typography>
        {children}
      </Box>
      <Button variant="contained" onClick={onUpgrade}>{t('upgrade.seePlans')}</Button>
    </Paper>
  );
}

/** Alert with an Upgrade button, for when an action was refused by the plan. */
export function LimitAlert({ gate, onUpgrade, onClose }: { gate: Gate | null; onUpgrade: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  if (!gate) return null;
  return (
    <Alert severity="warning" onClose={onClose} sx={{ mb: 2 }} action={<Button size="small" color="inherit" onClick={onUpgrade}>{t('upgrade.upgrade')}</Button>}>
      {t(`upgrade.gates.${gate}`)}
    </Alert>
  );
}

function PayDialog({ event, want, gate, onClose }: { event: EventDoc; want: Want; gate?: Gate; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith('sw') ? 'sw' : 'en';
  const { pricing, plan: current, limitsOf } = usePlan(event);
  const [kind, setKind] = useState<'plan' | 'sms' | 'design'>(want.kind);
  const [brief, setBrief] = useState('');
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
    : kind === 'design' ? cardDesignPrice(pricing)
    : pricing.smsBundles.find((b) => b.sms === sms)?.price ?? 0;
  const canChoose = kind === 'plan' ? !!plan : kind === 'design' ? !!brief.trim() : !!sms;
  const payTo = (pricing.payTo ?? []).filter((p) => p.number.trim());
  const name = (p: PlanId) => pricing.plans.find((x) => x.id === p)?.name[lang] ?? p;
  const limitLine = (p: PlanId) => {
    const l = limitsOf(p);
    return t('upgrade.limitLine', { contributors: l.contributors ?? t('upgrade.unlimited'), committee: l.committee ?? t('upgrade.unlimited'), sms: l.sms });
  };

  async function submit() {
    setBusy(true); setErr('');
    try {
      await store.requestOrder!({
        eventId: event.id, kind, plan: kind === 'plan' ? plan : undefined, sms: kind === 'sms' ? sms : undefined,
        brief: kind === 'design' ? brief.trim() : undefined, method, payerPhone: normalizePhone(phone) ?? phone.trim(), reference,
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
      <DialogTitle>{kind === 'plan' ? t('upgrade.titlePlan') : kind === 'design' ? t('design.title') : t('upgrade.buySms')}</DialogTitle>
      <DialogContent>
        {done ? (
          <Alert severity="success" sx={{ mt: 1 }}>
            {t('upgrade.thanks', {
              amount: tzs(amount), reference: reference.trim().toUpperCase(),
              what: kind === 'plan' ? t('upgrade.thanksPlan', { plan: name(plan!) }) : kind === 'design' ? t('design.thanks') : t('upgrade.thanksSms', { sms: sms!.toLocaleString('en-US') }),
            })}
          </Alert>
        ) : (
          <Stack spacing={2.5} sx={{ mt: 1 }}>
            {gate && <Alert severity="info">{t(`upgrade.gates.${gate}`)}</Alert>}
            {kind !== 'design' && (
              <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, v) => v && setKind(v)}>
                <ToggleButton value="plan" disabled={!higher.length}>{t('upgrade.upgradePlan')}</ToggleButton>
                <ToggleButton value="sms">{t('upgrade.buySms')}</ToggleButton>
              </ToggleButtonGroup>
            )}

            {kind === 'design' ? (
              <Stack spacing={1.5}>
                <Typography variant="body2" color="text.secondary">{t('design.intro', { amount: tzs(amount) })}</Typography>
                <TextField label={t('design.brief')} value={brief} onChange={(e) => setBrief(e.target.value)}
                  multiline minRows={3} fullWidth helperText={t('design.briefHelp')}
                  slotProps={{ htmlInput: { maxLength: 2000 } }} />
              </Stack>
            ) : kind === 'plan' ? (
              <Stack spacing={1}>
                <Typography variant="body2" color="text.secondary">{t('upgrade.onPlan', { plan: name(current) })}</Typography>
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
              <TextField select label={t('upgrade.bundle')} value={sms ?? ''} onChange={(e) => setSms(Number(e.target.value))}>
                {pricing.smsBundles.map((b) => (
                  <MenuItem key={b.sms} value={b.sms}>{b.sms.toLocaleString('en-US')} SMS · {tzs(b.price)}</MenuItem>
                ))}
              </TextField>
            )}

            {!CAN_PAY ? (
              <Alert severity="info">{kind === 'design' ? t('design.noPayTo') : t('upgrade.soon')}</Alert>
            ) : !payTo.length ? (
              <Alert severity="info">{kind === 'design' ? t('design.noPayTo') : t('upgrade.noPayTo')}</Alert>
            ) : (
              <>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{t('upgrade.payTo', { amount: tzs(amount) })}</Typography>
                  {payTo.map((p, i) => (
                    <Stack key={i} direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
                      <Typography variant="body2">
                        {t(`payments.methods.${p.method}`, { defaultValue: p.method })}: <b id={`payto-${i}`}>{p.number}</b>{p.name ? ` (${p.name})` : ''}
                      </Typography>
                      {/* Lipa numbers are pasted into the money app: one-click copy. */}
                      <CopyButton value={p.number.replace(/\s/g, '')} selectEl={() => document.getElementById(`payto-${i}`)} />
                    </Stack>
                  ))}
                </Box>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('upgrade.enterDetails')}</Typography>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                    <TextField select label={t('upgrade.paidWith')} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} sx={{ minWidth: 160 }}>
                      {METHODS.map((v) => <MenuItem key={v} value={v}>{t(`payments.methods.${v}`)}</MenuItem>)}
                    </TextField>
                    <PhoneField label={t('upgrade.phoneThatPaid')} value={phone} onChange={setPhone} />
                  </Stack>
                  <TextField label={t('payments.txRef')} value={reference} onChange={(e) => setReference(e.target.value)}
                    helperText={t('upgrade.refHelp')} fullWidth sx={{ mt: 1.5 }} />
                </Box>
                {err && <Alert severity="error">{err}</Alert>}
              </>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{done ? t('common.close') : t('common.cancel')}</Button>
        {!done && CAN_PAY && payTo.length > 0 && (
          <Button variant="contained" disabled={busy || !canChoose || !validReference(reference)} onClick={submit}>{t('upgrade.iHavePaid')}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** Plan, usage and payments for one event (Billing page). */
export function PlanPanel({ event, contributors, committee }: { event: EventDoc; contributors: number; committee: number }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith('sw') ? 'sw' : 'en';
  const { pricing, plan, limits } = usePlan(event);
  const up = useUpgrade(event);
  const name = pricing.plans.find((x) => x.id === plan)?.name[lang] ?? plan;
  const usage = (used: number, limit: number | null) => (limit == null ? `${used}` : t('upgrade.usage', { used, limit }));
  const near = (used: number, limit: number | null) => limit != null && used >= limit * 0.9;

  return (
    <Paper sx={{ p: 3 }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 1.5 }}>
        <Typography variant="subtitle2">{t('upgrade.plan')}</Typography>
        <Chip size="small" label={name} color={plan === 'free' ? 'default' : 'primary'} />
        <Box sx={{ flex: 1 }} />
        {plan !== 'plus' && <Button size="small" variant="contained" onClick={() => up.upgrade()}>{t('upgrade.upgrade')}</Button>}
      </Stack>
      <Stack direction="row" sx={{ gap: 3, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h6" color={near(contributors, limits.contributors) ? 'warning.main' : undefined}>{usage(contributors, limits.contributors)}</Typography>
          <Typography variant="caption" color="text.secondary">{t('upgrade.contributors')}</Typography>
        </Box>
        <Box>
          <Typography variant="h6" color={near(committee, limits.committee) ? 'warning.main' : undefined}>{usage(committee, limits.committee)}</Typography>
          <Typography variant="caption" color="text.secondary">{t('upgrade.committee')}</Typography>
        </Box>
      </Stack>
      {up.dialog}
    </Paper>
  );
}

/** Top bar: a quiet "Plan · SMS left" chip that opens Billing. Turns amber near a limit or low on SMS. */
export function PlanChip({ event }: { event: EventDoc }) {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const lang = i18n.language.startsWith('sw') ? 'sw' : 'en';
  const { pricing, plan, limits } = usePlan(event);
  const contributors = useCollection('contacts', event.id).rows.length;
  const committee = useCollection('members', event.id).rows.filter((m) => m.role !== 'owner').length;
  const near = (used: number, limit: number | null) => limit != null && used >= limit * 0.9;
  const lowSms = event.smsCredits < 50;
  const warn = near(contributors, limits.contributors) || near(committee, limits.committee) || lowSms;
  const name = pricing.plans.find((x) => x.id === plan)?.name[lang] ?? plan;
  return (
    <Tooltip title={t('upgrade.chipTip')}>
      <Chip size="small" variant="outlined" clickable icon={<WorkspacePremiumOutlined />}
        label={`${name} · ${t('upgrade.chipSms', { n: event.smsCredits.toLocaleString('en-US') })}`}
        color={warn ? 'warning' : 'default'}
        onClick={() => nav(`/e/${event.id}/billing`)}
        sx={{ display: warn ? 'inline-flex' : { xs: 'none', sm: 'inline-flex' }, color: warn ? undefined : 'text.secondary', borderColor: warn ? undefined : 'divider', fontVariantNumeric: 'tabular-nums' }} />
    </Tooltip>
  );
}
