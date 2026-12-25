-- Paid work is isolated from editable workspace JSON and all practice campaigns.
create table public.callwins_campaigns (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.workspaces(owner) on delete cascade,
  revision bigint not null default 0,
  status text not null default 'draft' check (status in ('draft','running','paused','completed','cancelled')),
  created timestamptz not null default now(),
  next_run timestamptz,
  data jsonb not null
);
create index callwins_campaign_owner on public.callwins_campaigns(owner,created desc);
create index callwins_campaign_due on public.callwins_campaigns(next_run) where next_run is not null;
alter table public.callwins_campaigns enable row level security;
revoke all on public.callwins_campaigns from public,anon,authenticated,service_role;
grant select,insert,update on public.callwins_campaigns to service_role;

-- Each clock tick has a short-lived, single-use credential. No long-lived
-- project secret is stored in cron, database logs or HTTP query strings.
create table public.callwins_campaign_ticks (
  id uuid primary key default gen_random_uuid(),
  created timestamptz not null default now()
);
alter table public.callwins_campaign_ticks enable row level security;
revoke all on public.callwins_campaign_ticks from public,anon,authenticated,service_role;

create function public.callwins_claim_tick(ticket uuid) returns boolean
language sql security definer set search_path = '' as $$
  with claimed as (
    delete from public.callwins_campaign_ticks
      where id=ticket and created>now()-interval '90 seconds' returning id
  ) select exists(select 1 from claimed);
$$;
revoke all on function public.callwins_claim_tick(uuid) from public,anon,authenticated;
grant execute on function public.callwins_claim_tick(uuid) to service_role;
