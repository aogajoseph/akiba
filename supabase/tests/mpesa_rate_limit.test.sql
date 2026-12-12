\set ON_ERROR_STOP on
begin;

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values (
  '00000000-0000-0000-0000-000000009950',
  'authenticated',
  'authenticated',
  'mpesa-rate-limit@akiba.test',
  '',
  now(),
  now(),
  now()
)
on conflict (id) do nothing;

select set_config(
  'request.jwt.claims',
  '{"role":"service_role","sub":"00000000-0000-0000-0000-000000009950"}',
  true
);

do $test$
declare
  attempt integer;
begin
  for attempt in 1..5 loop
    if public.akiba_claim_mpesa_collection_rate_limit(
      '00000000-0000-0000-0000-000000009950'
    ) is distinct from true then
      raise exception 'M-Pesa rate limit rejected an allowed request %', attempt;
    end if;
  end loop;

  if public.akiba_claim_mpesa_collection_rate_limit(
    '00000000-0000-0000-0000-000000009950'
  ) is distinct from false then
    raise exception 'M-Pesa rate limit allowed a sixth request in the 10-minute window';
  end if;

  if public.akiba_claim_mpesa_collection_rate_limit(
    '00000000-0000-0000-0000-000000009950'
  ) is distinct from false then
    raise exception 'M-Pesa rate limit allowed requests after the threshold was reached';
  end if;

  update public.akiba_mpesa_collection_rate_limits
  set window_started_at = clock_timestamp() - interval '11 minutes'
  where user_id = '00000000-0000-0000-0000-000000009950';

  if public.akiba_claim_mpesa_collection_rate_limit(
    '00000000-0000-0000-0000-000000009950'
  ) is distinct from true then
    raise exception 'M-Pesa rate limit did not reset after the 10-minute window';
  end if;
end;
$test$;

do $test$
begin
  if has_function_privilege('anon', 'public.akiba_claim_mpesa_collection_rate_limit(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.akiba_claim_mpesa_collection_rate_limit(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.akiba_claim_mpesa_collection_rate_limit(uuid)', 'EXECUTE') then
    raise exception 'M-Pesa rate-limit RPC grants are not service-role-only';
  end if;

  if not (
    select c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'akiba_mpesa_collection_rate_limits'
  ) then
    raise exception 'M-Pesa rate-limit table must have RLS enabled';
  end if;
end;
$test$;

rollback;
