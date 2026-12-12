// The Super admin area is split into these pages; each is an item under "Super admin" in the side menu.
// Labels: admin.<labelKey> in i18n.ts.
export const ADMIN_SECTIONS = [
  { id: 'events', labelKey: 'allEvents' },
  { id: 'orders', labelKey: 'orders' },
  { id: 'vendors', labelKey: 'vendors' },
  { id: 'prices', labelKey: 'prices' },
  { id: 'setup', labelKey: 'setup.title' },
  { id: 'keys', labelKey: 'keys' },
  { id: 'errors', labelKey: 'errors.title' },
] as const;
export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]['id'];
