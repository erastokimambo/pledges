import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, FormControlLabel, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { supabase } from '../data';
import { adminApi } from '../data/adminApi';
import { DataTable, date, type Column } from '../components/ui';
import { FormDialog, useDirty } from '../components/actions';
import { OtpInput } from '../components/OtpInput';
import { useFeedback } from '../components/feedback';
import { formatPhone } from '../domain/phone';

// Super admin → Users: everyone with an account, and platform roles (public.platform_roles):
//   super_admin  everything; support  sees all events and users, changes nothing; finance  customer payments.
// The list comes from public.admin_users() (super admins and support only). Roles change through the admin
// Edge Function with a fresh authenticator code; owner accounts always stay super admin.

export type AdminUser = {
  id: string; email: string | null; phone: string | null; name: string | null; verified: boolean;
  created_at: string; last_sign_in_at: string | null; owner: boolean; roles: string[]; note: string | null;
  events: number; has_2fa: boolean;
};
const ROLES = ['super_admin', 'support', 'finance'] as const;
type Filter = 'all' | 'staff';
const isStaffRow = (u: AdminUser) => u.owner || u.roles.length > 0;

// No search box here: the one app search (top bar, ⌘K) opens this page with ?q=, and the table shows it as a chip.
export default function AdminUsers({ live, canEdit }: { live: boolean; canEdit: boolean }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<AdminUser | null>(null);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc('admin_users').then(({ data, error: e }) => {
      if (e) setError(e.message); else setRows((data ?? []) as AdminUser[]);
    });
  }, []);

  const shown = useMemo(() => (rows ?? []).filter((u) => filter === 'all' || isStaffRow(u)), [rows, filter]);
  const staff = (rows ?? []).filter(isStaffRow).length;

  const roleChip = (r: string) => (
    <Chip key={r} size="small" variant="outlined" label={t(`admin.users.role.${r}`)}
      color={r === 'owner' || r === 'super_admin' ? 'primary' : r === 'finance' ? 'success' : 'default'} />
  );
  const roleText = (u: AdminUser) => (u.owner ? [t('admin.users.role.owner')] : u.roles.map((r) => t(`admin.users.role.${r}`))).join(' ');
  const columns: Column<AdminUser>[] = [
    {
      key: 'person', label: t('admin.users.person'),
      text: (u) => [u.name, u.email, u.phone].filter(Boolean).join(' '),
      sort: (u) => (u.name || u.email || u.phone || '').toLowerCase(),
      render: (u) => (
        <Box sx={{ whiteSpace: 'normal', minWidth: 0 }}>
          <Box component="span" sx={{ fontWeight: 600 }}>{u.name || u.email || (u.phone ? formatPhone(u.phone) : '—')}</Box>
          <Typography component="span" variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
            {[u.email, u.phone ? formatPhone(u.phone) : null].filter(Boolean).join(' · ')}
            {!u.verified && <> · {t('admin.users.unverified')}</>}
          </Typography>
        </Box>
      ),
    },
    { key: 'joined', label: t('admin.users.joined'), sort: (u) => u.created_at, render: (u) => date(u.created_at) },
    { key: 'seen', label: t('admin.users.lastSeen'), sort: (u) => u.last_sign_in_at ?? '', render: (u) => (u.last_sign_in_at ? date(u.last_sign_in_at) : null) },
    { key: 'events', label: t('admin.users.events'), align: 'right', sort: (u) => u.events, render: (u) => u.events },
    {
      key: 'roles', label: t('admin.users.roles'), text: roleText, sort: roleText,
      render: (u) => (isStaffRow(u) ? (
        <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
          {u.owner ? roleChip('owner') : u.roles.map(roleChip)}
          {!u.has_2fa && <Chip size="small" variant="outlined" color="warning" label={t('admin.users.no2fa')} />}
        </Stack>
      ) : null),
    },
  ];
  if (canEdit) columns.push({
    key: 'edit', label: '', noSort: true, align: 'right',
    render: (u) => (u.owner ? null : (
      <Button size="small" onClick={() => setEditing(u)} aria-label={`${t('admin.users.editRoles')} · ${u.name || u.email || u.phone}`}>{t('admin.users.editRoles')}</Button>
    )),
  });

  if (!supabase || !live) return <Alert severity="info" variant="outlined">{t('admin.notLive')}</Alert>;

  return (
    <Stack spacing={2}>
      <Paper variant="outlined" sx={{ px: 2.5, py: 2 }}>
        <Typography variant="body2" color="text.secondary">{t('admin.users.intro')}</Typography>
        <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5, '& li': { typography: 'body2' } }}>
          {ROLES.map((r) => <li key={r}><b>{t(`admin.users.role.${r}`)}</b>: {t(`admin.users.can.${r}`)}</li>)}
        </Box>
      </Paper>

      <ToggleButtonGroup size="small" exclusive value={filter} onChange={(_, v) => v && setFilter(v)} aria-label={t('admin.users.show')} sx={{ alignSelf: 'flex-start' }}>
        <ToggleButton value="all" sx={{ minHeight: 40 }}>{t('admin.users.all', { n: rows?.length ?? 0 })}</ToggleButton>
        <ToggleButton value="staff" sx={{ minHeight: 40 }}>{t('admin.users.staff', { n: staff })}</ToggleButton>
      </ToggleButtonGroup>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {rows == null && !error
        ? <Typography variant="body2" color="text.secondary">{t('admin.users.loading')}</Typography>
        : <DataTable rows={shown} columns={columns} empty={t('admin.users.none')} />}

      <RolesDialog user={editing} onClose={() => setEditing(null)}
        onSaved={(id, roles) => setRows((all) => (all ?? []).map((u) => (u.id === id ? { ...u, roles } : u)))} />
    </Stack>
  );
}

