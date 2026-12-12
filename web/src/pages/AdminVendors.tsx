import { useMemo } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useCollection } from '../data/hooks';
import { DataTable, date, money } from '../components/ui';
import { ContactActions } from '../components/ContactActions';
import { downloadText, toCsv } from '../domain/csv';
import { formatPhone } from '../domain/phone';
import type { BudgetItemDoc, EventDoc } from '../domain/types';

/** One vendor as seen across every event: merged by phone number, or by name when there is no phone. */
export interface VendorRow {
  id: string; name: string; contact?: string; phone?: string; whatsapp: boolean; location?: string; email?: string; notes?: string;
  categories: string[]; eventIds: string[]; agreed: number; lastUsed: string;
}

export function vendorDirectory(items: BudgetItemDoc[]): VendorRow[] {
  const byKey = new Map<string, VendorRow>();
  for (const b of [...items].sort((x, y) => x.createdAt.localeCompare(y.createdAt))) {
    const name = b.vendor?.trim();
    if (!name && !b.vendorPhone) continue;
    const key = b.vendorPhone || `name:${(name ?? '').toLowerCase()}`;
    const v = byKey.get(key) ?? { id: key, name: name ?? '', whatsapp: false, categories: [], eventIds: [], agreed: 0, lastUsed: '' };
    // Newer entries win for the details; older ones fill gaps.
    v.name = name || v.name;
    v.contact = b.vendorContact || v.contact;
    v.phone = b.vendorPhone || v.phone;
    v.whatsapp = b.vendorPhone ? !!b.vendorWhatsapp : v.whatsapp;
    v.location = b.vendorLocation || v.location;
    v.email = b.vendorEmail || v.email;
    v.notes = b.vendorNotes || v.notes;
    if (!v.categories.includes(b.category)) v.categories.push(b.category);
    if (!v.eventIds.includes(b.eventId)) v.eventIds.push(b.eventId);
    v.agreed += b.agreedAmount;
    v.lastUsed = b.createdAt > v.lastUsed ? b.createdAt : v.lastUsed;
    byKey.set(key, v);
  }
  return [...byKey.values()].sort((a, b) => b.eventIds.length - a.eventIds.length || a.name.localeCompare(b.name));
}

/** Super admin: every vendor any client has entered, to build a directory and recommend vendors. */
export default function AdminVendors({ events }: { events: EventDoc[] }) {
  const { t } = useTranslation();
  const { rows: items } = useCollection('budgetItems', null);
  const rows = useMemo(() => vendorDirectory(items), [items]);
  const cat = (c: string) => t(`budget.categories.${c}`, { defaultValue: c });
  const eventName = (id: string) => events.find((e) => e.id === id)?.name ?? id;
  const exportCsv = () => downloadText('vendors.csv', toCsv(rows.map((v) => ({
    [t('vendor.name')]: v.name, [t('vendor.categories')]: v.categories.map(cat).join(', '), [t('vendor.contact')]: v.contact ?? '',
    [t('vendor.phone')]: v.phone ? formatPhone(v.phone) : '', WhatsApp: v.phone ? (v.whatsapp ? 'Yes' : 'No') : '', [t('vendor.location')]: v.location ?? '',
    [t('vendor.email')]: v.email ?? '', [t('vendor.events')]: v.eventIds.map(eventName).join('; '), [t('vendor.totalAgreed')]: v.agreed, [t('vendor.notes')]: v.notes ?? '',
  }))));
  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1, mb: 1.5 }}>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 720 }}>{t('vendor.adminIntro')}</Typography>
        <Button variant="outlined" onClick={exportCsv} disabled={!rows.length}>{t('vendor.export')}</Button>
      </Stack>
      <DataTable
        rows={rows}
        columns={[
          { key: 'n', label: t('vendor.name'), render: (v) => v.name || '—', text: (v) => `${v.name} ${v.notes ?? ''}` },
          { key: 'c', label: t('vendor.categories'), render: (v) => v.categories.map(cat).join(', '), text: (v) => v.categories.map(cat).join(' ') },
          { key: 'l', label: t('vendor.location'), render: (v) => v.location ?? '', text: (v) => v.location ?? '' },
          { key: 'p', label: t('vendor.contactCol'), render: (v) => [v.contact, v.phone && formatPhone(v.phone)].filter(Boolean).join(' · '), text: (v) => `${v.contact ?? ''} ${v.phone ?? ''} ${v.phone ? formatPhone(v.phone) : ''} ${v.email ?? ''}` },
          { key: 'r', label: t('contactActions.column'), noSort: true, render: (v) => (v.phone ? <ContactActions phone={v.phone} name={v.contact || v.name} whatsapp={v.whatsapp} /> : '') },
          { key: 'e', label: t('vendor.events'), align: 'right', render: (v) => v.eventIds.length, sort: (v) => v.eventIds.length, text: (v) => v.eventIds.map(eventName).join(' ') },
          { key: 'a', label: t('vendor.totalAgreed'), align: 'right', render: (v) => money(v.agreed), sort: (v) => v.agreed },
          { key: 'u', label: t('vendor.lastUsed'), render: (v) => date(v.lastUsed), sort: (v) => v.lastUsed },
        ]}
      />
    </Box>
  );
}
