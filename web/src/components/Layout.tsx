import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AppBar, Box, Collapse, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText, Toolbar, Typography, ToggleButton, ToggleButtonGroup, Button, Chip } from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import SpaceDashboardOutlined from '@mui/icons-material/SpaceDashboardOutlined';
import PeopleOutline from '@mui/icons-material/PeopleOutlined';
import HandshakeOutlined from '@mui/icons-material/HandshakeOutlined';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import QrCode2 from '@mui/icons-material/QrCode2';
import VolunteerActivismOutlined from '@mui/icons-material/VolunteerActivismOutlined';
import HowToRegOutlined from '@mui/icons-material/HowToRegOutlined';
import SmsOutlined from '@mui/icons-material/SmsOutlined';
import AssessmentOutlined from '@mui/icons-material/AssessmentOutlined';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import EventNoteOutlined from '@mui/icons-material/EventNoteOutlined';
import EventOutlined from '@mui/icons-material/EventOutlined';
import AdminPanelSettingsOutlined from '@mui/icons-material/AdminPanelSettingsOutlined';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { ADMIN_SECTIONS } from '../pages/adminSections';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { setLang } from '../i18n';
import { MODE } from '../data';
import { useCollection } from '../data/hooks';

const W = 232;

export function Layout() {
  const { t, i18n } = useTranslation();
  const { eventId } = useParams();
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const inAdmin = useLocation().pathname.startsWith('/admin');
  const [adminOpen, setAdminOpen] = useState(inAdmin);
  const { rows: events } = useCollection('events', eventId ?? undefined);
  const event = events[0];

  const items: [string, string, ReactNode][] = eventId
    ? [
        ['', t('nav.dashboard'), <SpaceDashboardOutlined />],
        ['contacts', t('nav.contacts'), <PeopleOutline />],
        ['pledges', t('nav.pledges'), <HandshakeOutlined />],
        ['payments', t('nav.payments'), <PaymentsOutlined />],
        ['budget', t('nav.budget'), <ReceiptLongOutlined />],
        ['cards', t('nav.cards'), <QrCode2 />],
        ['checkin', t('nav.checkin'), <HowToRegOutlined />],
        ['messages', t('nav.messages'), <SmsOutlined />],
        ['thanks', t('nav.thanks'), <VolunteerActivismOutlined />],
        ['reports', t('nav.reports'), <AssessmentOutlined />],
        ['committee', t('nav.committee'), <GroupsOutlined />],
        ['meetings', t('nav.meetings'), <EventNoteOutlined />],
      ]
    : [];

  const drawer = (
    <Box sx={{ width: W, display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar sx={{ px: 2.5 }}>
        <Typography variant="h6" sx={{ fontSize: 18 }}>{t('app')}</Typography>
      </Toolbar>
      {event && (
        <Box sx={{ px: 2.5, pb: 1.5 }}>
          <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10 }}>{t('layout.event')}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{event.name}</Typography>
        </Box>
      )}
      <List dense sx={{ px: 1 }}>
        {items.map(([to, label, icon]) => (
          <ListItemButton key={to} component={NavLink} to={`/e/${eventId}/${to}`} end={to === ''} onClick={() => setOpen(false)}
            sx={{ borderRadius: 1, mb: 0.25, '&.active': { bgcolor: '#eef2f7', '& .MuiListItemIcon-root, & .MuiTypography-root': { color: 'primary.main', fontWeight: 600 } } }}>
            <ListItemIcon sx={{ minWidth: 34 }}>{icon}</ListItemIcon>
            <ListItemText primary={label} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ flex: 1 }} />
      <List dense sx={{ px: 1, pb: 1 }}>
        <ListItemButton component={NavLink} to="/events" end sx={{ borderRadius: 1 }} onClick={() => setOpen(false)}>
          <ListItemIcon sx={{ minWidth: 34 }}><EventOutlined /></ListItemIcon><ListItemText primary={t('nav.events')} />
        </ListItemButton>
        {user?.superAdmin && (
          <>
            <ListItemButton sx={{ borderRadius: 1 }} onClick={() => setAdminOpen(!(adminOpen || inAdmin))} aria-expanded={adminOpen || inAdmin}>
              <ListItemIcon sx={{ minWidth: 34 }}><AdminPanelSettingsOutlined /></ListItemIcon><ListItemText primary={t('nav.admin')} />
              {adminOpen || inAdmin ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />}
            </ListItemButton>
            <Collapse in={adminOpen || inAdmin} unmountOnExit>
              <List dense disablePadding>
                {ADMIN_SECTIONS.map((s) => (
                  <ListItemButton key={s.id} component={NavLink} to={`/admin/${s.id}`} onClick={() => setOpen(false)}
                    sx={{ borderRadius: 1, pl: 6.25, mb: 0.25, '&.active': { bgcolor: '#eef2f7', '& .MuiTypography-root': { color: 'primary.main', fontWeight: 600 } } }}>
                    <ListItemText primary={t(`admin.${s.labelKey}`)} />
                  </ListItemButton>
                ))}
              </List>
            </Collapse>
          </>
        )}
      </List>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Drawer variant="permanent" sx={{ display: { xs: 'none', md: 'block' }, '& .MuiDrawer-paper': { width: W, borderRight: '1px solid', borderColor: 'divider' } }}>{drawer}</Drawer>
      <Drawer open={open} onClose={() => setOpen(false)} sx={{ display: { md: 'none' } }}>{drawer}</Drawer>
      <Box sx={{ flex: 1, ml: { md: `${W}px` }, minWidth: 0 }}>
        <AppBar position="sticky" sx={{ bgcolor: 'background.paper' }}>
          <Toolbar sx={{ gap: 1 }}>
            <IconButton sx={{ display: { md: 'none' } }} onClick={() => setOpen(true)} aria-label={t('layout.openMenu')}><MenuIcon /></IconButton>
            {MODE === 'demo' && <Chip label={t('layout.demo')} color="info" variant="outlined" />}
            <Box sx={{ flex: 1 }} />
            <ToggleButtonGroup size="small" exclusive value={i18n.language} onChange={(_, v) => v && setLang(v)}>
              <ToggleButton value="sw" sx={{ px: 1.2, py: 0.3 }}>SW</ToggleButton>
              <ToggleButton value="en" sx={{ px: 1.2, py: 0.3 }}>EN</ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="body2" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' } }}>{user?.name}</Typography>
            <Button size="small" onClick={async () => { await logout(); nav('/login'); }}>{t('common.signOut')}</Button>
          </Toolbar>
        </AppBar>
        <Box sx={{ p: { xs: 2, md: 4 }, maxWidth: 1280 }}>
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}
