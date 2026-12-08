-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/backend-rls.sql in an empty disposable PostgreSQL database.
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
\ir ../supabase/migrations/202612040001_workspace.sql
\ir ../supabase/migrations/202612040002_requests.sql
\ir ../supabase/migrations/202612040003_campaign_worker.sql
\ir ../supabase/migrations/202612080001_inbound_calls.sql
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
insert into public.workspaces(owner,secret_hash,data)
  select auth.uid(),repeat('a',64),jsonb_build_object('profile',jsonb_build_object('id',auth.uid()),
    'agents','[]'::jsonb,'contacts','[]'::jsonb,'calls','[]'::jsonb,'campaigns','[]'::jsonb,'leadSecret',repeat('b',64));
do $$ begin if (select count(*) from public.workspaces) <> 1 then raise exception 'Owner cannot read workspace'; end if; end $$;
update public.workspaces set revision=revision+1;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$ begin if (select count(*) from public.workspaces) <> 0 then raise exception 'Foreign workspace exposed'; end if; end $$;
update public.workspaces set revision=revision+1;
do $$ begin
  begin
    insert into public.workspaces(owner,secret_hash,data)
      values ('00000000-0000-0000-0000-000000000001',repeat('c',64),'{}');
    raise exception 'Foreign insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  if (select revision from public.workspaces limit 1) <> 1 then raise exception 'Concurrent write isolation failed'; end if;
  if has_table_privilege('anon','public.workspaces','select') then raise exception 'Anonymous select privilege'; end if;
end $$;
update public.workspaces set data=jsonb_set(data,'{campaigns}','[{"status":"running"}]');
set role service_role;
insert into public.callswins_inbound_calls(call_key,owner,destination)
  values (repeat('a',64),'00000000-0000-0000-0000-000000000001','+12025550111');
do $$ begin
  if (select count(*) from public.callswins_inbound_calls) <> 1 then raise exception 'Missing carrier receipt'; end if;
  if has_table_privilege('anon','public.callswins_inbound_calls','SELECT')
    or has_table_privilege('authenticated','public.callswins_inbound_calls','INSERT')
    or has_table_privilege('authenticated','public.callswins_inbound_calls','SELECT')
    or has_table_privilege('service_role','public.callswins_inbound_calls','UPDATE') then
    raise exception 'Carrier receipt privileges are too broad'; end if;
  begin
    insert into public.callswins_inbound_calls(call_key,owner,destination)
      values (repeat('a',64),'00000000-0000-0000-0000-000000000002','+12025550112');
    raise exception 'Carrier call was bound twice';
  exception when unique_violation then null;
  end;
end $$;
do $$ declare outcome text; counter integer; begin
  select taalpost_submit_request('00000000-0000-0000-0000-000000000001','contact','{"email":"fixture@example.invalid"}') into outcome;
  if outcome<>'saved' then raise exception 'Submission failed'; end if;
  select taalpost_submit_request('00000000-0000-0000-0000-000000000001','contact','{"email":"fixture@example.invalid"}') into outcome;
  if outcome<>'existing' then raise exception 'Duplicated submission'; end if;
  select taalpost_submit_request('00000000-0000-0000-0000-000000000001','partner','{"email":"fixture@example.invalid"}') into outcome;
  if outcome<>'conflict' then raise exception 'Idempotency conflict missing'; end if;
  for counter in 2..5 loop
    perform taalpost_submit_request(gen_random_uuid(),'contact','{"email":"fixture@example.invalid"}');
  end loop;
  select taalpost_submit_request(gen_random_uuid(),'contact','{"email":"fixture@example.invalid"}') into outcome;
  if outcome<>'limited' then raise exception 'Per-address limit missing'; end if;
  if (select count(*) from taalpost_running_workspaces(0))<>1 then raise exception 'Running campaigns undiscoverable'; end if;
  if (select count(*) from taalpost_running_workspaces(1))<>0 then raise exception 'Pagination failed'; end if;
end $$;
reset role;
do $$ begin
  if has_function_privilege('anon','taalpost_submit_request(uuid,text,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','taalpost_submit_request(uuid,text,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','taalpost_running_workspaces(integer)','EXECUTE')
    or has_function_privilege('anon','taalpost_running_workspaces(integer)','EXECUTE') then
    raise exception 'Server-only RPC is exposed';
  end if;
end $$;
rollback;
