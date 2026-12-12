-- One committee member can hold several roles (e.g. Treasurer and Secretary), including roles the
-- event made up itself ("Decorations", "Transport"). `role` stays the main built-in one (used by
-- the owner checks); `roles` lists all of them. Custom roles live on the event as
-- [{ id: 'c_…', name, can }] and members refer to them by id.
alter table public.events add column custom_roles jsonb not null default '[]'::jsonb
  check (jsonb_typeof(custom_roles) = 'array');
alter table public.members add column roles text[] not null default '{}'
  check (array_to_string(roles, ',') ~ '^((owner|chairperson|treasurer|secretary|member|c_[a-z0-9]{1,24})(,|$))*$');
update public.members set roles = array[role] where roles = '{}';
