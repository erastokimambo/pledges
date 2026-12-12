// The Super admin area is split into these pages; each is an item under "Super admin" in the side menu.
// Labels: admin.<labelKey> in i18n.ts. `roles`: platform roles that see the page (owners and super admins see all).
// The database and the admin Edge Function are what actually enforce access; this only decides what shows.
export type PlatformRole = 'super_admin' | 'support' | 'finance';

export const ADMIN_SECTIONS = [
  { id: 'events', labelKey: 'allEvents', roles: ['support', 'finance'] },
  { id: 'users', labelKey: 'users.title', roles: ['support'] },
  { id: 'orders', labelKey: 'orders', roles: ['finance'] },
  { id: 'vendors', labelKey: 'vendors', roles: ['support'] },
  { id: 'prices', labelKey: 'prices', roles: [] },
  { id: 'setup', labelKey: 'setup.title', roles: [] },
  { id: 'keys', labelKey: 'keys', roles: [] },
  { id: 'errors', labelKey: 'errors.title', roles: ['support'] },
] as const satisfies readonly { id: string; labelKey: string; roles: readonly PlatformRole[] }[];
export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]['id'];

type Staff = { superAdmin?: boolean; platformRoles?: string[] } | null | undefined;

/** Anyone who sees the Super admin area: super admins, support and finance staff. */
export const isStaff = (u: Staff) => !!u && (!!u.superAdmin || (u.platformRoles ?? []).length > 0);

/** The admin pages this person may open, in menu order. */
export function sectionsFor(u: Staff) {
  if (!u) return [];
  if (u.superAdmin) return [...ADMIN_SECTIONS];
  const mine = u.platformRoles ?? [];
  return ADMIN_SECTIONS.filter((s) => (s.roles as readonly string[]).some((r) => mine.includes(r)));
}
