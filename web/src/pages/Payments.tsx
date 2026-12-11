import { useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
  ToggleButton, ToggleButtonGroup, Table, TableBody, TableCell, TableHead, TableRow, Box,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, StatusChip, date, money } from '../components/ui';
import { parseMoneySms, splitMessages, type ParsedPayment } from '../domain/sms';
import { matchPayment, isDuplicateReference, type MatchResult } from '../domain/match';
import { formatPhone } from '../domain/phone';
import type { ContactDoc, PaymentDoc, PaymentMethod } from '../domain/types';

const METHODS: PaymentMethod[] = ['mpesa', 'mixx', 'airtel', 'halopesa', 'bank', 'cash', 'other'];
const reasonKey = (r: string) => `payments.reasons.${r.replace(/ /g, '_')}`;

import { useUpgrade } from '../components/Upgrade';
import { usePlan } from '../site/pricing';

export default function Payments() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event, payments, contacts, pledges, contactById } = useEventData();
  const { limits } = usePlan(event);
  const up = useUpgrade(event);
  const [view, setView] = useState<'all' | 'review'>('all');
  const [manual, setManual] = useState<{ contact: ContactDoc | null; amount: string; method: PaymentMethod; reference: string } | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [assign, setAssign] = useState<PaymentDoc | null>(null);

  const toReview = payments.filter((p) => p.status !== 'matched');
  const rows = useMemo(
    () => (view === 'review' ? toReview : payments).slice().sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    [payments, toReview, view],
  );

  const pledgeOf = (contactId: string) => pledges.find((p) => p.contactId === contactId)?.id;

  async function saveManual() {
    if (!manual?.contact || !Number(manual.amount)) return;
    await store.create('payments', {
      eventId, contactId: manual.contact.id, pledgeId: pledgeOf(manual.contact.id), amount: Number(manual.amount), method: manual.method,
      reference: manual.reference || undefined, receivedAt: new Date().toISOString(), status: 'matched',
      source: manual.method === 'cash' ? 'cash' : 'manual', recordedBy: user!.uid,
    });
    await audit(eventId, user!.uid, 'record_payment', `${manual.contact.name}: ${manual.amount}`);
    setManual(null);
  }

  return (
    <>
      <PageHeader
        title={t('nav.payments')}
        subtitle={t('payments.subtitle')}
        actions={<>
          <Button variant="outlined" onClick={() => (limits.smsMatching ? setPasteOpen(true) : up.upgrade('smsMatching'))}>{t('payments.pasteSms')}</Button>
          <Button variant="contained" onClick={() => setManual({ contact: null, amount: '', method: 'cash', reference: '' })}>{t('payments.record')}</Button>
        </>}
      />
      {up.dialog}
      <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)} sx={{ mb: 2 }}>
        <ToggleButton value="all">{t('payments.allCount', { count: payments.length })}</ToggleButton>
        <ToggleButton value="review">{t('payments.reviewCount', { count: toReview.length })}</ToggleButton>
      </ToggleButtonGroup>
      <DataTable
        rows={rows}
        onRowClick={(p) => p.status !== 'matched' && setAssign(p)}
        empty={view === 'review' ? t('payments.nothingToReview') : t('payments.empty')}
        columns={[
          { key: 'date', label: t('common.date'), render: (p) => date(p.receivedAt) },
          { key: 'who', label: t('payments.matchedTo'), render: (p) => (p.contactId ? contactById.get(p.contactId)?.name : '—'), text: (p) => (p.contactId ? contactById.get(p.contactId)?.name ?? '' : '') },
          { key: 'payer', label: t('payments.sender'), render: (p) => [p.payerName, p.payerPhone && formatPhone(p.payerPhone)].filter(Boolean).join(' · ') || '—', text: (p) => `${p.payerName ?? ''} ${p.payerPhone ?? ''}` },
          { key: 'amount', label: t('common.amount'), align: 'right', render: (p) => money(p.amount) },
          { key: 'method', label: t('payments.via'), render: (p) => t(`payments.methods.${p.method}`, { defaultValue: p.method }) },
          { key: 'ref', label: t('more.reference'), render: (p) => p.reference ?? '', text: (p) => p.reference ?? '' },
          { key: 'st', label: t('common.status'), render: (p) => <StatusChip status={p.status} label={t(`status.${p.status}`)} /> },
        ]}
      />

      {/* Manual / cash */}
      <Dialog open={!!manual} onClose={() => setManual(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('payments.recordTitle')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Autocomplete options={contacts} getOptionLabel={(c) => `${c.name} · ${formatPhone(c.phone)}`} value={manual?.contact ?? null}
              onChange={(_, v) => setManual(manual && { ...manual, contact: v })} renderInput={(p) => <TextField {...p} label={t('payments.whoPaid')} />} />
            <TextField label={t('more.amountTzs')} type="number" value={manual?.amount ?? ''} onChange={(e) => setManual(manual && { ...manual, amount: e.target.value })} />
            <TextField select label={t('payments.paidVia')} value={manual?.method ?? 'cash'} onChange={(e) => setManual(manual && { ...manual, method: e.target.value as PaymentMethod })}>
              {METHODS.map((v) => <MenuItem key={v} value={v}>{t(`payments.methods.${v}`)}</MenuItem>)}
            </TextField>
            {manual?.method !== 'cash' && <TextField label={t('payments.txRef')} value={manual?.reference ?? ''} onChange={(e) => setManual(manual && { ...manual, reference: e.target.value })}
              error={isDuplicateReference(manual?.reference, payments)} helperText={isDuplicateReference(manual?.reference, payments) ? t('payments.dupRef') : ' '} />}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setManual(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={saveManual} disabled={!manual?.contact || !Number(manual?.amount) || isDuplicateReference(manual?.reference, payments)}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      <PasteSmsDialog open={pasteOpen} onClose={() => setPasteOpen(false)} />
      <AssignDialog payment={assign} onClose={() => setAssign(null)} />
    </>
  );
}

function PasteSmsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, payments, contacts, pledges, contactById } = useEventData();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<{ p: ParsedPayment; m: MatchResult; dup: boolean }[] | null>(null);
  const [done, setDone] = useState('');

  function read() {
    const msgs = splitMessages(text);
    const list = (msgs.length ? msgs : [text])
      .map((s) => parseMoneySms(s))
      .filter((p): p is ParsedPayment => !!p)
      .map((p) => ({ p, m: matchPayment(p, contacts, pledges, payments), dup: isDuplicateReference(p.reference, payments) }));
    setParsed(list);
  }

  async function commit() {
    const fresh = parsed!.filter((x) => !x.dup);
    await store.createMany('payments', fresh.map(({ p, m }) => ({
      eventId, amount: p.amount, method: p.method, reference: p.reference, payerName: p.payerName, payerPhone: p.payerPhone,
      receivedAt: p.receivedAt ?? new Date().toISOString(), status: m.status, contactId: m.contactId, pledgeId: m.pledgeId,
      source: 'pasted_sms' as const, rawText: p.raw, recordedBy: user!.uid,
    })));
    await audit(eventId, user!.uid, 'paste_sms', `${fresh.length} payments`);
    setDone(t('payments.paste.added', { count: fresh.length, review: fresh.filter((x) => x.m.status !== 'matched').length }));
    setParsed(null); setText('');
  }

  const close = () => { setParsed(null); setText(''); setDone(''); onClose(); };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="md">
      <DialogTitle>{t('payments.paste.title')}</DialogTitle>
      <DialogContent>
        {done && <Alert severity="success" sx={{ mb: 2 }}>{done}</Alert>}
        {!parsed ? (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t('payments.paste.help')}</Typography>
            <TextField multiline minRows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="QK12ABCDEF Confirmed. You have received Tsh50,000.00 from JOHN MUSHI 0754123456 on 3/12/26 at 2:15 PM…" />
          </>
        ) : (
          <Box sx={{ overflow: 'auto' }}>
            {!parsed.length && <Alert severity="warning">{t('payments.paste.none')}</Alert>}
            <Table size="small">
              <TableHead><TableRow><TableCell>{t('payments.sender')}</TableCell><TableCell align="right">{t('common.amount')}</TableCell><TableCell>{t('more.reference')}</TableCell><TableCell>{t('payments.paste.match')}</TableCell></TableRow></TableHead>
              <TableBody>
                {parsed.map(({ p, m, dup }, i) => (
                  <TableRow key={i} sx={{ opacity: dup ? 0.5 : 1 }}>
                    <TableCell>{[p.payerName, p.payerPhone && formatPhone(p.payerPhone)].filter(Boolean).join(' · ') || '—'}</TableCell>
                    <TableCell align="right">{money(p.amount)}</TableCell>
                    <TableCell>{p.reference ?? '—'}</TableCell>
                    <TableCell>{dup ? t('payments.paste.skipped') : m.contactId ? t(m.status === 'matched' ? 'payments.paste.matchedBy' : 'payments.paste.check', { name: contactById.get(m.contactId)?.name, reason: t(reasonKey(m.reason), { defaultValue: m.reason }) }) : t('payments.paste.noMatch')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{t('common.close')}</Button>
        {!parsed ? <Button variant="contained" onClick={read} disabled={!text.trim()}>{t('payments.paste.read')}</Button>
          : <Button variant="contained" onClick={commit} disabled={!parsed.some((x) => !x.dup)}>{t('payments.paste.add', { count: parsed.filter((x) => !x.dup).length })}</Button>}
      </DialogActions>
    </Dialog>
  );
}

function AssignDialog({ payment, onClose }: { payment: PaymentDoc | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, contacts, pledges, contactById } = useEventData();
  const [contact, setContact] = useState<ContactDoc | null>(null);
  const current = contact ?? (payment?.contactId ? contactById.get(payment.contactId) ?? null : null);
  return (
    <Dialog open={!!payment} onClose={() => { setContact(null); onClose(); }} fullWidth maxWidth="xs">
      <DialogTitle>{t('payments.assign.title')}</DialogTitle>
      <DialogContent>
        {payment && (
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Typography variant="body2">{t('payments.assign.from', { amount: money(payment.amount), name: payment.payerName || t('payments.assign.unknown') })} {payment.payerPhone && `(${formatPhone(payment.payerPhone)})`}</Typography>
            {payment.rawText && <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{payment.rawText}</Typography>}
            <Autocomplete options={contacts} getOptionLabel={(c) => `${c.name} · ${formatPhone(c.phone)}`} value={current} onChange={(_, v) => setContact(v)} renderInput={(p) => <TextField {...p} label={t('more.contact')} />} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button color="error" sx={{ mr: 'auto' }} onClick={async () => { await store.remove('payments', payment!.id); await audit(eventId, user!.uid, 'delete_payment', payment!.id); onClose(); }}>{t('common.delete')}</Button>
        <Button onClick={() => { setContact(null); onClose(); }}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={!current} onClick={async () => {
          await store.update('payments', payment!.id, { contactId: current!.id, pledgeId: pledges.find((p) => p.contactId === current!.id)?.id, status: 'matched' });
          await audit(eventId, user!.uid, 'confirm_payment', `${current!.name}: ${payment!.amount}`);
          setContact(null); onClose();
        }}>{t('payments.assign.confirm')}</Button>
      </DialogActions>
    </Dialog>
  );
}
