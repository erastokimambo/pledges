-- Video calls for committee meetings: each meeting can carry a Zoom / Google Meet link,
-- and each event keeps its default video settings (provider + the organiser's own room links).
alter table public.meetings add column video_url text not null default '';
alter table public.events add column video_settings jsonb not null default '{}'::jsonb
  check (jsonb_typeof(video_settings) = 'object');
