-- Carrier state must be shared by the web request, the audio stream and callbacks.
-- Browser clients never read this table, including the owner of the workspace.
create table public.callwins_voice_jobs (
  id uuid primary key,
  request_key uuid not null unique,
  revision bigint not null default 0,
  fingerprint text not null,
  input text not null,
  status text not null check (status in ('queued','ringing','connected','completed','failed','no-answer','busy')),
  duration integer not null default 0 check (duration >= 0),
  transcript text not null default '[]',
  summary text not null default '',
  created bigint not null,
  connected bigint,
  carrier uuid unique,
  media_claimed boolean not null default false,
  review jsonb,
  charge jsonb
);
alter table public.callwins_voice_jobs enable row level security;
revoke all on public.callwins_voice_jobs from public, anon, authenticated, service_role;
grant select, insert, update on public.callwins_voice_jobs to service_role;

-- One purchased channel. A concurrent request on any instance must wait.
create unique index callwins_single_active_channel on public.callwins_voice_jobs ((1))
  where status in ('queued','ringing','connected');
