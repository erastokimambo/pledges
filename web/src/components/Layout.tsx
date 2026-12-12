import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AppBar, Box, Stack, Button, Chip, Collapse, Dialog, Drawer, IconButton, InputAdornment, List, ListItemButton, ListItemIcon, ListItemText,
  TextField, ToggleButton, ToggleButtonGroup, Toolbar, Tooltip, Typography, useMediaQuery,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import EventOutlined from '@mui/icons-material/EventOutlined';
import PeopleOutlined from '@mui/icons-material/PeopleOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import EventNoteOutlined from '@mui/icons-material/EventNoteOutlined';
import HandshakeOutlined from '@mui/icons-material/HandshakeOutlined';
import AdminPanelSettingsOutlined from '@mui/icons-material/AdminPanelSettingsOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import KeyboardDoubleArrowLeft from '@mui/icons-material/KeyboardDoubleArrowLeft';
import KeyboardDoubleArrowRight from '@mui/icons-material/KeyboardDoubleArrowRight';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import PersonOutline from '@mui/icons-material/PersonOutlined';
import { isStaff, sectionsFor } from '../pages/adminSections';
import ReportProblemOutlined from '@mui/icons-material/ReportProblemOutlined';
import { adminBase, adminPath, appBase } from '../site/host';
import LocalOfferOutlined from '@mui/icons-material/LocalOfferOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import StorefrontOutlined from '@mui/icons-material/StorefrontOutlined';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { setLang } from '../i18n';
import { MODE } from '../data';
import { useCollection } from '../data/hooks';
import { EVENT_NAV, NAV_GROUPS, SETTINGS_PAGES, prefs, type NavGroup } from './nav';
import { NetworkChip } from './feedback';
import { PlanChip } from './Upgrade';
import { NotificationsBell, ProfileMenu } from './AccountMenu';
import { ArchiveBanner } from './EventLifecycle';
import { useSaveShortcut } from './actions';
import { formatPhone } from '../domain/phone';
import { haystack, matches } from '../domain/search';

const W = 232;
const RAIL = 68;
const ADMIN_ICONS: Record<string, ReactNode> = {
  events: <EventOutlined />, users: <PeopleOutlined />, orders: <PaymentsOutlined />, vendors: <StorefrontOutlined />, prices: <LocalOfferOutlined />, setup: <LockOutlined />, keys: <KeyOutlined />, errors: <ReportProblemOutlined />,
};
/** Menu groups open with a small spring (slight overshoot) and close quickly. None under reduced motion. */
const SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const chevron = (open: boolean) => ({ color: 'text.secondary', transition: `transform 320ms ${SPRING}`, transform: open ? 'rotate(180deg)' : 'none' });
const activeSx = { bgcolor: 'var(--pl-soft)', '& .MuiListItemIcon-root, & .MuiTypography-root': { color: 'primary.main', fontWeight: 600 } };

