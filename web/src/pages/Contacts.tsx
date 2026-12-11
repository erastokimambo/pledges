import { useMemo, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, TextField, Menu } from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { newId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, money } from '../components/ui';
import { ImportDialog } from '../components/ImportDialog';
import { LimitAlert, useUpgrade } from '../components/Upgrade';
import { planLimitError, roomLeft, type Gate } from '../domain/plans';
import { usePlan } from '../site/pricing';
import { CONTACT_FIELDS, downloadText, toCsv } from '../domain/csv';
import { CONTACT_GROUPS, type ContactDoc, type ContactGroup } from '../domain/types';
import { formatPhone, normalizePhone } from '../domain/phone';

// Contact Picker API (Android Chrome). Not in the TS DOM types yet.
type PickerContact = { name?: string[]; tel?: string[] };
const picker = (navigator as unknown as { contacts?: { select: (p: string[], o: { multiple: boolean }) => Promise<PickerContact[]> } }).contacts;

function toGroup(v: unknown): ContactGroup {
  const s = String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const hit = CONTACT_GROUPS.find((g) => g.replace('_', '') === s || s.startsWith(g.slice(0, 4)));
  return hit ?? (/wakwe|inlaw/.test(s) ? 'in_laws' : /famil/.test(s) ? 'family' : /rafiki/.test(s) ? 'friends' : 'other');
}

