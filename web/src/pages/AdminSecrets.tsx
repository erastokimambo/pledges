import { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, IconButton, Link, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Tooltip, Typography,
} from '@mui/material';
import Add from '@mui/icons-material/Add';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import { useTranslation } from 'react-i18next';
import { adminApi } from '../data/adminApi';
import { date } from '../components/ui';
import { FormDialog, useDirty } from '../components/actions';
import { OtpInput } from '../components/OtpInput';
import { PhoneField } from '../components/fields';
import { useFeedback } from '../components/feedback';
import { normalizePhone } from '../domain/phone';
import {
  cleanSecretName, gatewayOf, missingRequired, PROVIDER_SPECS, SMS_PROVIDERS, specFor, SECRET_NAME, secretRows, type ProviderSpec, type SavedSecrets, type SecretRow,
} from './secretSpecs';

// Integration keys, laid out like GitHub's repository secrets:
// one list per provider, "+ New secret" (name + value), Update and Remove per row.
// A value is never shown again after saving: only ••••last4 and when it was saved.
// Every change and every test needs a fresh 6-digit authenticator code; the server checks it.

const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

type All = Record<string, SavedSecrets>;
type Open =
  | { kind: 'new' } | { kind: 'update'; row: SecretRow } | { kind: 'remove'; row: SecretRow } | { kind: 'test' } | null;

/** Loads the saved secrets and shows one card per provider (all providers unless `providers` is given). */
export default function AdminSecrets({ live, providers }: { live: boolean; providers?: string[] }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [all, setAll] = useState<All>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!live) return;
    adminApi<All>('/admin/integrations?detail=1')
      .then((r) => { setAll(r); setLoaded(true); })
      .catch((e) => fb.toast({ kind: 'error', text: t('admin.secrets.loadFailed', { error: (e as Error).message }) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const specs = PROVIDER_SPECS.filter((p) => !providers || providers.includes(p.id));
  const smsShown = specs.filter((p) => SMS_PROVIDERS.includes(p.id));
  return (
    <Stack spacing={3}>
      {!live && <Alert severity="info" variant="outlined">{t('admin.notLive')}</Alert>}
      {live && smsShown.length > 0 && <SmsGatewayPicker all={all} />}
      {specs.map((spec) => (
        <ProviderSecrets key={spec.id} spec={spec} saved={all[spec.id] ?? {}} live={live} loaded={loaded}
          onChange={(s) => setAll((a) => ({ ...a, [spec.id]: s }))} />
      ))}
    </Stack>
  );
}

export function ProviderSecrets({ spec, saved, live, loaded, onChange }: {
  spec: ProviderSpec; saved: SavedSecrets; live: boolean; loaded: boolean; onChange(s: SavedSecrets): void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Open>(null);
  const rows = secretRows(spec, saved);
  const missing = missingRequired(spec, saved);
  const label = (r: SecretRow) => (r.known ? t(`admin.fields.${r.key}`) : r.key);
  const headId = `secrets-${spec.id}`;

  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden' }} component="section" aria-labelledby={headId}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap', px: 2.5, py: 2 }}>
        <Box sx={{ mr: 'auto', minWidth: 0 }}>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography id={headId} variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>{t(`admin.providers.${spec.id}`)}</Typography>
            {loaded && (missing.length
              ? <Chip size="small" color={Object.keys(saved).length ? 'warning' : 'default'} variant="outlined"
                  label={Object.keys(saved).length ? t('admin.secrets.missing', { n: missing.length }) : t('admin.notSet')} />
              : <Chip size="small" color="success" variant="outlined" label={t('admin.connected')} />)}
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {t('admin.secrets.intro')}
            {spec.docs && <> <Link href={spec.docs} target="_blank" rel="noreferrer">{t('admin.secrets.where')}</Link></>}
          </Typography>
        </Box>
        {spec.canTest && (
          <Tooltip title={missing.length ? t('admin.secrets.testNeeds') : ''}>
            <span><Button variant="outlined" disabled={!live || missing.length > 0} onClick={() => setOpen({ kind: 'test' })}>{t('admin.sendTest')}</Button></span>
          </Tooltip>
        )}
        <Button variant="contained" startIcon={<Add />} disabled={!live} onClick={() => setOpen({ kind: 'new' })}>{t('admin.secrets.new')}</Button>
      </Stack>

      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={{ '& td, & th': { py: 1 } }}>
          <TableHead>
            <TableRow>
              <TableCell>{t('admin.secrets.name')}</TableCell>
              <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>{t('admin.secrets.value')}</TableCell>
              <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>{t('admin.secrets.updated')}</TableCell>
              <TableCell align="right"><Box component="span" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{t('admin.secrets.actions')}</Box></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key} hover>
                <TableCell sx={{ whiteSpace: 'normal', maxWidth: 'none' }}>
                  <Stack direction="row" sx={{ alignItems: 'flex-start', gap: 1 }}>
                    <LockOutlined fontSize="small" sx={{ color: 'text.secondary', mt: 0.25 }} aria-hidden />
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>{label(r)}</Typography>
                        {r.known && (
                          <Chip size="small" variant="outlined" color={r.required && !r.saved ? 'warning' : 'default'}
                            label={r.required ? t('admin.secrets.required') : t('admin.secrets.optional')} sx={{ height: 22 }} />
                        )}
                      </Stack>
                      {r.known && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontFamily: MONO }}>{r.key}</Typography>}
                      {/* Phones: the value and date sit under the name instead of in their own columns. */}
                      <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'block', sm: 'none' }, fontFamily: MONO }}>
                        {r.saved ? `${r.saved.mask}${r.saved.updatedAt ? ` · ${date(r.saved.updatedAt)}` : ''}` : t('admin.notSet')}
                      </Typography>
                      {r.help && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25, overflowWrap: 'anywhere' }}>{t(`admin.fields.${r.help}`)}</Typography>}
                    </Box>
                  </Stack>
                </TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, fontFamily: MONO, whiteSpace: 'nowrap' }}>
                  {r.saved ? r.saved.mask : <Typography variant="body2" color="text.secondary" component="span">{t('admin.notSet')}</Typography>}
                </TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, whiteSpace: 'nowrap', color: 'text.secondary' }}>
                  {r.saved?.updatedAt ? date(r.saved.updatedAt) : '—'}
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: { sm: 'nowrap' }, width: { xs: 56, sm: 'auto' }, px: { xs: 0.5, sm: 2 } }}>
                  {r.saved ? (
                    <>
                      <Tooltip title={t('admin.secrets.update')}>
                        <span><IconButton aria-label={`${t('admin.secrets.update')} ${label(r)}`} disabled={!live} onClick={() => setOpen({ kind: 'update', row: r })} sx={{ width: 44, height: 44 }}><EditOutlined fontSize="small" /></IconButton></span>
                      </Tooltip>
                      <Tooltip title={t('admin.secrets.remove')}>
                        <span><IconButton aria-label={`${t('admin.secrets.remove')} ${label(r)}`} disabled={!live} onClick={() => setOpen({ kind: 'remove', row: r })} sx={{ width: 44, height: 44 }}><DeleteOutline fontSize="small" /></IconButton></span>
                      </Tooltip>
                    </>
                  ) : (
                    <Button size="small" disabled={!live} onClick={() => setOpen({ kind: 'update', row: r })} sx={{ minHeight: 44 }}>{t('admin.secrets.set')}</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>

      <SecretDialog spec={spec} saved={saved} open={open} onClose={() => setOpen(null)} onChange={onChange} />
    </Paper>
  );
}

