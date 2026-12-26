-- Service role only. Existing RLS, revision CAS and single active customer
-- reservation continue to apply. A team leg belongs to that same reservation.
alter table public.callwins_voice_jobs add column if not exists handoff jsonb;
