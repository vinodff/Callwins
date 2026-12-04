-- Each account owns an isolated workspace. A revision guards concurrent edits to its call queue.
create table public.workspaces (
  owner uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0 check (revision >= 0),
  data jsonb not null,
  secret_hash text not null unique check (secret_hash ~ '^[0-9a-f]{64}$'),
  constraint workspace_owner_matches check ((data #>> '{profile,id}') is not null and (data #>> '{profile,id}') = owner::text),
  constraint workspace_arrays check (
    jsonb_typeof(data -> 'agents') = 'array' and
    jsonb_typeof(data -> 'contacts') = 'array' and
    jsonb_typeof(data -> 'campaigns') = 'array' and
    jsonb_typeof(data -> 'calls') = 'array' and
    data ?& array['agents','contacts','campaigns','calls','leadSecret']
  )
);
alter table public.workspaces enable row level security;
revoke all privileges on table public.workspaces from public, anon, authenticated;
grant select, insert, update on table public.workspaces to authenticated;
grant select, insert, update on table public.workspaces to service_role;
create policy workspace_read on public.workspaces for select to authenticated using (owner = (select auth.uid()));
create policy workspace_create on public.workspaces for insert to authenticated with check (owner = (select auth.uid()));
create policy workspace_change on public.workspaces for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
