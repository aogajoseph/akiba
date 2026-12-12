\set ON_ERROR_STOP on
begin;

do $test$
declare
  verification_rls boolean;
begin
  if to_regprocedure('public.post_mpesa_contribution(text,text,bigint,text,uuid,uuid)') is null then
    raise exception 'Dual-evidence M-Pesa posting RPC signature is missing';
  end if;

  if has_function_privilege('anon', 'public.post_mpesa_contribution(text,text,bigint,text,uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.post_mpesa_contribution(text,text,bigint,text,uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.post_mpesa_contribution(text,text,bigint,text,uuid,uuid)', 'EXECUTE') then
    raise exception 'M-Pesa posting RPC must be service-role-only';
  end if;

  if has_table_privilege('anon', 'public.akiba_provider_verifications', 'SELECT')
     or has_table_privilege('authenticated', 'public.akiba_provider_verifications', 'SELECT')
     or has_table_privilege('anon', 'public.akiba_provider_verifications', 'INSERT')
     or has_table_privilege('authenticated', 'public.akiba_provider_verifications', 'INSERT') then
    raise exception 'Provider verification evidence must not be directly accessible to anon or authenticated roles';
  end if;

  select c.relrowsecurity into verification_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'akiba_provider_verifications';

  if verification_rls is distinct from true then
    raise exception 'Provider verification evidence table must have RLS enabled';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'akiba_provider_events'
      and column_name = 'callback_authenticated_at'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'akiba_provider_events'
      and column_name = 'callback_auth_method'
  ) then
    raise exception 'Authenticated callback evidence columns are missing';
  end if;
end;
$test$;

rollback;
