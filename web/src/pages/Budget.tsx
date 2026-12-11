import { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { newId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, Stat, date, money } from '../components/ui';
import { ImportDialog } from '../components/ImportDialog';
import { BUDGET_FIELDS, downloadText, toCsv } from '../domain/csv';
import { BUDGET_CATEGORIES, type BudgetCategory, type BudgetItemDoc } from '../domain/types';


export default function Budget() {
  const { t } = useTranslation();
  const label = (c: string) => t(`budget.categories.${c}`, { defaultValue: c });
  const { user } = useAuth();
  const { eventId, budget, totals } = useEventData();
  const [edit, setEdit] = useState<Partial<BudgetItemDoc> | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  async function save() {
    if (!edit?.agreedAmount || !edit.category) return;
    const data = { category: edit.category, description: edit.description ?? '', vendor: edit.vendor, agreedAmount: edit.agreedAmount, paidAmount: edit.paidAmount ?? 0, balanceDueOn: edit.balanceDueOn };
    if (edit.id) await store.update('budgetItems', edit.id, data);
    else await store.create('budgetItems', { eventId, ...data });
    await audit(eventId, user!.uid, 'budget_item', `${data.category} ${data.agreedAmount}`);
    setEdit(null);
  }

  return (
    <>
      <PageHeader
        title={t('nav.budget')}
        subtitle={t('budget.subtitle')}
        actions={<>
          <Button variant="outlined" onClick={() => setImportOpen(true)}>{t('common.import')}</Button>
          <Button variant="outlined" onClick={() => downloadText('budget.csv', toCsv(budget.map((b) => ({ [t('more.item')]: label(b.category), [t('more.description')]: b.description, [t('more.vendor')]: b.vendor ?? '', [t('budget.agreed')]: b.agreedAmount, [t('more.paid')]: b.paidAmount, [t('more.balance')]: b.agreedAmount - b.paidAmount, [t('more.dueOn')]: b.balanceDueOn ?? '' }))))}>{t('common.export')}</Button>
          <Button variant="contained" onClick={() => setEdit({ category: 'venue', paidAmount: 0 })}>{t('common.add')}</Button>
        </>}
      />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, mb: 3 }}>
        <Stat label={t('totals.budget')} value={totals.budget} />
        <Stat label={t('totals.spent')} value={totals.spent} />
        <Stat label={t('budget.balanceToVendors')} value={totals.budgetBalance} />
        <Stat label={t('totals.gap')} value={totals.gap} tone={totals.gap >= 0 ? 'good' : 'bad'} />
      </Stack>
      <DataTable
        rows={budget}
        onRowClick={(b) => setEdit(b)}
        columns={[
          { key: 'cat', label: t('more.item'), render: (b) => label(b.category), text: (b) => `${b.category} ${label(b.category)}` },
          { key: 'desc', label: t('more.description'), render: (b) => b.description, text: (b) => b.description },
          { key: 'vendor', label: t('more.vendor'), render: (b) => b.vendor ?? '—', text: (b) => b.vendor ?? '' },
          { key: 'agreed', label: t('budget.agreed'), align: 'right', render: (b) => money(b.agreedAmount) },
          { key: 'paid', label: t('more.paid'), align: 'right', render: (b) => money(b.paidAmount) },
          { key: 'bal', label: t('more.balance'), align: 'right', render: (b) => money(b.agreedAmount - b.paidAmount) },
          { key: 'due', label: t('more.dueOn'), render: (b) => date(b.balanceDueOn) },
        ]}
      />
      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>{edit?.id ? t('budget.edit') : t('budget.add')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField select label={t('more.item')} value={edit?.category ?? 'venue'} onChange={(e) => setEdit({ ...edit, category: e.target.value as BudgetCategory })}>
              {BUDGET_CATEGORIES.map((c) => <MenuItem key={c} value={c}>{label(c)}</MenuItem>)}
            </TextField>
            <TextField label={t('more.description')} value={edit?.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            <TextField label={t('more.vendor')} value={edit?.vendor ?? ''} onChange={(e) => setEdit({ ...edit, vendor: e.target.value })} />
            <TextField label={t('budget.agreedTzs')} type="number" value={edit?.agreedAmount ?? ''} onChange={(e) => setEdit({ ...edit, agreedAmount: Number(e.target.value) })} />
            <TextField label={t('budget.paidTzs')} type="number" value={edit?.paidAmount ?? 0} onChange={(e) => setEdit({ ...edit, paidAmount: Number(e.target.value) })} />
            <TextField label={t('budget.dueOn')} type="date" value={edit?.balanceDueOn ?? ''} onChange={(e) => setEdit({ ...edit, balanceDueOn: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          {edit?.id && <Button color="error" sx={{ mr: 'auto' }} onClick={async () => { await store.remove('budgetItems', edit.id!); setEdit(null); }}>{t('common.delete')}</Button>}
          <Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={save} disabled={!edit?.agreedAmount}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>
      <ImportDialog
        open={importOpen} onClose={() => setImportOpen(false)} title={t('budget.importTitle')} fields={BUDGET_FIELDS} templateName="budget-template.csv"
        onCommit={async (rows) => {
          const batch = newId();
          const docs = rows.map((r) => {
            const c = String(r.values.category).toLowerCase();
            return {
              eventId, category: (BUDGET_CATEGORIES.find((x) => c.includes(x)) ?? 'other') as BudgetCategory,
              description: String(r.values.description ?? r.values.category), vendor: r.values.vendor ? String(r.values.vendor) : undefined,
              agreedAmount: Number(r.values.agreedAmount), paidAmount: Number(r.values.paidAmount ?? 0), importBatchId: batch,
            };
          });
          await store.createMany('budgetItems', docs);
          return docs.length;
        }}
      />
    </>
  );
}
