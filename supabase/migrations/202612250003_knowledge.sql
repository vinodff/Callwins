-- Private owner+agent sources and review history. Writes use revision preconditions.
create table public.callwins_knowledge (
  owner uuid not null references public.workspaces(owner) on delete cascade,
  agent text not null check (agent ~ '^[a-zA-Z0-9_-]{1,96}$'),
  revision bigint not null check (revision > 0),
  data jsonb not null check (jsonb_typeof(data) = 'object' and data ? 'revision'
    and jsonb_typeof(data->'revision') = 'number' and data->>'revision' = revision::text),
  next_sync timestamptz,
  primary key (owner,agent)
);
create index callwins_knowledge_due on public.callwins_knowledge(next_sync) where next_sync is not null;
alter table public.callwins_knowledge enable row level security;
revoke all on public.callwins_knowledge from public,anon,authenticated,service_role;
grant select,insert,update on public.callwins_knowledge to service_role;
