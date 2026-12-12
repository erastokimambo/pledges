-- Event theme: agreed colours, dress code and style. { name, colors: [{ name, hex }], dressCode, notes }
alter table public.events
  add column if not exists theme jsonb not null default '{}'::jsonb check (jsonb_typeof(theme) = 'object');
