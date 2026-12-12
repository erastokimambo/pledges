// The one list of event pages: the side menu, the ⌘K palette and the "+ New" shortcuts all read it.
// Who may open what is enforced on the server (Supabase row-level security on the event); every member of an
// event can open every page here, so the menu shows them all. Super admin pages show only to super admins,
// and the /admin routes and the admin Edge Function check the same flag.
import type { ReactNode } from 'react';
import SpaceDashboardOutlined from '@mui/icons-material/SpaceDashboardOutlined';
import PeopleOutline from '@mui/icons-material/PeopleOutlined';
import HandshakeOutlined from '@mui/icons-material/HandshakeOutlined';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import QrCode2 from '@mui/icons-material/QrCode2';
import VolunteerActivismOutlined from '@mui/icons-material/VolunteerActivismOutlined';
import HowToRegOutlined from '@mui/icons-material/HowToRegOutlined';
import SmsOutlined from '@mui/icons-material/SmsOutlined';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import EventNoteOutlined from '@mui/icons-material/EventNoteOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import PaletteOutlined from '@mui/icons-material/PaletteOutlined';
import ScheduleSendOutlined from '@mui/icons-material/ScheduleSendOutlined';
import VideocamOutlined from '@mui/icons-material/VideocamOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import FolderZipOutlined from '@mui/icons-material/FolderZipOutlined';
import CreditCardOutlined from '@mui/icons-material/CreditCardOutlined';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import type { NewWhat } from './actions';

export type NavGroup = 'overview' | 'money' | 'people' | 'eventDay' | 'billing' | 'settings';

export interface NavItem {
  path: string; // under /e/:eventId/
  labelKey: string;
  icon: ReactNode;
  group: NavGroup;
  /** Pages with a "+ New" dialog that opens from ?new=1. */
  creates?: NewWhat;
}

/** Event settings pages, each at /e/:id/settings/<id>. Add new settings here; the side menu, ⌘K and routes follow. */
export const SETTINGS_PAGES = [
  { id: 'details', group: 'event', icon: <InfoOutlined /> },
  { id: 'theme', group: 'event', icon: <PaletteOutlined /> },
  { id: 'video', group: 'event', icon: <VideocamOutlined /> },
  { id: 'auto', group: 'messages', icon: <ScheduleSendOutlined /> },
  { id: 'audit', group: 'records', icon: <HistoryOutlined /> },
  { id: 'data', group: 'records', icon: <FolderZipOutlined /> },
] as const;
export const SETTINGS_GROUPS = ['event', 'messages', 'records'] as const;
export type SettingsPageId = (typeof SETTINGS_PAGES)[number]['id'];

export const NAV_GROUPS: NavGroup[] = ['overview', 'money', 'people', 'eventDay', 'billing', 'settings'];

export const EVENT_NAV: NavItem[] = [
  { path: '', labelKey: 'nav.dashboard', icon: <SpaceDashboardOutlined />, group: 'overview' },
  { path: 'pledges', labelKey: 'nav.pledges', icon: <HandshakeOutlined />, group: 'money', creates: 'pledge' },
  { path: 'payments', labelKey: 'nav.payments', icon: <PaymentsOutlined />, group: 'money', creates: 'payment' },
  { path: 'budget', labelKey: 'nav.budget', icon: <ReceiptLongOutlined />, group: 'money', creates: 'budgetItem' },
  { path: 'contacts', labelKey: 'nav.contacts', icon: <PeopleOutline />, group: 'people', creates: 'contact' },
  { path: 'committee', labelKey: 'nav.committee', icon: <GroupsOutlined />, group: 'people', creates: 'member' },
  { path: 'meetings', labelKey: 'nav.meetings', icon: <EventNoteOutlined />, group: 'people', creates: 'meeting' },
  { path: 'messages', labelKey: 'nav.messages', icon: <SmsOutlined />, group: 'eventDay' },
  { path: 'cards', labelKey: 'nav.cards', icon: <QrCode2 />, group: 'eventDay' },
  { path: 'checkin', labelKey: 'nav.checkin', icon: <HowToRegOutlined />, group: 'eventDay' },
  { path: 'thanks', labelKey: 'nav.thanks', icon: <VolunteerActivismOutlined />, group: 'eventDay' },
  // Plan, rates and where SMS/WhatsApp went.
  { path: 'billing', labelKey: 'nav.billing', icon: <CreditCardOutlined />, group: 'billing' },
  // One Settings item; its pages are a sub menu inside the Settings page (SETTINGS_PAGES).
  { path: 'settings', labelKey: 'nav.settings', icon: <SettingsOutlined />, group: 'settings' },
];

/** Remembered on this device: which menu groups are folded, and whether the menu is an icon rail. */
export const prefs = {
  get<T>(key: string, fallback: T): T {
    try { const v = localStorage.getItem(`pledges-ui-${key}`); return v == null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
  },
  set(key: string, v: unknown) {
    try { localStorage.setItem(`pledges-ui-${key}`, JSON.stringify(v)); } catch { /* private mode */ }
  },
};