export default function Contacts() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, contacts, pledges } = useEventData();
  const { limits } = usePlan(event);
  const up = useUpgrade(event);
  const [limitHit, setLimitHit] = useState<Gate | null>(null);
  const room = roomLeft(limits.contributors, contacts.length);
  /** True when n more contributors fit in the plan; otherwise shows the upgrade prompt. */
  const fits = (n: number) => {
    if (n <= room) return true;
    setLimitHit('contributors');
    return false;
  };
  /** Runs a write, turning a plan refusal from the database into the upgrade prompt. */
  const guarded = async (fn: () => Promise<unknown>) => {
    try { await fn(); return true; } catch (e) {
      const g = planLimitError(e);
      if (!g) throw e;
      setLimitHit(g);
      return false;
    }
  };
  const [importOpen, setImportOpen] = useState(false);
  const [edit, setEdit] = useState<Partial<ContactDoc> | null>(null);
  const [lastBatch, setLastBatch] = useState<string | null>(null);
  const [exportEl, setExportEl] = useState<HTMLElement | null>(null);
  const [msg, setMsg] = useState('');
  const pledgeTotal = useMemo(() => {
    const m = new Map<string, number>();
    pledges.forEach((p) => m.set(p.contactId, (m.get(p.contactId) ?? 0) + p.amount));
    return m;
  }, [pledges]);
  const phones = useMemo(() => new Set(contacts.map((c) => c.phone)), [contacts]);

  async function save() {
    const phone = normalizePhone(edit?.phone);
    if (!edit?.name || !phone) return;
    if (edit.id) await store.update('contacts', edit.id, { name: edit.name, phone, group: edit.group ?? 'other' });
    else {
      if (phones.has(phone)) { setMsg(t('contacts.exists')); return; }
      if (!fits(1)) { setEdit(null); return; }
      if (!await guarded(() => store.create('contacts', { eventId, name: edit.name!, phone, group: edit.group ?? 'other' }))) { setEdit(null); return; }
    }
    setEdit(null);
  }

  async function fromPhone() {
    if (!picker) { setMsg(t('contacts.pickerUnsupported')); return; }
    const picked = await picker.select(['name', 'tel'], { multiple: true });
    const batch = newId();
    const docs = picked
      .map((p) => ({ name: p.name?.[0] ?? '', phone: normalizePhone(p.tel?.[0]) }))
      .filter((p): p is { name: string; phone: string } => !!p.name && !!p.phone && !phones.has(p.phone))
      .map((p) => ({ eventId, name: p.name, phone: p.phone, group: 'other' as ContactGroup, importBatchId: batch }));
    if (!fits(docs.length)) return;
    if (!await guarded(() => store.createMany('contacts', docs))) return;
    setLastBatch(batch);
    setMsg(t('contacts.addedFromPhone', { count: docs.length }));
  }

  async function undoImport() {
    if (!lastBatch) return;
    await store.removeWhere('pledges', eventId, 'importBatchId', lastBatch);
    const n = await store.removeWhere('contacts', eventId, 'importBatchId', lastBatch);
    await audit(eventId, user!.uid, 'undo_import', `${n} contacts`);
    setLastBatch(null);
    setMsg(t('contacts.undone', { count: n }));
  }

  function exportAs(kind: 'csv' | 'vcf') {
    setExportEl(null);
    if (kind === 'csv')
      downloadText('contacts.csv', toCsv(contacts.map((c) => ({ [t('common.name')]: c.name, [t('common.phone')]: formatPhone(c.phone), [t('more.group')]: t(`groups.${c.group}`), [t('totals.pledged')]: pledgeTotal.get(c.id) ?? 0 }))));
    else
      downloadText('contacts.vcf', contacts.map((c) => `BEGIN:VCARD\nVERSION:3.0\nFN:${c.name}\nTEL;TYPE=CELL:${c.phone}\nEND:VCARD`).join('\n'), 'text/vcard');
  }

  return (
    <>
      <PageHeader
        title={t('nav.contacts')}
        subtitle={t('contacts.people', { count: contacts.length })}
        actions={<>
          <Button variant="outlined" onClick={fromPhone}>{t('contacts.fromPhone')}</Button>
          <Button variant="outlined" onClick={() => setImportOpen(true)}>{t('common.import')}</Button>
          <Button variant="outlined" onClick={(e) => (limits.export ? setExportEl(e.currentTarget) : up.upgrade('export'))}>{t('common.export')}</Button>
          <Button variant="contained" onClick={() => fits(1) && setEdit({ group: 'family' })}>{t('common.add')}</Button>
        </>}
      />
      <Menu anchorEl={exportEl} open={!!exportEl} onClose={() => setExportEl(null)}>
        <MenuItem onClick={() => exportAs('csv')}>Excel / CSV</MenuItem>
        <MenuItem onClick={() => exportAs('vcf')}>vCard (.vcf)</MenuItem>
      </Menu>
      <LimitAlert gate={limitHit} onClose={() => setLimitHit(null)} onUpgrade={() => { up.upgrade(limitHit!, Math.max(1, contacts.length + 1 - (limits.contributors ?? 0)), contacts.length); setLimitHit(null); }} />
      {limits.contributors != null && room <= Math.ceil(limits.contributors * 0.1) && !limitHit && (
        <Alert severity={room ? 'info' : 'warning'} sx={{ mb: 2 }} action={<Button size="small" color="inherit" onClick={() => up.upgrade('contributors', 1, contacts.length)}>{t('contacts.upgrade')}</Button>}>
          {room ? t('contacts.roomLeft', { count: room }) : t('contacts.atLimit')}
        </Alert>
      )}
      {up.dialog}
      {msg && <Alert severity="info" onClose={() => setMsg('')} sx={{ mb: 2 }} action={lastBatch ? <Button size="small" onClick={undoImport}>{t('contacts.undoImport')}</Button> : undefined}>{msg}</Alert>}
      <DataTable
        rows={contacts}
        onRowClick={(c) => setEdit(c)}
        empty={t('contacts.empty')}
        columns={[
          { key: 'name', label: t('common.name'), render: (c) => c.name, text: (c) => c.name },
          { key: 'phone', label: t('common.phone'), render: (c) => formatPhone(c.phone), text: (c) => c.phone + ' ' + formatPhone(c.phone) },
          { key: 'group', label: t('more.group'), render: (c) => t(`groups.${c.group}`), text: (c) => t(`groups.${c.group}`) },
          { key: 'pledged', label: t('totals.pledged'), align: 'right', render: (c) => (pledgeTotal.get(c.id) ? money(pledgeTotal.get(c.id)!) : '—') },
          {
            key: 'x', label: '', width: 48, render: (c) => (
              <IconButton size="small" aria-label={t('common.delete')} onClick={async (e) => { e.stopPropagation(); if (confirm(t('contacts.confirmRemove', { name: c.name }))) { await store.remove('contacts', c.id); await audit(eventId, user!.uid, 'delete_contact', c.name); } }}>
                <DeleteOutline fontSize="small" />
              </IconButton>
            ),
          },
        ]}
      />

      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>{edit?.id ? t('contacts.edit') : t('contacts.add')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label={t('common.name')} value={edit?.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
            <TextField label={t('common.phone')} value={edit?.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} placeholder="0714 876 756"
              error={!!edit?.phone && !normalizePhone(edit.phone)} helperText={edit?.phone && !normalizePhone(edit.phone) ? t('contacts.phoneInvalid') : ' '} />
            <TextField select label={t('more.group')} value={edit?.group ?? 'other'} onChange={(e) => setEdit({ ...edit, group: e.target.value as ContactGroup })}>
              {CONTACT_GROUPS.map((g) => <MenuItem key={g} value={g}>{t(`groups.${g}`)}</MenuItem>)}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={save} disabled={!edit?.name || !normalizePhone(edit?.phone)}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t('contacts.importTitle')}
        fields={CONTACT_FIELDS}
        templateName="contacts-template.csv"
        existingPhones={phones}
        onCommit={async (rows) => {
          if (!fits(rows.length)) throw new Error(t('contacts.noRoom', { room, rows: rows.length }));
          const batch = newId();
          const today = new Date().toISOString().slice(0, 10);
          const contactDocs = rows.map((r) => ({
            id: newId(), eventId, name: String(r.values.name), phone: String(r.values.phone), group: toGroup(r.values.group), importBatchId: batch,
          }));
          if (!await guarded(() => store.createMany('contacts', contactDocs))) throw new Error(t('contacts.limitHit'));
          const pledgeDocs = rows
            .map((r, i) => ({ r, c: contactDocs[i] }))
            .filter(({ r }) => Number(r.values.amount) > 0)
            .map(({ r, c }) => ({ eventId, contactId: c.id, amount: Number(r.values.amount), pledgedOn: today, importBatchId: batch }));
          if (pledgeDocs.length) await store.createMany('pledges', pledgeDocs);
          await audit(eventId, user!.uid, 'import_contacts', `${contactDocs.length} contacts, ${pledgeDocs.length} pledges`);
          setLastBatch(batch);
          setMsg(t('contacts.imported', { contacts: contactDocs.length, pledges: pledgeDocs.length }));
          return contactDocs.length;
        }}
      />
    </>
  );
}