function SecretDialog({ spec, saved, open, onClose, onChange }: {
  spec: ProviderSpec; saved: SavedSecrets; open: Open; onClose(): void; onChange(s: SavedSecrets): void;
}) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<{ name?: string; value?: string; code?: string; phone?: string }>({});
  const isOpen = !!open;
  const codeRef = useRef<HTMLDivElement>(null);
  const dirty = useDirty({ name, value, phone }, isOpen);

  // Fresh boxes every time the dialog opens (the code is never kept: each change needs a new one).
  const [openedFor, setOpenedFor] = useState<Open>(null);
  if (open !== openedFor) {
    setOpenedFor(open);
    setName(open?.kind === 'update' || open?.kind === 'remove' ? open.row.key : '');
    setValue(''); setCode(''); setErr({});
  }

  const unsetKnown = spec.secrets.filter((s) => !saved[s.key]).map((s) => s.key);
  const row = open && (open.kind === 'update' || open.kind === 'remove') ? open.row : undefined;
  const labelOf = (k: string) => (spec.secrets.some((s) => s.key === k) ? `${t(`admin.fields.${k}`)} (${k})` : k);
  const plain = row?.plain ?? spec.secrets.find((s) => s.key === name)?.plain ?? false;
  const codeBad = (m: string) => /authenticator|2FA/i.test(m);

  async function run(call: () => Promise<SavedSecrets | void>, done: string) {
    const e: typeof err = {};
    if (open?.kind === 'new' && !SECRET_NAME.test(name)) e.name = t('admin.secrets.nameRule');
    if (open?.kind === 'new' && saved[name]) e.name = t('admin.secrets.nameTaken');
    if ((open?.kind === 'new' || open?.kind === 'update') && !value.trim()) e.value = t('admin.secrets.valueNeeded');
    if (open?.kind === 'test' && !phone) e.phone = t('admin.secrets.phoneNeeded');
    if (code.length !== 6) e.code = t('admin.secrets.codeNeeded');
    setErr(e);
    if (Object.keys(e).length) return;
    try {
      const out = await call();
      if (out) onChange(out);
      fb.toast({ kind: 'success', text: done });
      onClose();
    } catch (x) {
      const m = (x as Error).message;
      if (codeBad(m)) { setCode(''); setErr({ code: m }); } else setErr({ [open?.kind === 'new' ? 'name' : 'value']: m });
    }
  }

  const codeBox = (
    <Box ref={codeRef} sx={{ mt: 3, pt: 2, borderTop: 1, borderColor: 'divider' }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.secrets.codeTitle')}</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{t('admin.secrets.codeHint')}</Typography>
      <OtpInput label={t('admin.otp')} value={code} onChange={(v) => { setCode(v); setErr((x) => ({ ...x, code: undefined })); }} error={!!err.code}
        onComplete={() => {
          // Sends as soon as the 6th digit is in, through the dialog's own Save button (busy state, no double post).
          setTimeout(() => (codeRef.current?.closest('form')?.querySelector('[data-save]') as HTMLButtonElement | null)?.click(), 0);
        }} />
      <Typography variant="caption" color={err.code ? 'error' : 'text.secondary'} sx={{ display: 'block', mt: 0.5 }}>{err.code ?? ''}</Typography>
    </Box>
  );

  if (open?.kind === 'remove' && row) {
    return (
      <FormDialog open title={t('admin.secrets.removeTitle', { name: labelOf(row.key) })} dirty={false} onClose={onClose}
        saveLabel={t('admin.secrets.remove')}
        onSave={() => run(() => adminApi<SavedSecrets>(`/admin/integrations/${spec.id}/${encodeURIComponent(row.key)}`, { method: 'DELETE' }, code), t('admin.secrets.removed', { name: row.key }))}>
        <Typography variant="body2">{row.required ? t('admin.secrets.removeRequired') : t('admin.secrets.removeBody')}</Typography>
        {codeBox}
      </FormDialog>
    );
  }

  if (open?.kind === 'test') {
    return (
      <FormDialog open title={`${t('admin.sendTest')}: ${t(`admin.providers.${spec.id}`)}`} dirty={dirty} onClose={onClose} saveLabel={t('admin.sendTest')}
        onSave={() => run(async () => {
          await adminApi(`/admin/integrations/${spec.id}/test`, { method: 'POST', body: JSON.stringify({ phone: normalizePhone(phone) ?? phone }) }, code);
        }, t('admin.testSent', { phone }))}>
        <PhoneField label={t('admin.testPhone')} value={phone} onChange={setPhone} error={!!err.phone} helperText={err.phone ?? t('admin.testPhoneHelp')} fullWidth sx={{ mt: 1 }} />
        {codeBox}
      </FormDialog>
    );
  }

  const isNew = open?.kind === 'new';
  return (
    <FormDialog open={isOpen && (open?.kind === 'new' || open?.kind === 'update')} maxWidth="sm" dirty={dirty} onClose={onClose}
      title={isNew ? t('admin.secrets.newTitle', { provider: t(`admin.providers.${spec.id}`) }) : t('admin.secrets.updateTitle', { name: row ? labelOf(row.key) : '' })}
      saveLabel={isNew ? t('admin.secrets.add') : t('admin.secrets.updateSave')}
      onSave={() => run(() => adminApi<SavedSecrets>(`/admin/integrations/${spec.id}?detail=1`, { method: 'PUT', body: JSON.stringify({ [name]: value }) }, code), t('admin.secrets.savedOne', { name }))}>
      <Stack spacing={2} sx={{ mt: 1 }}>
        {isNew ? (
          <TextField label={t('admin.secrets.name')} value={name} required autoFocus fullWidth autoComplete="off"
            onChange={(e) => { setName(cleanSecretName(e.target.value)); setErr((x) => ({ ...x, name: undefined })); }}
            error={!!err.name} helperText={err.name ?? t('admin.secrets.nameHelp')}
            slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: MONO } } }} />
        ) : (
          <TextField label={t('admin.secrets.name')} value={name} fullWidth disabled
            slotProps={{ htmlInput: { style: { fontFamily: MONO } } }} />
        )}
        {isNew && unsetKnown.length > 0 && (
          <TextField select size="small" label={t('admin.secrets.pickKnown')} value="" onChange={(e) => setName(e.target.value)}>
            {unsetKnown.map((k) => (
              <MenuItem key={k} value={k}>
                {labelOf(k)} · {spec.secrets.find((s) => s.key === k)?.required ? t('admin.secrets.required') : t('admin.secrets.optional')}
              </MenuItem>
            ))}
          </TextField>
        )}
        <TextField label={t('admin.secrets.value')} value={value} required fullWidth autoComplete="off" multiline={!plain} minRows={plain ? undefined : 3}
          onChange={(e) => { setValue(e.target.value); setErr((x) => ({ ...x, value: undefined })); }}
          error={!!err.value} helperText={err.value ?? (row?.saved ? t('admin.secrets.replaceHelp', { mask: row.saved.mask }) : t('admin.secrets.valueHelp'))}
          slotProps={{ htmlInput: { spellCheck: false, 'data-1p-ignore': true, style: { fontFamily: MONO } } }} />
      </Stack>
      {codeBox}
    </FormDialog>
  );
}

