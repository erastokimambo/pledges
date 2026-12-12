// The super admin area runs on its own address (admin.<domain>), separate from the customer app.
// Same build, same deploy: the app looks at the host name to decide which one to show.
//   - admin.<anything>             -> admin area only (admin.localhost:5173 works for local testing)
//   - any other host               -> customer app; Super admin links point at the admin address
// VITE_ADMIN_URL (e.g. https://admin.michango.co.tz) sets the admin address the customer app links to.
// Without it, on localhost the link goes to admin.localhost; elsewhere the admin pages stay at /admin.

export const IS_ADMIN_HOST = typeof location !== 'undefined' && location.hostname.startsWith('admin.');

const configured = (import.meta.env.VITE_ADMIN_URL as string | undefined)?.replace(/\/$/, '');

/** Base URL of the separate admin site, or null when admin pages are served at /admin on this host. */
export function adminBase(): string | null {
  if (IS_ADMIN_HOST) return null;
  if (configured) return configured;
  if (typeof location !== 'undefined' && location.hostname === 'localhost') return `${location.protocol}//admin.localhost${location.port ? `:${location.port}` : ''}`;
  return null;
}

/** Path of an admin section inside the router: /<section> on the admin host, /admin/<section> elsewhere. */
export const adminPath = (section = 'events') => (IS_ADMIN_HOST ? `/${section}` : `/admin/${section}`);

/** Where the customer app lives, for the "Open the app" link on the admin host. */
export function appBase(): string {
  if (typeof location === 'undefined') return '/';
  return `${location.protocol}//${location.host.replace(/^admin\./, '')}`;
}