/** `admin`: the separate admin address (admin.<domain>), which shows only the super admin area. */
export function Layout({ admin = false }: { admin?: boolean }) {
  const { t, i18n } = useTranslation();
  const { eventId } = useParams();
  const { user } = useAuth();
  const adminSections = useMemo(() => sectionsFor(user), [user]);
  const path = useLocation().pathname;
  const [open, setOpen] = useState(false);
  const [rail, setRail] = useState(() => prefs.get('rail', false));
  const [folded, setFolded] = useState<Record<string, boolean>>(() => prefs.get('folded', {}));
  const [palette, setPalette] = useState(false);
  const inAdmin = admin || path.startsWith('/admin');
  const external = adminBase();
  const { rows: events } = useCollection('events', eventId ?? undefined);
  const event = events[0];
  useSaveShortcut();

  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const springy = still ? { timeout: 0 } : { timeout: { enter: 420, exit: 200 }, easing: { enter: SPRING, exit: 'cubic-bezier(0.4, 0, 1, 1)' } };
  const saveFolded = (next: Record<string, boolean>) => { setFolded(next); prefs.set('folded', next); };
  // Accordion: opening one event group folds the other event groups (the admin fold is separate).
  const fold = (g: string) => {
    if (g === 'admin' || !folded[g]) { saveFolded({ ...folded, [g]: !folded[g] }); return; }
    const next: Record<string, boolean> = { ...folded };
    for (const x of NAV_GROUPS) next[x] = x !== g;
    saveFolded(next);
  };
  // Going to a page opens its group and folds the rest.
  const currentGroup = eventId ? EVENT_NAV.find((n) => (n.path === '' ? path.replace(/\/$/, '') === `/e/${eventId}` : path.startsWith(`/e/${eventId}/${n.path}`)))?.group : undefined;
  const [shownGroup, setShownGroup] = useState<string | undefined>();
  if (currentGroup && currentGroup !== shownGroup) {
    setShownGroup(currentGroup);
    const next: Record<string, boolean> = { ...folded };
    for (const x of NAV_GROUPS) next[x] = x !== currentGroup;
    if (NAV_GROUPS.some((x) => !!folded[x] !== next[x])) saveFolded(next);
  }
  const toggleRail = () => { setRail(!rail); prefs.set('rail', !rail); };

  // Ctrl/⌘+K opens the palette anywhere; "/" also opens it when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true); return; }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setPalette(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const here = (to: string) => (to === '' ? path === `/e/${eventId}` || path === `/e/${eventId}/` : path.startsWith(`/e/${eventId}/${to}`));

  const item = (key: string, to: string, label: string, icon: ReactNode, end = false, indent = false, compact = rail) => {
    const btn = (
      <ListItemButton key={key} component={NavLink} to={to} end={end} onClick={() => setOpen(false)}
        sx={{ borderRadius: 1, mb: 0.25, minHeight: 44, pl: indent && !compact ? 6.25 : undefined, justifyContent: compact ? 'center' : undefined, '&.active': activeSx }}>
        {icon && <ListItemIcon sx={{ minWidth: compact ? 0 : 34 }}>{icon}</ListItemIcon>}
        {!compact && <ListItemText primary={label} />}
      </ListItemButton>
    );
    // In the rail each icon shows its name on hover.
    return compact ? <Tooltip key={key} title={label} placement="right">{btn}</Tooltip> : btn;
  };

  const drawer = (compact: boolean) => (
    <Box sx={{ width: compact ? RAIL : W, display: 'flex', flexDirection: 'column', height: '100%', overflowX: 'hidden' }} component="nav" aria-label={t('ui.menu')}>
      {/* Collapse / expand is one icon: beside the name when open, alone in the rail when collapsed. Laptops only. */}
      <Toolbar sx={{ px: compact ? 1 : 2.5, pr: compact ? 1 : 1, justifyContent: compact ? 'center' : undefined }}>
        {!compact && <Typography variant="h6" sx={{ fontSize: 18 }}>{t('app')}</Typography>}
        {admin && !compact && <Chip size="small" label={t('adminHost.badge')} color="primary" sx={{ ml: 1 }} />}
        {compact && <Typography variant="h6" sx={{ fontSize: 18, display: { md: 'none' } }}>{t('app').slice(0, 1)}</Typography>}
        <Tooltip title={compact ? t('ui.expandMenu') : t('ui.collapseMenu')} placement="right">
          <IconButton onClick={toggleRail} aria-label={compact ? t('ui.expandMenu') : t('ui.collapseMenu')}
            sx={{ display: { xs: 'none', md: 'inline-flex' }, ml: compact ? 0 : 'auto', width: 44, height: 44, color: 'text.secondary' }}>
            {compact ? <KeyboardDoubleArrowRight /> : <KeyboardDoubleArrowLeft />}
          </IconButton>
        </Tooltip>
      </Toolbar>
      {/* My events, Super admin and Collapse menu sit at the top of the side menu everywhere. */}
      <List dense sx={{ px: 1, pb: 1, mb: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
        {admin && (
          <ListItemButton component="a" href={appBase()} sx={{ borderRadius: 1, minHeight: 44, justifyContent: compact ? 'center' : undefined }} aria-label={t('adminHost.openApp')}>
            <ListItemIcon sx={{ minWidth: compact ? 0 : 34 }}><OpenInNewRounded /></ListItemIcon>{!compact && <ListItemText primary={t('adminHost.openApp')} />}
          </ListItemButton>
        )}
        {!admin && item('events', '/events', t('nav.events'), <EventOutlined />, true, false, compact)}
        {/* Admin lives on its own address when there is one: one link there. */}
        {/* Super admin shows on My events only, never inside an event (customers' screens stay customer-only). */}
        {!admin && !eventId && isStaff(user) && external && (
          <ListItemButton component="a" href={external} sx={{ borderRadius: 1, minHeight: 44, justifyContent: compact ? 'center' : undefined }} aria-label={t('nav.admin')}>
            <ListItemIcon sx={{ minWidth: compact ? 0 : 34 }}><AdminPanelSettingsOutlined /></ListItemIcon>
            {!compact && <><ListItemText primary={t('nav.admin')} /><OpenInNewRounded fontSize="small" color="action" /></>}
          </ListItemButton>
        )}
        {!admin && !eventId && isStaff(user) && !external && (compact
          ? item('admin', adminPath(adminSections[0]?.id), t('nav.admin'), <AdminPanelSettingsOutlined />, false, false, true)
          : (
            <>
              {/* A plain heading, always open: no fold arrow (Era, 12 Dec). */}
              <Stack direction="row" sx={{ alignItems: 'center', gap: 0, px: 2, minHeight: 44, color: 'text.secondary' }} role="presentation">
                <ListItemIcon sx={{ minWidth: 34 }}><AdminPanelSettingsOutlined /></ListItemIcon>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('nav.admin')}</Typography>
              </Stack>
              <List dense disablePadding aria-label={t('nav.admin')}>
                {adminSections.map((s) => item(s.id, adminPath(s.id), t(`admin.${s.labelKey}`), null, false, true, false))}
              </List>
            </>
          ))}
      </List>
      {event && !compact && (
        <Box sx={{ px: 2.5, pb: 1.5 }}>
          <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10 }}>{t('layout.event')}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{event.name}</Typography>
        </Box>
      )}
      <Box sx={{ overflowY: 'auto', flex: 1 }}>
        {admin && (
          <List dense sx={{ px: 1 }}>
            {adminSections.map((s) => item(s.id, adminPath(s.id), t(`admin.${s.labelKey}`), ADMIN_ICONS[s.id], false, false, compact))}
          </List>
        )}
        {eventId && NAV_GROUPS.map((g: NavGroup) => {
          const items = EVENT_NAV.filter((n) => n.group === g);
          // A group with one page (Dashboard, Settings) shows just that page: no header to fold.
          const solo = items.length === 1;
          const isFolded = !!folded[g] && !compact && !solo;
          const holdsCurrent = items.some((n) => here(n.path));
          return (
            <List dense key={g} sx={{ px: 1, py: 0.25 }}>
              {!compact && !solo && (
                <ListItemButton onClick={() => fold(g)} aria-expanded={!isFolded} sx={{ borderRadius: 1, py: 0.25, minHeight: 32 }}>
                  <ListItemText primary={t(`ui.groups.${g}`)} slotProps={{ primary: { sx: {
                    fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600,
                    // The group of the current page stays marked even when folded.
                    color: isFolded && holdsCurrent ? 'primary.main' : 'text.secondary',
                  } } }} />
                  <ExpandMore fontSize="small" sx={chevron(!isFolded)} />
                </ListItemButton>
              )}
              <Collapse in={!isFolded} {...springy}>
                {items.map((n) => item(n.path, `/e/${eventId}/${n.path}`, t(n.labelKey), n.icon, n.path === '', false, compact))}
              </Collapse>
            </List>
          );
        })}
      </Box>
    </Box>
  );

  const width = rail ? RAIL : W;
  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Drawer variant="permanent" sx={{ display: { xs: 'none', md: 'block' }, displayPrint: 'none', '& .MuiDrawer-paper': { width, borderRight: '1px solid', borderColor: 'divider', transition: 'width 150ms' } }}>{drawer(rail)}</Drawer>
      <Drawer open={open} onClose={() => setOpen(false)} sx={{ display: { md: 'none' }, displayPrint: 'none' }}>{drawer(false)}</Drawer>
      <Box sx={{ flex: 1, ml: { md: `${width}px` }, minWidth: 0, transition: 'margin 150ms', '@media print': { ml: 0 } }}>
        <AppBar position="sticky" sx={{ bgcolor: 'background.paper', displayPrint: 'none' }}>
          <Toolbar sx={{ gap: 1, flexWrap: { xs: 'wrap', sm: 'nowrap' }, py: { xs: 0.75, sm: 0 } }}>
            <Button sx={{ display: { md: 'none' } }} startIcon={<MenuIcon />} onClick={() => setOpen(true)} aria-label={t('layout.openMenu')}>{t('ui.menu')}</Button>
            {MODE === 'demo' && <Chip label={t('layout.demo')} color="info" variant="outlined" />}
            <NetworkChip />
            <Box sx={{ flex: 1 }} />
            {event && !inAdmin && <PlanChip event={event} />}
            <Tooltip title={`${t('ui.searchHint')} (${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'}K)`}>
              <IconButton aria-label={t('ui.search')} onClick={() => setPalette(true)}><SearchIcon /></IconButton>
            </Tooltip>
            <ToggleButtonGroup size="small" exclusive value={i18n.language} onChange={(_, v) => v && setLang(v)}>
              <ToggleButton value="sw" sx={{ px: 1.2, py: 0.3, minHeight: 36 }}>SW</ToggleButton>
              <ToggleButton value="en" sx={{ px: 1.2, py: 0.3, minHeight: 36 }}>EN</ToggleButton>
            </ToggleButtonGroup>
            {eventId && !inAdmin && <NotificationsBell key={eventId} />}
            <ProfileMenu eventId={inAdmin ? undefined : eventId} />
          </Toolbar>
        </AppBar>
        <Box component="main" sx={{ p: { xs: 2, md: 4 }, maxWidth: 1280, '@media print': { p: 0, maxWidth: 'none' } }}>
          {event && !inAdmin && <ArchiveBanner event={event} />}
          <Outlet />
        </Box>
      </Box>
      <Palette open={palette} onClose={() => setPalette(false)} eventId={admin ? undefined : eventId} sections={adminSections} admin={admin} />
    </Box>
  );
}

