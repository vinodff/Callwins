-- Only the carrier ingress may pin a call to an assigned shop. Keep the key after
-- an account is deleted so delayed callbacks cannot move into a new workspace.
create table public.callswins_inbound_calls (
  call_key text primary key check (call_key ~ '^[0-9a-f]{64}$'),
  owner uuid references auth.users(id) on delete set null,
  destination text not null check (destination ~ '^[+][1-9][0-9]{7,14}$')
);
alter table public.callswins_inbound_calls enable row level security;
revoke all privileges on table public.callswins_inbound_calls from public, anon, authenticated, service_role;
grant select, insert on table public.callswins_inbound_calls to service_role;
