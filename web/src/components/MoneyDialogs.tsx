// Budget money movements: "+ Receive money" (non-pledge money given to the event) and "Pay" (a payment to a vendor,
// kept as history and added to the budget line's paid amount). One dialog each, same fields everywhere.
import { useState } from 'react';
import { Box, Button, IconButton, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { useTranslation } from 'react-i18next';
import { FormDialog } from './actions';
import { DateField, MoneyField } from './fields';
import { useFeedback } from './feedback';
import { store } from '../data';
import { audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { useAuth } from '../auth/AuthContext';
import { tzs } from '../domain/money';
import { formatDate } from '../domain/dates';
import type { BudgetItemDoc, MoneyInDoc, MoneySource, PaymentMethod, VendorPaymentDoc } from '../domain/types';

const METHODS: PaymentMethod[] = ['cash', 'mpesa', 'mixx', 'airtel', 'halopesa', 'bank', 'other'];
const localToday = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

function MethodRef({ method, reference, onMethod, onReference }: { method: PaymentMethod; reference?: string; onMethod(m: PaymentMethod): void; onReference(r: string): void }) {
  const { t } = useTranslation();
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
      <TextField select label={t('money.method')} value={method} onChange={(e) => onMethod(e.target.value as PaymentMethod)} sx={{ flex: 1 }}>
        {METHODS.map((m) => <MenuItem key={m} value={m}>{t(`payments.methods.${m}`)}</MenuItem>)}
      </TextField>
      <TextField label={t('money.reference')} value={reference ?? ''} onChange={(e) => onReference(e.target.value)} sx={{ flex: 1 }} />
    </Stack>
  );
}

/** Money given that isn't a pledge. `edit` with an id changes or deletes an existing one. */
export function ReceiveMoneyDialog({ eventId, edit, setEdit }: { eventId: string; edit: Partial<MoneyInDoc> | null; setEdit(v: Partial<MoneyInDoc> | null): void }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const { user } = useAuth();
  if (!edit) return null;
  const save = async () => {
    const data = { amount: edit.amount!, source: edit.source ?? 'hosts', fromName: edit.fromName?.trim() ?? '', receivedOn: edit.receivedOn ?? localToday(), method: edit.method ?? 'cash', reference: edit.reference?.trim() || undefined, note: edit.note?.trim() || undefined };
    if (edit.id) await store.update('moneyIn', edit.id, data);
    else await store.create('moneyIn', { eventId, ...data });
    await audit(eventId, user!.uid, 'money_in', `${data.fromName || data.source} ${data.amount}`);
    setEdit(null);
    fb.toast({ kind: 'success', text: t('money.received', { amount: tzs(data.amount) }) });
  };
  return (
    <FormDialog open title={edit.id ? t('money.editIn') : t('money.receiveTitle')} dirty={!!edit.amount} onClose={() => setEdit(null)} onSave={save} saveDisabled={!edit.amount}
      left={edit.id && (
        <Button color="error" onClick={async () => {
          if (!await fb.confirm({ title: t('money.deleteIn', { amount: tzs(edit.amount ?? 0) }), confirmLabel: t('common.delete'), destructive: true })) return;
          try { await store.remove('moneyIn', edit.id!); setEdit(null); fb.toast({ kind: 'success', text: t('ui.deleted') }); } catch (e) { fb.fail(e); }
        }}>{t('common.delete')}</Button>
      )}>
      <Stack spacing={2} sx={{ mt: 1 }}>
        <ToggleButtonGroup exclusive fullWidth size="small" value={edit.source ?? 'hosts'} onChange={(_, v: MoneySource | null) => v && setEdit({ ...edit, source: v })}>
          <ToggleButton value="hosts">{t('money.fromHosts')}</ToggleButton>
          <ToggleButton value="other">{t('money.fromOther')}</ToggleButton>
        </ToggleButtonGroup>
        <MoneyField autoFocus label={t('money.amount')} value={edit.amount} onChange={(v) => setEdit({ ...edit, amount: v ?? undefined })} />
        <TextField label={t('money.fromName')} placeholder={t('money.fromNameHint')} value={edit.fromName ?? ''} onChange={(e) => setEdit({ ...edit, fromName: e.target.value })} />
        <DateField label={t('money.receivedOn')} value={edit.receivedOn ?? localToday()} onChange={(v) => setEdit({ ...edit, receivedOn: v })} />
        <MethodRef method={edit.method ?? 'cash'} reference={edit.reference} onMethod={(m) => setEdit({ ...edit, method: m })} onReference={(r) => setEdit({ ...edit, reference: r })} />
        <TextField label={t('money.note')} multiline minRows={2} value={edit.note ?? ''} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
        <Typography variant="caption" color="text.secondary">{t('money.receiveHint')}</Typography>
      </Stack>
    </FormDialog>
  );
}

/** Record a payment to the vendor of `item`: saved as history, and added to the line's paid (and hosts') amount. */
export function PayVendorDialog({ item, onClose }: { item: BudgetItemDoc | null; onClose(): void }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const { user } = useAuth();
  const balance = item ? Math.max(0, item.agreedAmount - item.paidAmount) : 0;
  const [p, setP] = useState<Partial<VendorPaymentDoc>>({});
  const [forId, setForId] = useState<string | null>(null);
  if (item && forId !== item.id) { setForId(item.id); setP({ amount: balance || undefined, source: 'pledges', method: 'cash', paidOn: localToday() }); }
  if (!item) return null;
  const tooMuch = (p.amount ?? 0) > balance && balance > 0;
  const save = async () => {
    const amount = p.amount!;
    const source = p.source ?? 'pledges';
    await store.create('vendorPayments', { eventId: item.eventId, budgetItemId: item.id, amount, source, paidOn: p.paidOn ?? localToday(), method: p.method ?? 'cash', reference: p.reference?.trim() || undefined, note: p.note?.trim() || undefined });
    await store.update('budgetItems', item.id, { paidAmount: item.paidAmount + amount, hostPaid: Math.min(item.paidAmount + amount, (item.hostPaid ?? 0) + (source === 'hosts' ? amount : 0)) });
    await audit(item.eventId, user!.uid, 'pay_vendor', `${item.vendor || item.category} ${amount}`);
    onClose();
    fb.toast({ kind: 'success', text: t('money.paid', { amount: tzs(amount), vendor: item.vendor || item.description || item.category }) });
  };
  return (
    <FormDialog open title={t('money.payTitle', { vendor: item.vendor || item.description || item.category })} dirty={!!p.amount && p.amount !== balance} onClose={onClose} onSave={save}
      saveLabel={t('money.paySave')} saveDisabled={!p.amount}>
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography variant="body2" color="text.secondary">{t('money.payBalance', { agreed: tzs(item.agreedAmount), paid: tzs(item.paidAmount), balance: tzs(balance) })}</Typography>
        <MoneyField autoFocus label={t('money.amount')} value={p.amount} onChange={(v) => setP({ ...p, amount: v ?? undefined })}
          helperText={tooMuch ? t('money.moreThanBalance') : undefined} />
        <ToggleButtonGroup exclusive fullWidth size="small" value={p.source ?? 'pledges'} onChange={(_, v: 'pledges' | 'hosts' | null) => v && setP({ ...p, source: v })} aria-label={t('money.paidFrom')}>
          <ToggleButton value="pledges">{t('money.fromPledges')}</ToggleButton>
          <ToggleButton value="hosts">{t('money.byHosts')}</ToggleButton>
        </ToggleButtonGroup>
        <DateField label={t('money.paidOn')} value={p.paidOn ?? localToday()} onChange={(v) => setP({ ...p, paidOn: v })} />
        <MethodRef method={p.method ?? 'cash'} reference={p.reference} onMethod={(m) => setP({ ...p, method: m })} onReference={(r) => setP({ ...p, reference: r })} />
        <TextField label={t('money.note')} value={p.note ?? ''} onChange={(e) => setP({ ...p, note: e.target.value })} />
      </Stack>
    </FormDialog>
  );
}

/** Payments recorded against one budget line, newest first. Removing one takes it back off the line's paid amount. */
export function VendorPaymentHistory({ item, onChange }: { item: BudgetItemDoc; onChange?(v: { paidAmount: number; hostPaid: number }): void }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const rows = useCollection('vendorPayments', item.eventId).rows.filter((v) => v.budgetItemId === item.id).sort((a, b) => b.paidOn.localeCompare(a.paidOn));
  if (!rows.length) return null;
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{t('money.history')}</Typography>
      {rows.map((v) => (
        <Stack key={v.id} direction="row" sx={{ alignItems: 'center', gap: 1, py: 0.5, borderTop: '1px solid', borderColor: 'divider', fontVariantNumeric: 'tabular-nums' }}>
          <Typography variant="body2" sx={{ width: 96, flexShrink: 0 }}>{formatDate(v.paidOn)}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{tzs(v.amount)}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 0 }} noWrap>
            {[v.source === 'hosts' ? t('money.byHosts') : t('money.fromPledges'), t(`payments.methods.${v.method}`), v.reference].filter(Boolean).join(' · ')}
          </Typography>
          <Tooltip title={t('money.undo')}>
            <IconButton size="small" aria-label={t('money.undoPayment', { amount: tzs(v.amount) })} sx={{ width: 30, height: 30, minWidth: 30, minHeight: 30 }}
              onClick={async () => {
                if (!await fb.confirm({ title: t('money.undoPayment', { amount: tzs(v.amount) }), confirmLabel: t('common.delete'), destructive: true })) return;
                try {
                  await store.remove('vendorPayments', v.id);
                  const paid = Math.max(0, item.paidAmount - v.amount);
                  const next = { paidAmount: paid, hostPaid: Math.min(paid, Math.max(0, (item.hostPaid ?? 0) - (v.source === 'hosts' ? v.amount : 0))) };
                  await store.update('budgetItems', item.id, next);
                  onChange?.(next);
                } catch (e) { fb.fail(e); }
              }}><DeleteOutline fontSize="small" /></IconButton>
          </Tooltip>
        </Stack>
      ))}
    </Box>
  );
}