interface PaletteRow { key: string; label: string; hint?: string; icon: ReactNode; go: string; hay: string }

/** Ctrl/⌘+K: places to go, things to create, and live contributor results. Enter runs the highlighted row. */
function Palette({ open, onClose, eventId, sections, admin }: { open: boolean; onClose(): void; eventId?: string; sections: ReturnType<typeof sectionsFor>; admin: boolean }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const scope = open && eventId ? eventId : undefined;
  const { rows: contacts } = useCollection('contacts', scope);
  const { rows: budget } = useCollection('budgetItems', scope);
  const { rows: meetings } = useCollection('meetings', scope);
  // Outside an event: search the person's events by name.
  const { rows: events } = useCollection('events', open && !eventId ? null : undefined);
  useEffect(() => { if (open) { setQ(''); setHi(0); } }, [open]);

  const rows = useMemo<PaletteRow[]>(() => {
    const out: PaletteRow[] = [];
    if (eventId) {
      for (const n of EVENT_NAV) out.push({ key: `p-${n.path}`, label: t(n.labelKey), hint: t('ui.go'), icon: n.icon, go: `/e/${eventId}/${n.path}`, hay: haystack([t(n.labelKey), n.path, t(`ui.groups.${n.group}`)]) });
      for (const p of SETTINGS_PAGES) {
        const label = `${t('nav.settings')} · ${t(`settings.tabs.${p.id}`)}`;
        out.push({ key: `s-${p.id}`, label, hint: t('ui.go'), icon: p.icon, go: `/e/${eventId}/settings/${p.id}`, hay: haystack([label, p.id]) });
      }
      for (const n of EVENT_NAV.filter((x) => x.creates)) {
        const label = t(`ui.new.${n.creates}`).replace(/^\+\s*/, '');
        out.push({ key: `n-${n.path}`, label, hint: t('ui.create'), icon: <AddIcon />, go: `/e/${eventId}/${n.path}?new=1`, hay: haystack([label, t(n.labelKey)]) });
      }
    }
    if (!admin) out.push({ key: 'events', label: t('nav.events'), hint: t('ui.go'), icon: <EventOutlined />, go: '/events', hay: haystack([t('nav.events')]) });
    // On the customer address with a separate admin address, admin pages open there (/admin/* redirects).
    for (const s of sections) {
      const label = `${t('nav.admin')} · ${t(`admin.${s.labelKey}`)}`;
      out.push({ key: `a-${s.id}`, label, hint: t('ui.go'), icon: <AdminPanelSettingsOutlined />, go: adminPath(s.id), hay: haystack([label, s.id]) });
    }
    // Super admin → Users: the one search opens the list filtered by what was typed.
    if (admin && q.trim() && sections.some((s) => s.id === 'users')) {
      const label = t('admin.users.searchFor', { q: q.trim() });
      out.push({ key: 'u-q', label, hint: t('ui.go'), icon: <PeopleOutlined />, go: `${adminPath('users')}?q=${encodeURIComponent(q.trim())}`, hay: haystack([q]) });
    }
    if (eventId && q.trim()) {
      for (const c of contacts) {
        const hay = haystack([c.name, c.phone]);
        if (!matches(q, hay)) continue;
        const qn = encodeURIComponent(c.name);
        out.push({ key: `c-${c.id}`, label: c.name, hint: formatPhone(c.phone), icon: <PersonOutline />, go: `/e/${eventId}/contacts?q=${qn}`, hay });
        out.push({ key: `cp-${c.id}`, label: `${c.name} · ${t('nav.pledges')}`, hint: t('ui.go'), icon: <HandshakeOutlined />, go: `/e/${eventId}/pledges?q=${qn}`, hay });
      }
      for (const b of budget) {
        const hay = haystack([b.description, b.vendor, b.vendorContact, b.vendorPhone, b.vendorLocation]);
        if (matches(q, hay)) out.push({ key: `b-${b.id}`, label: b.vendor ? `${b.description} · ${b.vendor}` : b.description, hint: t('nav.budget'), icon: <ReceiptLongOutlined />, go: `/e/${eventId}/budget?q=${encodeURIComponent(b.description)}`, hay });
      }
      for (const m of meetings) {
        const hay = haystack([m.title]);
        if (matches(q, hay)) out.push({ key: `m-${m.id}`, label: m.title, hint: t('nav.meetings'), icon: <EventNoteOutlined />, go: `/e/${eventId}/meetings?open=${m.id}`, hay });
      }
    }
    if (!eventId && q.trim()) {
      for (const e of events) {
        const hay = haystack([e.name]);
        if (matches(q, hay)) out.push({ key: `e-${e.id}`, label: e.name, hint: t('ui.go'), icon: <EventOutlined />, go: admin ? `${adminPath('events')}?q=${encodeURIComponent(e.name)}` : `/e/${e.id}`, hay });
      }
    }
    return out.filter((r) => matches(q, r.hay)).slice(0, 30);
  }, [eventId, sections, admin, contacts, budget, meetings, events, q, t]);

  const run = (r?: PaletteRow) => { if (!r) return; onClose(); nav(r.go); };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" sx={{ '& .MuiDialog-container': { alignItems: { sm: 'flex-start' } }, '& .MuiDialog-paper': { mt: { sm: '12vh' } } }}>
      <Box sx={{ p: 1.5 }}>
        <TextField autoFocus placeholder={t('ui.searchPalette')} value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(rows.length - 1, h + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
            if (e.key === 'Enter') { e.preventDefault(); run(rows[hi]); }
          }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-controls': 'pledges-palette', 'aria-activedescendant': rows[hi] ? `pal-${rows[hi].key}` : undefined } }} />
      </Box>
      <List id="pledges-palette" role="listbox" dense sx={{ maxHeight: '55vh', overflowY: 'auto', pt: 0 }}>
        {rows.map((r, i) => (
          <ListItemButton id={`pal-${r.key}`} role="option" aria-selected={i === hi} key={r.key} selected={i === hi} onMouseEnter={() => setHi(i)} onClick={() => run(r)} sx={{ minHeight: 44 }}>
            <ListItemIcon sx={{ minWidth: 34 }}>{r.icon}</ListItemIcon>
            <ListItemText primary={r.label} />
            {r.hint && <Typography variant="caption" color="text.secondary">{r.hint}</Typography>}
          </ListItemButton>
        ))}
        {!rows.length && <Typography variant="body2" color="text.secondary" sx={{ p: 2, textAlign: 'center' }}>{t('ui.noResults')}</Typography>}
      </List>
    </Dialog>
  );
}
