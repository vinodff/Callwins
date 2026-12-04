create table public.taalpost_requests (
  id uuid primary key,
  kind text not null check (kind in ('partner','contact')),
  fields jsonb not null check (jsonb_typeof(fields) = 'object'),
  created_at timestamptz not null default now()
);
alter table public.taalpost_requests enable row level security;
revoke all on public.taalpost_requests from anon, authenticated;
grant insert,select on public.taalpost_requests to service_role;
create index taalpost_requests_date on public.taalpost_requests(created_at);

create or replace function public.taalpost_submit_request(request_id uuid, request_kind text, request_fields jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  existing public.taalpost_requests%rowtype;
  total bigint;
  matching bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(190507243);
  select * into existing from public.taalpost_requests where id = request_id;
  if found then
    if existing.kind = request_kind and existing.fields = request_fields then return 'existing'; end if;
    return 'conflict';
  end if;
  select count(*), count(*) filter (where fields ->> 'email' = request_fields ->> 'email')
    into total, matching from public.taalpost_requests
    where created_at >= now() - interval '10 minutes';
  if total >= 100 or matching >= 5 then return 'limited'; end if;
  insert into public.taalpost_requests(id, kind, fields) values(request_id, request_kind, request_fields);
  return 'saved';
end;
$$;
revoke all on function public.taalpost_submit_request(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.taalpost_submit_request(uuid,text,jsonb) to service_role;
