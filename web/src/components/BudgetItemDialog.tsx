import { useMemo, useState } from 'react';
import { Autocomplete, Box, Button, Divider, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { FormDialog, useDirty } from './actions';
import { DateField, MoneyField, PhoneField } from './fields';
import { useFeedback } from './feedback';
import { formatPhone, normalizePhone } from '../domain/phone';
import { audit } from '../data/event';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { BUDGET_CATEGORIES, CATERING_INCLUDES, VENUE_INCLUDES, type BudgetCategory, type BudgetItemDoc } from '../domain/types';
import { useCollection } from '../data/hooks';
import { VendorPaymentHistory } from './MoneyDialogs';
import { tzs } from '../domain/money';
import { Chip, InputAdornment } from '@mui/material';

const NEW = '__new__';

/** Add or change one budget line (arrangement): money, due date and vendor details. Used on Budget and Reports. */
export function BudgetItemDialog({ eventId, budget, edit, setEdit }: {
  eventId: string; budget: BudgetItemDoc[]; edit: Partial<BudgetItemDoc> | null; setEdit(v: Partial<BudgetItemDoc> | null): void;
}) {
  const { t } = useTranslation();
  const label = (c: string) => ((BUDGET_CATEGORIES as readonly string[]).includes(c) ? t(`budget.categories.${c}`) : c);
  const { user } = useAuth();
  const fb = useFeedback();
  const dirty = useDirty(edit, !!edit);
  // Vendors already used on this event, so picking one by name fills in their details.
  const vendors = useMemo(() => {
    const m = new Map<string, BudgetItemDoc>();
    for (const b of budget) if (b.vendor?.trim()) m.set(b.vendor.trim().toLowerCase(), { ...(m.get(b.vendor.trim().toLowerCase()) ?? {}), ...b });
    return [...m.values()];
  }, [budget]);
  const [adding, setAdding] = useState(false);
  const foodLine = edit?.category === 'catering' || (edit?.category === 'venue' && !!edit.includes?.includes('food'));
  const cards = useCollection('cards', eventId).rows;
  const event = useCollection('events', eventId).rows[0];
  const expected = cards.reduce((n, c) => n + (c.rsvp === 'no' ? 0 : c.headcount ?? 0), 0);
  const weekBefore = event?.date ? new Date(new Date(`${event.date}T12:00:00`).getTime() - 7 * 864e5).toISOString().slice(0, 10) : undefined;
  // Per plate: keep the agreed amount = price × guests while both are set.
  const perPlate = (next: Partial<BudgetItemDoc>) => {
    const p = next.pricePerPlate ?? 0, g = next.guests ?? 0;
    setEdit(p && g ? { ...next, agreedAmount: p * g } : next);
  };
  if (!edit && adding) setAdding(false);
  // Item names this event made up itself ("Tent", "Bridal car"), plus the one being edited.
  const ownItems = useMemo(() => [...new Set([...budget.map((b) => b.category), edit?.category ?? 'venue'])]
    .filter((c) => c.trim() && !(BUDGET_CATEGORIES as readonly string[]).includes(c)), [budget, edit?.category]);
  const hostBad = (edit?.hostPaid ?? 0) > (edit?.paidAmount ?? 0);
  const phoneBad = !!edit?.vendorPhone && !normalizePhone(edit.vendorPhone);
  const emailBad = !!edit?.vendorEmail && !/^\S+@\S+\.\S+$/.test(edit.vendorEmail);

  async function save() {
    if (!edit?.agreedAmount || !edit.category) return;
    const phone = normalizePhone(edit.vendorPhone) ?? undefined;
    const tidy = (v?: string) => v?.trim() || undefined;
    const data = {
      category: edit.category, description: edit.description ?? '', vendor: tidy(edit.vendor), agreedAmount: edit.agreedAmount, paidAmount: edit.paidAmount ?? 0, hostPaid: edit.hostPaid || 0, balanceDueOn: edit.balanceDueOn,
      ...(edit.category === 'venue' ? { includes: edit.includes ?? [] } : {}),
      ...(foodLine ? { pricePerPlate: edit.pricePerPlate || undefined, guests: edit.guests || undefined, headcountDueOn: edit.headcountDueOn, headcountConfirmed: !!edit.headcountConfirmed, includes: edit.includes ?? (edit.category === 'venue' ? ['food'] : ['food', 'staff']), tastingOn: edit.tastingOn } : {}),
      vendorContact: tidy(edit.vendorContact), vendorPhone: phone, vendorWhatsapp: !!phone && !!edit.vendorWhatsapp,
      vendorLocation: tidy(edit.vendorLocation), vendorEmail: tidy(edit.vendorEmail)?.toLowerCase(), vendorNotes: tidy(edit.vendorNotes),
    };
    if (edit.id) await store.update('budgetItems', edit.id, data);
    else await store.create('budgetItems', { eventId, ...data });
    await audit(eventId, user!.uid, 'budget_item', `${data.category} ${data.agreedAmount}`);
    setEdit(null);
    fb.toast({ kind: 'success', text: t('ui.saved') });
  }

  return (
    <FormDialog open={!!edit} dirty={dirty} maxWidth="sm" onClose={() => setEdit(null)} onSave={save} title={edit?.id ? t('budget.edit') : t('budget.add')} saveDisabled={!edit?.agreedAmount || phoneBad || emailBad || hostBad}
      left={edit?.id && (
        <Button color="error" onClick={async () => {
          const name = edit.description || label(edit.category ?? 'other');
          if (!await fb.confirm({ title: t('ui.deleteBudget', { name }), confirmLabel: t('common.delete'), destructive: true })) return;
          try { await store.remove('budgetItems', edit.id!); await audit(eventId, user!.uid, 'delete_budget_item', name); setEdit(null); fb.toast({ kind: 'success', text: t('ui.deleted') }); }
          catch (e) { fb.fail(e); }
        }}>{t('common.delete')}</Button>
      )}>
      <Stack spacing={2} sx={{ mt: 1 }}>
        {adding ? (
          <TextField autoFocus label={t('budget.newItemName')} placeholder={t('budget.newItemHint')} value={edit?.category === 'other' ? '' : edit?.category ?? ''}
            onChange={(e) => setEdit({ ...edit, category: e.target.value || 'other' })}
            slotProps={{ input: { endAdornment: <Button size="small" onClick={() => { setAdding(false); if (!edit?.category?.trim()) setEdit({ ...edit, category: 'venue' }); }}>{t('budget.pickFromList')}</Button> } }} />
        ) : (
          <TextField select label={t('more.item')} value={edit?.category ?? 'venue'}
            onChange={(e) => { if (e.target.value === NEW) { setAdding(true); setEdit({ ...edit, category: 'other' }); } else setEdit({ ...edit, category: e.target.value as BudgetCategory }); }}>
            {[...BUDGET_CATEGORIES, ...ownItems].map((c) => <MenuItem key={c} value={c}>{label(c)}</MenuItem>)}
            <Divider />
            <MenuItem value={NEW} sx={{ color: 'primary.main', fontWeight: 600 }}>{t('budget.addItem')}</MenuItem>
          </TextField>
        )}
        <TextField label={t('more.description')} value={edit?.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
        {edit?.category === 'venue' && (
          <Box>
            <Typography variant="caption" color="text.secondary">{t('catering.venuePackage')}</Typography>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt: 0.5 }}>
              {VENUE_INCLUDES.map((k) => {
                const on = (edit.includes ?? []).includes(k);
                return <Chip key={k} label={t(`catering.items.${k}`)} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} aria-pressed={on}
                  onClick={() => { const cur = edit.includes ?? []; setEdit({ ...edit, includes: on ? cur.filter((x) => x !== k) : [...cur, k] }); }} />;
              })}
            </Stack>
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>{t('catering.venueHint')}</Typography>
          </Box>
        )}
        {foodLine && (
          <Box sx={{ p: 2, borderRadius: 1, bgcolor: 'var(--pl-inset)' }}>
            <Typography variant="subtitle2" sx={{ mb: 1.5 }}>{edit.category === 'venue' ? t('catering.venueFood') : t('catering.title')}</Typography>
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
                <MoneyField label={t('catering.perPlate')} value={edit.pricePerPlate} onChange={(v) => perPlate({ ...edit, pricePerPlate: v ?? undefined })} sx={{ flex: 1 }} />
                <TextField label={t('catering.guests')} value={edit.guests ?? ''} sx={{ flex: 1 }}
                  onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ''), 10); perPlate({ ...edit, guests: Number.isFinite(n) ? n : undefined }); }}
                  slotProps={{ htmlInput: { inputMode: 'numeric' }, input: { endAdornment: expected > 0 && expected !== edit.guests ? <InputAdornment position="end"><Button size="small" onClick={() => perPlate({ ...edit, guests: expected })}>{t('catering.useExpected', { n: expected })}</Button></InputAdornment> : undefined } }}
                  helperText={expected > 0 ? t('catering.expectedHint', { n: expected }) : t('catering.noCards')} />
              </Stack>
              {!!edit.pricePerPlate && !!edit.guests && (
                <Typography variant="body2">{t('catering.total', { price: tzs(edit.pricePerPlate), guests: edit.guests.toLocaleString('en-US'), total: tzs(edit.pricePerPlate * edit.guests) })}</Typography>
              )}
              {!!edit.agreedAmount && (
                <Typography variant="caption" color="text.secondary">{t('catering.deposit', { low: tzs(Math.round(edit.agreedAmount * 0.3)), high: tzs(Math.round(edit.agreedAmount * 0.5)) })}</Typography>
              )}
              <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2, alignItems: { sm: 'flex-start' } }}>
                <DateField label={t('catering.headcountDue')} value={edit.headcountDueOn ?? weekBefore} onChange={(v) => setEdit({ ...edit, headcountDueOn: v })} helperText={t('catering.headcountHint')} />
                <FormControlLabel sx={{ mt: { sm: 1 } }} label={t('catering.confirmed')}
                  control={<Switch checked={!!edit.headcountConfirmed} onChange={(e) => setEdit({ ...edit, headcountConfirmed: e.target.checked, headcountDueOn: edit.headcountDueOn ?? weekBefore })} />} />
              </Stack>
              {edit.category === 'catering' && <Box>
                <Typography variant="caption" color="text.secondary">{t('catering.includes')}</Typography>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt: 0.5 }}>
                  {CATERING_INCLUDES.map((k) => {
                    const on = (edit.includes ?? ['food', 'staff']).includes(k);
                    return <Chip key={k} label={t(`catering.items.${k}`)} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} aria-pressed={on}
                      onClick={() => { const cur = edit.includes ?? ['food', 'staff']; setEdit({ ...edit, includes: on ? cur.filter((x) => x !== k) : [...cur, k] }); }} />;
                  })}
                </Stack>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>{t('catering.includesHint')}</Typography>
              </Box>}
              <DateField label={t('catering.tasting')} value={edit.tastingOn} onChange={(v) => setEdit({ ...edit, tastingOn: v })} />
            </Stack>
          </Box>
        )}
        <MoneyField label={t('budget.agreedTzs')} value={edit?.agreedAmount} onChange={(v) => setEdit({ ...edit, agreedAmount: v ?? undefined })} />
        <MoneyField label={t('budget.paidTzs')} value={edit?.paidAmount ?? 0} onChange={(v) => setEdit({ ...edit, paidAmount: v ?? 0 })} />
        {!!edit?.paidAmount && (
          <MoneyField label={t('budget.hostPaidTzs')} value={edit?.hostPaid ?? 0} onChange={(v) => setEdit({ ...edit, hostPaid: v ?? 0 })}
            error={hostBad} helperText={hostBad ? t('budget.hostPaidTooMuch') : t('budget.hostPaidHint')} />
        )}
        {edit?.id && <VendorPaymentHistory item={edit as BudgetItemDoc} onChange={(v) => setEdit({ ...edit, ...v })} />}
        <DateField label={t('budget.dueOn')} value={edit?.balanceDueOn} onChange={(v) => setEdit({ ...edit, balanceDueOn: v })} />
        <Divider />
        <Typography variant="subtitle2">{t('vendor.section')}</Typography>
        <Autocomplete freeSolo options={vendors} getOptionLabel={(o) => (typeof o === 'string' ? o : o.vendor ?? '')}
          inputValue={edit?.vendor ?? ''}
          onInputChange={(_, v, why) => { if (why === 'input' || why === 'clear') setEdit({ ...edit, vendor: v }); }}
          onChange={(_, v) => {
            if (v && typeof v !== 'string') setEdit({ ...edit, vendor: v.vendor, vendorContact: v.vendorContact, vendorPhone: v.vendorPhone, vendorWhatsapp: v.vendorWhatsapp, vendorLocation: v.vendorLocation, vendorEmail: v.vendorEmail, vendorNotes: v.vendorNotes });
          }}
          renderOption={(props, o) => (
            <Box component="li" {...props} key={o.id}>
              <Box><Typography variant="body2">{o.vendor}</Typography>
                <Typography variant="caption" color="text.secondary">{[label(o.category), o.vendorLocation, o.vendorPhone && formatPhone(o.vendorPhone)].filter(Boolean).join(' · ')}</Typography></Box>
            </Box>
          )}
          renderInput={(p) => <TextField {...p} label={t('vendor.name')} helperText={vendors.length ? t('vendor.nameHint') : undefined} />} />
        <TextField label={t('vendor.contact')} value={edit?.vendorContact ?? ''} onChange={(e) => setEdit({ ...edit, vendorContact: e.target.value })} />
        <Box>
          <PhoneField label={t('vendor.phone')} value={edit?.vendorPhone ? (edit.vendorPhone.startsWith('+255') ? formatPhone(edit.vendorPhone) : edit.vendorPhone) : ''}
            onChange={(v) => setEdit({ ...edit, vendorPhone: v, vendorWhatsapp: edit?.vendorPhone ? edit.vendorWhatsapp : true })}
            error={phoneBad} helperText={phoneBad ? t('contacts.phoneInvalid') : undefined} />
          {!!edit?.vendorPhone && (
            <FormControlLabel sx={{ mt: 0.5 }} label={t('vendor.whatsapp')}
              control={<Switch checked={!!edit.vendorWhatsapp} onChange={(e) => setEdit({ ...edit, vendorWhatsapp: e.target.checked })} />} />
          )}
        </Box>
        <TextField label={t('vendor.location')} placeholder={t('vendor.locationHint')} value={edit?.vendorLocation ?? ''} onChange={(e) => setEdit({ ...edit, vendorLocation: e.target.value })} />
        <TextField label={t('vendor.email')} type="email" value={edit?.vendorEmail ?? ''} onChange={(e) => setEdit({ ...edit, vendorEmail: e.target.value })}
          error={emailBad} helperText={emailBad ? t('auth.errors.invalid-email') : undefined} />
        <TextField label={t('vendor.notes')} placeholder={t('vendor.notesHint')} multiline minRows={2} value={edit?.vendorNotes ?? ''} onChange={(e) => setEdit({ ...edit, vendorNotes: e.target.value })} />
      </Stack>
    </FormDialog>
  );
}
