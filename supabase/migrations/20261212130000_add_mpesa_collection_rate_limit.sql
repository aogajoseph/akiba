begin;

create table if not exists public.akiba_mpesa_collection_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count between 1 and 6),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.akiba_mpesa_collection_rate_limits enable row level security;
revoke all on table public.akiba_mpesa_collection_rate_limits from public, anon, authenticated, service_role;

create or replace function public.akiba_claim_mpesa_collection_rate_limit(
  p_contributor_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  current_count integer;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role is required';
  end if;
  if p_contributor_id is null then
    raise exception 'A contributor is required';
  end if;

  insert into public.akiba_mpesa_collection_rate_limits as current_limit (
    user_id, window_started_at, request_count, updated_at
  )
  values (p_contributor_id, clock_timestamp(), 1, clock_timestamp())
  on conflict (user_id) do update
  set window_started_at = case
        when current_limit.window_started_at <= clock_timestamp() - interval '10 minutes'
          then clock_timestamp()
        else current_limit.window_started_at
      end,
      request_count = case
        when current_limit.window_started_at <= clock_timestamp() - interval '10 minutes'
          then 1
        else least(current_limit.request_count + 1, 6)
      end,
      updated_at = clock_timestamp()
  returning request_count into current_count;

  return current_count <= 5;
end;
$function$;

revoke all on function public.akiba_claim_mpesa_collection_rate_limit(uuid)
  from public, anon, authenticated;
grant execute on function public.akiba_claim_mpesa_collection_rate_limit(uuid)
  to service_role;

commit;
