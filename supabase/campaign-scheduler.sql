-- Install once on the production project after deploying the tick endpoint.
-- Change the constant origin below for an independent deployment.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create or replace function public.callwins_wake_campaigns() returns void
language plpgsql set search_path = '' as $$
declare ticket uuid;
begin
  delete from public.callwins_campaign_ticks where created < now()-interval '90 seconds';
  if exists(select 1 from public.callwins_campaigns where next_run <= now()) then
    insert into public.callwins_campaign_ticks default values returning id into ticket;
    perform net.http_post(
      url := 'https://callwins.live/api/live/campaigns/tick',
      headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||ticket::text),
      body := '{}'::jsonb, timeout_milliseconds := 55000
    );
  end if;
end;
$$;
revoke all on function public.callwins_wake_campaigns() from public,anon,authenticated,service_role;
select cron.schedule('callwins-live-campaigns','15 seconds','select public.callwins_wake_campaigns()');