function RolesDialog({ user, onClose, onSaved }: { user: AdminUser | null; onClose(): void; onSaved(id: string, roles: string[]): void }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [roles, setRoles] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | undefined>();
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  if ((user?.id ?? null) !== openedFor) { setOpenedFor(user?.id ?? null); setRoles(user?.roles ?? []); setCode(''); setErr(undefined); }
  const dirty = useDirty(roles, !!user);
  const who = user ? user.name || user.email || (user.phone ? formatPhone(user.phone) : '') : '';

  async function save() {
    if (!user) return;
    if (code.length !== 6) { setErr(t('admin.secrets.codeNeeded')); return; }
    try {
      const out = await adminApi<{ roles: string[] }>(`/admin/users/${user.id}/roles`, { method: 'PUT', body: JSON.stringify({ roles }) }, code);
      onSaved(user.id, out.roles);
      fb.toast({ kind: 'success', text: t('admin.users.saved', { name: who }) });
      onClose();
    } catch (e) { setCode(''); setErr((e as Error).message); }
  }

  return (
    <FormDialog open={!!user} title={t('admin.users.rolesFor', { name: who })} dirty={dirty} onClose={onClose} onSave={save}>
      <Stack sx={{ mt: 0.5 }}>
        {ROLES.map((r) => (
          <FormControlLabel key={r} sx={{ alignItems: 'flex-start', my: 0.5 }}
            control={<Checkbox checked={roles.includes(r)} onChange={(e) => setRoles((x) => (e.target.checked ? [...x, r] : x.filter((y) => y !== r)))} sx={{ mt: -0.75 }} />}
            label={<Box><Typography variant="body2" sx={{ fontWeight: 600 }}>{t(`admin.users.role.${r}`)}</Typography>
              <Typography variant="caption" color="text.secondary">{t(`admin.users.can.${r}`)}</Typography></Box>} />
        ))}
        {roles.length === 0 && <Typography variant="caption" color="text.secondary">{t('admin.users.noRole')}</Typography>}
      </Stack>
      <Box ref={ref} sx={{ mt: 3, pt: 2, borderTop: 1, borderColor: 'divider' }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.secrets.codeTitle')}</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{t('admin.secrets.codeHint')}</Typography>
        <OtpInput label={t('admin.otp')} value={code} onChange={(v) => { setCode(v); setErr(undefined); }} error={!!err}
          onComplete={() => setTimeout(() => (ref.current?.closest('form')?.querySelector('[data-save]') as HTMLButtonElement | null)?.click(), 0)} />
        {err && <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>{err}</Typography>}
      </Box>
    </FormDialog>
  );
}
