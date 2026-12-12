import { useState } from 'react';
import { Alert, Box, Button, Checkbox, Divider, FormControl, FormControlLabel, FormGroup, FormHelperText, FormLabel, Link, Stack, TextField, Typography } from '@mui/material';
import MailOutline from '@mui/icons-material/EmailOutlined';
import { ContactActions } from '../components/ContactActions';
import { PhoneField } from '../components/fields';
import { formatPhone, normalizePhone } from '../domain/phone';
import { CopyButton, FormDialog, useDirty, useNewParam } from '../components/actions';
import { useFeedback } from '../components/feedback';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { memberId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { DataTable, PageHeader, StatusChip, date } from '../components/ui';
import { memberRoles, type CustomRole, type MemberDoc, type Role } from '../domain/types';
import { LimitAlert, useUpgrade } from '../components/Upgrade';
import { planLimitError, roomLeft, type Gate } from '../domain/plans';
import { usePlan } from '../site/pricing';
import { useCanManage } from '../components/EventLifecycle';
import { isArchived, isManagerRow } from '../domain/lifecycle';

const PICKABLE: Role[] = ['manager', 'chairperson', 'treasurer', 'secretary', 'member'];

/** Tick boxes: one person can hold several roles, built-in or the event's own. At least one stays ticked.
 * "+ Add new role" sits last and adds a role to this event (and ticks it). */
function RolePicker({ value, onChange, custom, onAdd }: { value: string[]; onChange(v: string[]): void; custom: CustomRole[]; onAdd(r: { name: string; can: string }): Promise<string> }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState<{ name: string; can: string } | null>(null);
  const all = [...PICKABLE.map((r) => ({ id: r as string, name: t(`committee.roles.${r}.name`), can: t(`committee.roles.${r}.can`) })), ...custom];
  const order = (ids: string[]) => all.map((r) => r.id).filter((id) => ids.includes(id));
  const clash = !!adding && all.some((r) => r.name.trim().toLowerCase() === adding.name.trim().toLowerCase());
  const add = async () => {
    if (!adding?.name.trim() || clash) return;
    const id = await onAdd({ name: adding.name.trim(), can: adding.can.trim() });
    onChange(order([...value, id]).concat(id).filter((x, i, a) => a.indexOf(x) === i));
    setAdding(null);
  };
  return (
    <FormControl component="fieldset" error={!value.length}>
      <FormLabel component="legend" sx={{ fontSize: 13, mb: 0.5 }}>{t('more.role')}</FormLabel>
      <FormGroup>
        {all.map((r) => (
          <FormControlLabel key={r.id} sx={{ alignItems: 'flex-start', my: 0.25 }}
            control={<Checkbox size="small" sx={{ pt: 0.25 }} checked={value.includes(r.id)}
              onChange={(e) => onChange(e.target.checked ? order([...value, r.id]) : value.filter((x) => x !== r.id))} />}
            label={<Box><Typography variant="body2">{r.name}</Typography>{r.can && <Typography variant="caption" color="text.secondary">{r.can}</Typography>}</Box>} />
        ))}
      </FormGroup>
      {adding ? (
        <Stack spacing={1} sx={{ mt: 1, p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); void add(); } if (e.key === 'Escape') { e.stopPropagation(); setAdding(null); } }}>
          <TextField autoFocus label={t('member.roleName')} placeholder={t('member.roleNameHint')} value={adding.name}
            error={clash} helperText={clash ? t('member.roleExists') : undefined}
            onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
          <TextField label={t('member.roleCan')} placeholder={t('member.roleCanHint')} value={adding.can} onChange={(e) => setAdding({ ...adding, can: e.target.value })} />
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={() => setAdding(null)}>{t('common.cancel')}</Button>
            <Button variant="contained" disabled={!adding.name.trim() || clash} onClick={() => void add()}>{t('member.addRole')}</Button>
          </Stack>
        </Stack>
      ) : (
        <Link component="button" type="button" variant="body2" sx={{ alignSelf: 'flex-start', mt: 0.5 }} onClick={() => setAdding({ name: '', can: '' })}>+ {t('member.newRole')}</Link>
      )}
      {!value.length && <FormHelperText>{t('member.pickRole')}</FormHelperText>}
    </FormControl>
  );
}

