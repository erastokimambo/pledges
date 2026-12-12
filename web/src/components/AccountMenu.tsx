// Top bar, right side: the notifications bell (what needs attention on this event) and the profile menu
// (name, roles on this event, sign-in options, sign out). Behaviour rules: popovers close on outside click/Esc,
// count badge on the bell, greyed items say why, no browser dialogs.
import { useMemo, useState } from 'react';
import {
  Avatar, Badge, Box, Button, Chip, Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Popover, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import NotificationsNoneOutlined from '@mui/icons-material/NotificationsNoneOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import LockResetOutlined from '@mui/icons-material/LockResetOutlined';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import LogoutOutlined from '@mui/icons-material/LogoutOutlined';
import DoneAll from '@mui/icons-material/DoneAll';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth, passkeys } from '../auth/AuthContext';
import { MODE } from '../data';
import { PasskeysDialog } from './Passkeys';
import { YourDataDialog } from './DataRights';
import FolderSharedOutlined from '@mui/icons-material/FolderSharedOutlined';
import { useCollection } from '../data/hooks';
import { useEventData } from '../data/event';
import { planReport, type Risk } from '../domain/plan';
import { archiveDue } from '../domain/lifecycle';
import { memberRoles } from '../domain/types';
import { formatPhone } from '../domain/phone';
import { tzs } from '../domain/money';
import { FormDialog } from './actions';
import { useFeedback } from './feedback';
import { prefs } from './nav';
import { ColorModeSwitch } from './ColorMode';

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
const RISK_DOT: Record<Risk, string> = { high: 'var(--pl-bad)', medium: 'var(--pl-warn)', low: 'var(--pl-muted)' };

/** The bell: this event's "Needs attention" items, newest-unseen counted. Seen ones are remembered on this device. */
export function NotificationsBell() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { eventId, event, budget, pledges, paid, totals, cards, payments } = useEventData();
  const meetings = useCollection('meetings', eventId).rows;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [seen, setSeen] = useState<string[]>(() => prefs.get(`seen-${eventId}`, []));
  const toReview = payments.filter((p) => p.status !== 'matched').length;
  const items = useMemo(() => {
    const plan = planReport({ eventDate: event?.date, budget, pledges, paidByPledge: paid, collected: totals.collected + totals.otherIn, spent: totals.spentFromPledges, cards, meetings, toReview });
    const list = plan.issues.map((i) => ({ ...i, id: `${i.key}:${i.itemId ?? i.category ?? ''}:${JSON.stringify(i.vars ?? {})}` }));
    // 3 months after the day: remind to archive (never automatic).
    if (archiveDue(event)) list.unshift({ key: 'archiveDue', risk: 'medium', link: 'settings/details', id: `archiveDue:${event?.date}` } as (typeof list)[number]);
    return list;
  }, [event, budget, pledges, paid, totals.collected, totals.otherIn, totals.spentFromPledges, cards, meetings, toReview]);
  const unseen = items.filter((i) => !seen.includes(i.id)).length;
  const vars = (v?: Record<string, string | number>) => {
    const out: Record<string, string | number> = { ...v };
    if (typeof out.what === 'string') out.what = t(`budget.categories.${out.what}`, { defaultValue: out.what });
    if (typeof out.amount === 'number') out.amount = tzs(out.amount);
    return out;
  };
  const markAll = () => { const ids = items.map((i) => i.id); setSeen(ids); prefs.set(`seen-${eventId}`, ids); };

  return (
    <>
      <Tooltip title={t('profile.notifications')}>
        <IconButton aria-label={t('profile.notificationsCount', { count: unseen })} onClick={(e) => setAnchor(e.currentTarget)}>
          <Badge badgeContent={unseen} color="error" max={9}><NotificationsNoneOutlined /></Badge>
        </IconButton>
      </Tooltip>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 380, maxWidth: 'calc(100vw - 24px)' } } }}>
        <Stack direction="row" sx={{ alignItems: 'center', px: 2, py: 1.25, gap: 1 }}>
          <Typography variant="subtitle2" sx={{ flex: 1 }}>{t('profile.notifications')}</Typography>
          {unseen > 0 && <Button size="small" startIcon={<DoneAll fontSize="small" />} onClick={markAll}>{t('profile.markRead')}</Button>}
        </Stack>
        <Divider />
        {items.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>{t('profile.noNotifications')}</Typography>
        ) : (
          <Box sx={{ maxHeight: 420, overflowY: 'auto' }}>
            {items.map((i) => {
              const isNew = !seen.includes(i.id);
              return (
                <MenuItem key={i.id} sx={{ whiteSpace: 'normal', alignItems: 'flex-start', gap: 1.25, py: 1.25, bgcolor: isNew ? 'var(--pl-new)' : undefined }}
                  onClick={() => {
                    const ids = [...new Set([...seen, i.id])]; setSeen(ids); prefs.set(`seen-${eventId}`, ids);
                    setAnchor(null);
                    nav(i.itemId || i.category ? `/e/${eventId}` : `/e/${eventId}/${i.link ?? ''}`);
                  }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: 4, mt: 0.9, flexShrink: 0, bgcolor: RISK_DOT[i.risk] }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: isNew ? 600 : 400 }}>{t(`plan.issues.${i.key}`, vars(i.vars))}</Typography>
                    <Typography variant="caption" color="text.secondary">{t(`plan.risk.${i.risk}`)}</Typography>
                  </Box>
                </MenuItem>
              );
            })}
          </Box>
        )}
      </Popover>
    </>
  );
}