/** Which SMS gateway sends every text. Switching asks for a fresh authenticator code (sent at the 6th digit). */
function SmsGatewayPicker({ all }: { all: All }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [gateway, setGateway] = useState<'beem' | 'nextsms' | null>(null);
  const [want, setWant] = useState<'beem' | 'nextsms' | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | undefined>();
  const codeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    adminApi<{ gateway: 'beem' | 'nextsms' }>('/admin/sms-gateway').then((r) => setGateway(r.gateway)).catch(() => setGateway('beem'));
  }, []);

  const name = (g: string) => t(`admin.gateway.${g}`);
  async function save() {
    if (!want) return;
    if (code.length !== 6) { setErr(t('admin.secrets.codeNeeded')); return; }
    try {
      await adminApi('/admin/sms-gateway', { method: 'PUT', body: JSON.stringify({ gateway: want }) }, code);
      setGateway(want); setWant(null);
      fb.toast({ kind: 'success', text: t('admin.gateway.switched', { name: name(want) }) });
    } catch (x) { setCode(''); setErr((x as Error).message); }
  }

  return (
    <Paper variant="outlined" sx={{ px: 2.5, py: 2 }} component="section" aria-labelledby="sms-gateway-title">
      <Typography id="sms-gateway-title" variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>{t('admin.gateway.title')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t('admin.gateway.help')}</Typography>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} role="radiogroup" aria-labelledby="sms-gateway-title">
        {SMS_PROVIDERS.map((id) => {
          const g = gatewayOf(id);
          const on = gateway === g;
          const missing = missingRequired(specFor(id)!, all[id] ?? {}).length > 0;
          return (
            <Tooltip key={id} title={!on && missing ? t('admin.gateway.missingKeys') : ''}>
              <span>
                <Button variant={on ? 'contained' : 'outlined'} role="radio" aria-checked={on} disabled={gateway == null || (!on && missing)}
                  onClick={() => { if (!on) { setWant(g); setCode(''); setErr(undefined); } }} sx={{ minHeight: 44 }}>
                  {name(g)}{on && <Chip size="small" label={t('admin.gateway.inUse')} sx={{ ml: 1, height: 20, color: 'inherit', borderColor: 'currentColor' }} variant="outlined" />}
                </Button>
              </span>
            </Tooltip>
          );
        })}
      </Stack>
      <FormDialog open={!!want} title={want ? t('admin.gateway.confirmTitle', { name: name(want) }) : ''} dirty={false} onClose={() => setWant(null)}
        saveLabel={t('admin.gateway.confirm')} onSave={save}>
        <Box ref={codeRef}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.secrets.codeTitle')}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{t('admin.secrets.codeHint')}</Typography>
          <OtpInput label={t('admin.otp')} value={code} onChange={(v) => { setCode(v); setErr(undefined); }} error={!!err}
            onComplete={() => setTimeout(() => (codeRef.current?.closest('form')?.querySelector('[data-save]') as HTMLButtonElement | null)?.click(), 0)} />
          {err && <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>{err}</Typography>}
        </Box>
      </FormDialog>
    </Paper>
  );
}