export default function Committee() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event } = useEventData();
  const { rows } = useCollection('members', eventId);
  const [add, setAdd] = useState<{ name: string; email: string; phone: string; by: 'phone' | 'email'; roles: string[] } | null>(null);
  const { limits } = usePlan(event);
  const up = useUpgrade(event);
  const [limitHit, setLimitHit] = useState<Gate | null>(null);
  // Tap a row: status, change role, send the invite again, remove.
  const [open, setOpen] = useState<MemberDoc | null>(null);
  const [roles, setRoles] = useState<string[]>(['member']);
  const openMember = (m: MemberDoc) => { setOpen(m); setRoles(memberRoles(m)); };
  const rolesChanged = !!open && roles.join() !== memberRoles(open).join();
  const custom = event?.customRoles ?? [];
  const isBuiltIn = (r: string): r is Role => (PICKABLE as string[]).includes(r) || r === 'owner';
  const roleName = (r: string) => (isBuiltIn(r) ? t(`committee.roles.${r}.name`) : custom.find((c) => c.id === r)?.name ?? r);
  const roleCan = (r: string) => (isBuiltIn(r) ? t(`committee.roles.${r}.can`) : custom.find((c) => c.id === r)?.can ?? '');
  const roleNames = (rs: string[]) => rs.map(roleName).join(', ');
  /** The main role stays a built-in one (owner checks use it); a custom-only person counts as a member. */
  const mainRole = (rs: string[]): Role => (rs.find(isBuiltIn) as Role | undefined) ?? 'member';
  const addRole = async (r: { name: string; can: string }) => {
    const id = `c_${Math.random().toString(36).slice(2, 10)}`;
    await store.update('events', eventId, { customRoles: [...custom, { id, name: r.name, ...(r.can ? { can: r.can } : {}) }] });
    await audit(eventId, user!.uid, 'add_role', r.name);
    return id;
  };
  const committee = rows.filter((m) => m.role !== 'owner').length;
  const room = roomLeft(limits.committee, committee);
  // Managers do what the owner does; only the owner and managers change the committee (the database checks too).
  const can = useCanManage(event) && !isArchived(event);
  const managers = rows.filter(isManagerRow).length;
  /** Ticking Manager for someone who isn't one yet needs room under the plan's managers limit. */
  const managerRoom = (picked: string[], was?: MemberDoc) =>
    !picked.includes('manager') || (was && isManagerRow(was)) || roomLeft(limits.managers, managers) > 0;
  /** Save, turning a plan_limit refusal into the upgrade prompt. Returns false when refused. */
  const guarded = async (fn: () => Promise<unknown>) => {
    try { await fn(); return true; } catch (e) {
      const g = planLimitError(e);
      if (!g) throw e;
      setLimitHit(g); return false;
    }
  };
  const fb = useFeedback();
  const dirty = useDirty(add, !!add);
  const startInvite = () => (!can ? undefined : room > 0 ? setAdd({ name: '', email: '', phone: '', by: 'phone', roles: ['member'] }) : setLimitHit('committee'));
  useNewParam(startInvite);
  const emailOk = /^\S+@\S+\.\S+$/.test(add?.email ?? '');
  const phone = normalizePhone(add?.phone);
  const contactOk = add?.by === 'email' ? emailOk : !!phone;
  const taken = add && rows.some((m) => (add.by === 'phone' ? phone && m.phone === phone : m.email && m.email === add.email.toLowerCase()));

  return (
    <>
      <PageHeader title={t('nav.committee')} subtitle={`${t('committee.subtitle')}${limits.committee != null ? ` ${t('committee.onPlan', { count: committee, max: limits.committee })}` : ''}${limits.managers != null ? ` ${t('committee.managersOnPlan', { count: managers, max: limits.managers })}` : ''}`}
        actions={can ? <Button variant="contained" onClick={startInvite}>+ {t('more.invite')}</Button> : undefined} />
      {!can && <Alert severity="info" sx={{ mb: 2 }}>{t('committee.onlyManagers')}</Alert>}
      <LimitAlert gate={limitHit} onClose={() => setLimitHit(null)} onUpgrade={() => { up.upgrade(limitHit ?? 'committee', 1, limitHit === 'managers' ? managers : committee); setLimitHit(null); }} />
      {up.dialog}
      <DataTable
        rows={rows}
        columns={[
          { key: 'n', label: t('common.name'), render: (m) => m.name, text: (m) => m.name },
          { key: 'e', label: t('committee.phoneOrEmail'), render: (m) => (m.phone ? formatPhone(m.phone) : m.email) || '—', text: (m) => `${m.phone ?? ''} ${m.phone ? formatPhone(m.phone) : ''} ${m.email}` },
          { key: 'r', label: t('more.role'), render: (m) => roleNames(memberRoles(m)), text: (m) => roleNames(memberRoles(m)) },
          { key: 'd', label: t('committee.can'), render: (m) => memberRoles(m).map(roleCan).filter(Boolean).join('; '), text: (m) => memberRoles(m).map(roleCan).filter(Boolean).join('; ') },
          { key: 's', label: t('member.status'), render: (m) => m.role === 'owner' ? '' : <StatusChip status={m.userId ? 'paid' : 'review'} label={m.userId ? t('member.joined') : t('member.invited')} />, text: (m) => (m.userId ? t('member.joined') : t('member.invited')) },
        ]}
        onRowClick={(m) => can && m.role !== 'owner' && openMember(m)}
      />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>{t('committee.note')}</Typography>
      <FormDialog open={!!open} dirty={rolesChanged} onClose={() => setOpen(null)} title={open?.name || open?.email || ''}
        saveLabel={t('member.saveRole')} saveDisabled={!rolesChanged || !roles.length}
        left={open && (
          <Button color="error" onClick={async () => {
            const m = open;
            if (!await fb.confirm({ title: t('ui.deleteMember', { name: m.name || m.phone || m.email }), confirmLabel: t('more.remove'), destructive: true })) return;
            await store.remove('members', m.id);
            if (m.userId && event) await store.update('events', eventId, { memberIds: event.memberIds.filter((id) => id !== m.userId) });
            await audit(eventId, user!.uid, 'remove_member', m.phone || m.email);
            setOpen(null);
          }}>{t('more.remove')}</Button>
        )}
        onSave={async () => {
          if (!managerRoom(roles, open!)) { setLimitHit('managers'); return; }
          if (!(await guarded(() => store.update('members', open!.id, { role: mainRole(roles), roles })))) return;
          await audit(eventId, user!.uid, 'change_role', `${open!.phone || open!.email} to ${roles.join('+')}`);
          setOpen(null);
          fb.toast({ kind: 'success', text: t('ui.saved') });
        }}>
        {open && (() => {
          const who = open.phone ? formatPhone(open.phone) : open.email;
          const msg = t(open.phone ? 'member.msgPhone' : 'member.msgEmail', {
            name: open.name.split(' ')[0] || '', event: event?.name ?? '', role: roleNames(memberRoles(open)), link: `${window.location.origin}/login`, who,
          });
          const logResend = () => { void audit(eventId, user!.uid, 'resend_invite', open.phone || open.email); };
          return (
            <Stack spacing={2} sx={{ mt: 1 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <StatusChip status={open.userId ? 'paid' : 'review'} label={open.userId ? t('member.joined') : t('member.invited')} />
                <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{who} · {t('member.invitedOn', { date: date(open.createdAt) })}</Typography>
              </Stack>
              <Typography variant="body2" color="text.secondary">{open.userId ? t('member.joinedNote') : t('member.waitingNote', { who })}</Typography>
<RolePicker value={roles} onChange={setRoles} custom={custom} onAdd={addRole} />
              {!open.userId && (
                <>
                  <Divider />
                  <Box>
                    <Typography variant="subtitle2">{t('member.resend')}</Typography>
                    <Typography variant="caption" color="text.secondary">{t('member.resendHelp')}</Typography>
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }} onClickCapture={(e) => { if ((e.target as HTMLElement).closest('a, button')) logResend(); }}>
                    {open.phone ? <ContactActions phone={open.phone} name={open.name} text={msg} /> : (
                      <Button variant="outlined" startIcon={<MailOutline />} href={`mailto:${open.email}?subject=${encodeURIComponent(t('member.subject', { event: event?.name ?? '' }))}&body=${encodeURIComponent(msg)}`}>{t('member.email')}</Button>
                    )}
                    <CopyButton value={msg} label={t('member.copy')} variant="text" />
                  </Stack>
                </>
              )}
            </Stack>
          );
        })()}
      </FormDialog>
      <FormDialog open={!!add} dirty={dirty} onClose={() => setAdd(null)} title={t('committee.inviteTitle')} saveLabel={t('more.invite')}
        saveDisabled={!add?.name || !contactOk || !!taken || !add?.roles.length}
        onSave={async () => {
          const byPhone = add!.by === 'phone';
          const key = byPhone ? phone! : add!.email.toLowerCase();
          if (!managerRoom(add!.roles)) { setLimitHit('managers'); return; }
          if (!(await guarded(() => store.create('members', { id: memberId(eventId, key), eventId, email: byPhone ? '' : key, phone: byPhone ? key : '', name: add!.name, role: mainRole(add!.roles), roles: add!.roles })))) { setAdd(null); return; }
          await audit(eventId, user!.uid, 'invite_member', `${key} as ${add!.roles.join('+')}`);
          setAdd(null);
          fb.toast({ kind: 'success', text: t('ui.saved') });
        }}>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label={t('common.name')} value={add?.name ?? ''} onChange={(e) => setAdd({ ...add!, name: e.target.value })} autoFocus />
          {/* Phone first: most of the kamati sign in by text code. Email stays one tap away. */}
          {add?.by !== 'email' ? (
            <PhoneField label={t('committee.phone')} value={add?.phone ?? ''} onChange={(v) => setAdd({ ...add!, phone: v })}
              error={(!!add?.phone && !phone) || !!taken}
              helperText={taken ? t('committee.already') : add?.phone && !phone ? t('contacts.phoneInvalid') : t('committee.phoneHelp')}
              slotProps={{ htmlInput: { 'aria-invalid': ((!!add?.phone && !phone) || !!taken) || undefined } }} />
          ) : (
            <TextField label={t('more.email')} type="email" value={add?.email ?? ''} onChange={(e) => setAdd({ ...add!, email: e.target.value })}
              error={(!!add?.email && !emailOk) || !!taken}
              helperText={taken ? t('committee.already') : add?.email && !emailOk ? t('auth.errors.invalid-email') : t('committee.emailHelp')}
              slotProps={{ htmlInput: { 'aria-invalid': ((!!add?.email && !emailOk) || !!taken) || undefined } }} />
          )}
          <Link component="button" type="button" variant="body2" sx={{ alignSelf: 'flex-start', mt: -1 }}
            onClick={() => setAdd({ ...add!, by: add?.by === 'email' ? 'phone' : 'email' })}>
            {add?.by === 'email' ? t('committee.usePhone') : t('committee.useEmail')}
          </Link>
<RolePicker value={add?.roles ?? []} onChange={(v) => setAdd({ ...add!, roles: v })} custom={custom} onAdd={addRole} />
        </Stack>
      </FormDialog>
    </>
  );
}
