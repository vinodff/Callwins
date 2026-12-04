create or replace function public.taalpost_running_workspaces(batch_offset integer)
returns table(owner uuid)
language sql stable set search_path = '' as $$
  select w.owner from public.workspaces as w
    where (w.data -> 'campaigns') @> '[{"status":"running"}]'::jsonb
    order by w.owner
    offset greatest(0,batch_offset) limit 1000;
$$;
create index workspaces_running_idx on public.workspaces(owner)
where (data -> 'campaigns') @> '[{"status":"running"}]'::jsonb;
revoke all on function public.taalpost_running_workspaces(integer) from public,anon,authenticated;
grant execute on function public.taalpost_running_workspaces(integer) to service_role;
