-- One bounded media restart on an existing call, independent of staff handoffs.
alter table public.callwins_voice_jobs add column if not exists media_restart text
  check (media_restart in ('requested', 'issued', 'declined'));