/** Avatar button and its menu. `eventId` set: shows this person's roles on that event. */
export function ProfileMenu({ eventId }: { eventId?: string }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const fb = useFeedback();
  const { user, logout, setName, resetPassword } = useAuth();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [editName, setEditName] = useState<string | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const members = useCollection('members', eventId ?? undefined).rows;
  const event = useCollection('events', eventId ?? undefined).rows[0];
  if (!user) return null;
  const me = members.find((m) => m.userId === user.uid || (!!user.email && m.email === user.email) || (!!user.phone && m.phone === user.phone));
  const custom = event?.customRoles ?? [];
  const roleName = (r: string) => (r.startsWith('c_') ? custom.find((c) => c.id === r)?.name ?? r : t(`committee.roles.${r}.name`, { defaultValue: r }));
  const roles = me ? memberRoles(me) : event?.ownerId === user.uid ? ['owner'] : [];
  const close = () => setAnchor(null);

  return (
    <>
      <Tooltip title={t('profile.title')}>
        <IconButton aria-label={t('profile.open', { name: user.name })} onClick={(e) => setAnchor(e.currentTarget)} aria-haspopup="menu" aria-expanded={!!anchor}>
          <Avatar sx={{ width: 32, height: 32, fontSize: 13, fontWeight: 600, bgcolor: 'primary.main' }}>{initials(user.name)}</Avatar>
        </IconButton>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 300, maxWidth: 'calc(100vw - 24px)' } } }}>
        <Box sx={{ px: 2, pt: 1, pb: 1.5 }}>
          <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
            <Avatar sx={{ width: 40, height: 40, fontWeight: 600, bgcolor: 'primary.main' }}>{initials(user.name)}</Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2" noWrap>{user.name}</Typography>
              <Typography variant="caption" color="text.secondary" noWrap component="div">{user.phone ? formatPhone(user.phone) : user.email}</Typography>
            </Box>
          </Stack>
          {(roles.length > 0 || user.superAdmin) && (
            <Box sx={{ mt: 1.25 }}>
              <Typography variant="caption" color="text.secondary">{event ? t('profile.rolesOn', { event: event.name }) : t('profile.roles')}</Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                {roles.map((r) => <Chip key={r} size="small" label={roleName(r)} />)}
                {user.superAdmin && <Chip size="small" color="primary" variant="outlined" label={t('nav.admin')} />}
              </Stack>
            </Box>
          )}
        </Box>
        <Divider />
        <MenuItem onClick={() => { close(); setEditName(user.name); }}>
          <ListItemIcon><EditOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('profile.editName')} />
        </MenuItem>
        {user.email ? (
          <MenuItem onClick={async () => {
            close();
            try { await resetPassword(user.email); fb.toast({ kind: 'success', text: t('profile.resetSent', { email: user.email }) }); } catch (e) { fb.fail(e); }
          }}>
            <ListItemIcon><LockResetOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('profile.resetPassword')} secondary={t('profile.resetHint')} />
          </MenuItem>
        ) : (
          <MenuItem disabled>
            <ListItemIcon><LockResetOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('profile.resetPassword')} secondary={t('profile.noPassword')} />
          </MenuItem>
        )}
        {passkeys ? (
          <MenuItem onClick={() => { close(); setKeysOpen(true); }}>
            <ListItemIcon><KeyOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('profile.passkeys')} secondary={t('profile.passkeysHint')} />
          </MenuItem>
        ) : (
          <MenuItem disabled>
            <ListItemIcon><KeyOutlined fontSize="small" /></ListItemIcon>
            <ListItemText primary={t('profile.passkeys')} secondary={MODE === 'demo' ? t('profile.passkeysDemo') : t('profile.passkeysNoBrowser')} />
          </MenuItem>
        )}
        <MenuItem onClick={() => { close(); setDataOpen(true); }}>
          <ListItemIcon><FolderSharedOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('rights.menu')} secondary={t('rights.menuHint')} />
        </MenuItem>
        <Divider />
        <ColorModeSwitch />
        <Divider />
        <MenuItem onClick={async () => { close(); await logout(); nav('/login'); }}>
          <ListItemIcon><LogoutOutlined fontSize="small" /></ListItemIcon><ListItemText primary={t('common.signOut')} />
        </MenuItem>
      </Menu>
      {passkeys && <PasskeysDialog open={keysOpen} onClose={() => setKeysOpen(false)} />}
      <YourDataDialog open={dataOpen} onClose={() => setDataOpen(false)} />
      <FormDialog open={editName !== null} dirty={!!editName && editName.trim() !== user.name} title={t('profile.editName')} onClose={() => setEditName(null)} saveDisabled={!editName?.trim() || editName.trim() === user.name}
        onSave={async () => { await setName(editName!.trim()); setEditName(null); fb.toast({ kind: 'success', text: t('ui.saved') }); }}>
        <TextField autoFocus fullWidth label={t('profile.name')} value={editName ?? ''} onChange={(e) => setEditName(e.target.value)} sx={{ mt: 1 }} />
      </FormDialog>
    </>
  );
}
