import { useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { NewButton, useNewParam } from '../components/actions';
import { ContactActions } from '../components/ContactActions';
import { formatPhone, normalizePhone } from '../domain/phone';

import { useTranslation } from 'react-i18next';
import { useEventData } from '../data/event';
import { store } from '../data';
import { newId } from '../data/repo';
import { DataTable, PageHeader, Stat, date, money } from '../components/ui';
import { ImportDialog } from '../components/ImportDialog';
import { BudgetItemDialog } from '../components/BudgetItemDialog';
import { PayVendorDialog, ReceiveMoneyDialog } from '../components/MoneyDialogs';
import type { MoneyInDoc } from '../domain/types';
import { BUDGET_FIELDS, downloadText, toCsv } from '../domain/csv';
import { BUDGET_CATEGORIES, type BudgetItemDoc } from '../domain/types';


const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);

export default function Budget() {
  const { t } = useTranslation();
  const label = (c: string) => ((BUDGET_CATEGORIES as readonly string[]).includes(c) ? t(`budget.categories.${c}`) : c);
  const { eventId, budget, totals, moneyIn } = useEventData();
  const [paying, setPaying] = useState<BudgetItemDoc | null>(null);
  const [receiving, setReceiving] = useState<Partial<MoneyInDoc> | null>(null);
  const [edit, setEdit] = useState<Partial<BudgetItemDoc> | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  useNewParam(() => setEdit({ category: 'venue', paidAmount: 0 }));

  return (
    <>
      <PageHeader
        title={t('nav.budget')}
        subtitle={t('budget.subtitle')}
        actions={<>
          <Button variant="outlined" onClick={() => setImportOpen(true)}>{t('common.import')}</Button>
          <Button variant="outlined" onClick={() => downloadText('budget.csv', toCsv(budget.map((b) => ({ [t('more.item')]: label(b.category), [t('more.description')]: b.description, [t('more.vendor')]: b.vendor ?? '', [t('vendor.contact')]: b.vendorContact ?? '', [t('vendor.phone')]: b.vendorPhone ? formatPhone(b.vendorPhone) : '', [t('vendor.whatsapp')]: b.vendorPhone ? (b.vendorWhatsapp ? 'Yes' : 'No') : '', [t('vendor.location')]: b.vendorLocation ?? '', [t('vendor.email')]: b.vendorEmail ?? '', [t('budget.agreed')]: b.agreedAmount, [t('more.paid')]: b.paidAmount, [t('budget.fromHost')]: b.hostPaid ?? 0, [t('more.balance')]: b.agreedAmount - b.paidAmount, [t('more.dueOn')]: b.balanceDueOn ?? '' }))))}>{t('common.export')}</Button>
          <Button variant="outlined" onClick={() => setReceiving({ source: 'hosts' })}>{t('money.receive')}</Button>
          <NewButton what="budgetItem" onClick={() => setEdit({ category: 'venue', paidAmount: 0 })} />
        </>}
      />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, mb: 3 }}>
        <Stat label={t('totals.budget')} value={totals.budget} />
        {totals.otherIn > 0 && <Stat label={t('money.otherIn')} value={totals.otherIn} tone="good" />}
        <Stat label={t('totals.spent')} value={totals.spent} />
        {totals.hostPaid > 0 && <Stat label={t('budget.paidByHost')} value={totals.hostPaid} />}
        <Stat label={t('budget.balanceToVendors')} value={totals.budgetBalance} />
        <Stat label={t('totals.gap')} value={totals.gap} tone={totals.gap >= 0 ? 'good' : 'bad'} />
      </Stack>
      <DataTable
        rows={budget}
        onRowClick={(b) => setEdit(b)}
        columns={[
          { key: 'cat', label: t('more.item'), render: (b) => label(b.category), text: (b) => `${b.category} ${label(b.category)}` },
          { key: 'desc', label: t('more.description'), render: (b) => b.description, text: (b) => b.description },
          { key: 'vendor', label: t('more.vendor'), render: (b) => b.vendor ?? '—', text: (b) => `${b.vendor ?? ''} ${b.vendorLocation ?? ''}` },
          { key: 'contact', label: t('vendor.contactCol'), render: (b) => [b.vendorContact, b.vendorPhone && formatPhone(b.vendorPhone)].filter(Boolean).join(' · '), text: (b) => `${b.vendorContact ?? ''} ${b.vendorPhone ?? ''} ${b.vendorPhone ? formatPhone(b.vendorPhone) : ''}` },
          { key: 'reach', label: t('contactActions.column'), noSort: true, render: (b) => b.vendorPhone ? <ContactActions phone={b.vendorPhone} name={b.vendorContact || b.vendor || ''} whatsapp={!!b.vendorWhatsapp} /> : '' },
          { key: 'agreed', label: t('budget.agreed'), align: 'right', render: (b) => money(b.agreedAmount), sort: (b) => b.agreedAmount, total: (rs) => money(sum(rs, (b) => b.agreedAmount)) },
          { key: 'paid', label: t('more.paid'), align: 'right', render: (b) => money(b.paidAmount), sort: (b) => b.paidAmount, total: (rs) => money(sum(rs, (b) => b.paidAmount)) },
          ...(budget.some((b) => b.hostPaid) ? [{ key: 'host', label: t('budget.fromHost'), align: 'right' as const, render: (b: BudgetItemDoc) => (b.hostPaid ? money(b.hostPaid) : ''), sort: (b: BudgetItemDoc) => b.hostPaid ?? 0, total: (rs: BudgetItemDoc[]) => money(sum(rs, (b) => b.hostPaid ?? 0)) }] : []),
          { key: 'bal', label: t('more.balance'), align: 'right', render: (b) => money(b.agreedAmount - b.paidAmount), sort: (b) => b.agreedAmount - b.paidAmount, total: (rs) => money(sum(rs, (b) => b.agreedAmount - b.paidAmount)) },
          { key: 'due', label: t('more.dueOn'), render: (b) => date(b.balanceDueOn), sort: (b) => b.balanceDueOn ?? '' },
          { key: 'pay', label: '', noSort: true, render: (b) => (b.agreedAmount > b.paidAmount
            ? <Button size="small" variant="outlined" onClick={(e) => { e.stopPropagation(); setPaying(b); }} aria-label={t('money.payTitle', { vendor: b.vendor || label(b.category) })}>{t('money.pay')}</Button>
            : '') },
        ]}
      />
      {moneyIn.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>{t('money.inTitle')}</Typography>
          <DataTable rows={moneyIn} onRowClick={(m) => setReceiving(m)}
            columns={[
              { key: 'd', label: t('money.receivedOn'), render: (m) => date(m.receivedOn), sort: (m) => m.receivedOn },
              { key: 'f', label: t('money.from'), render: (m) => m.fromName || (m.source === 'hosts' ? t('money.fromHosts') : t('money.fromOther')), text: (m) => `${m.fromName} ${m.source}` },
              { key: 's', label: t('money.source'), render: (m) => (m.source === 'hosts' ? t('money.fromHosts') : t('money.fromOther')) },
              { key: 'm', label: t('money.method'), render: (m) => [t(`payments.methods.${m.method}`), m.reference].filter(Boolean).join(' · ') },
              { key: 'a', label: t('money.amount'), align: 'right', render: (m) => money(m.amount), sort: (m) => m.amount, total: (rs) => money(sum(rs, (m) => m.amount)) },
            ]} />
        </Box>
      )}
      <PayVendorDialog item={paying} onClose={() => setPaying(null)} />
      <ReceiveMoneyDialog eventId={eventId} edit={receiving} setEdit={setReceiving} />
      <BudgetItemDialog eventId={eventId} budget={budget} edit={edit} setEdit={setEdit} />
      <ImportDialog
        open={importOpen} onClose={() => setImportOpen(false)} title={t('budget.importTitle')} fields={BUDGET_FIELDS} templateName="budget-template.csv"
        onCommit={async (rows) => {
          const batch = newId();
          const docs = rows.map((r) => {
            const c = String(r.values.category).toLowerCase();
            return {
              eventId, category: BUDGET_CATEGORIES.find((x) => c.includes(x)) ?? (String(r.values.category).trim() || 'other'),
              description: String(r.values.description ?? r.values.category), vendor: r.values.vendor ? String(r.values.vendor) : undefined,
              vendorContact: r.values.vendorContact ? String(r.values.vendorContact) : undefined, vendorLocation: r.values.vendorLocation ? String(r.values.vendorLocation) : undefined,
              vendorPhone: normalizePhone(r.values.vendorPhone ? String(r.values.vendorPhone) : '') ?? undefined,
              agreedAmount: Number(r.values.agreedAmount), paidAmount: Number(r.values.paidAmount ?? 0), hostPaid: Math.min(Number(r.values.paidAmount ?? 0), Number(r.values.hostPaid ?? 0)) || undefined, importBatchId: batch,
            };
          });
          await store.createMany('budgetItems', docs);
          return docs.length;
        }}
      />
    </>
  );
}
