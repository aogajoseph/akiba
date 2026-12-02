begin;

alter table public.akiba_groups
  add column if not exists is_discoverable boolean not null default false;

comment on column public.akiba_groups.is_discoverable is
  'When true, the active group may appear in authenticated Akiba discovery and expose a limited public preview. Membership and financial data remain private.';

create index if not exists akiba_groups_discovery_active_idx
  on public.akiba_groups (lower(name), created_at desc)
  where is_discoverable = true and status = 'active' and deleted_at is null;

create or replace function public.akiba_set_group_discoverability(
  p_group_id uuid,
  p_enabled boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then raise exception 'Authentication is required'; end if;
  if p_group_id is null or p_enabled is null then raise exception 'Invalid discovery setting'; end if;

  update public.akiba_groups
  set is_discoverable = p_enabled, updated_at = now()
  where id = p_group_id
    and created_by = actor_id
    and status = 'active'
    and deleted_at is null;

  if not found then
    raise exception 'Only the Group Creator can change discovery for an active group';
  end if;
  return p_enabled;
end;
$function$;

revoke all on function public.akiba_set_group_discoverability(uuid, boolean) from public, anon;
grant execute on function public.akiba_set_group_discoverability(uuid, boolean) to authenticated;

create or replace function public.akiba_search_discovery(
  p_query text,
  p_limit integer default 6
)
returns table (
  result_type text,
  result_id uuid,
  username text,
  display_name text,
  avatar_path text,
  bio text,
  group_name text,
  group_description text,
  group_purpose text,
  group_type text,
  group_image_path text,
  creator_username text,
  creator_display_name text,
  creator_avatar_path text,
  member_count bigint,
  join_status text,
  sort_rank integer
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  viewer_id uuid := auth.uid();
  q text := lower(btrim(coalesce(p_query, '')));
  result_limit integer := least(greatest(coalesce(p_limit, 6), 1), 8);
begin
  if viewer_id is null then raise exception 'Authentication is required'; end if;
  if length(q) < 2 or length(q) > 80 then return; end if;

  return query
  with people as (
    select
      'person'::text as result_type,
      null::uuid as result_id,
      p.username,
      p.display_name,
      p.avatar_path,
      p.bio,
      null::text as group_name,
      null::text as group_description,
      null::text as group_purpose,
      null::text as group_type,
      null::text as group_image_path,
      null::text as creator_username,
      null::text as creator_display_name,
      null::text as creator_avatar_path,
      null::bigint as member_count,
      null::text as join_status,
      case
        when lower(p.username) = q then 0
        when position(q in lower(p.username)) = 1 then 1
        when position(q in lower(p.display_name)) = 1 then 2
        else 3
      end as sort_rank
    from public.akiba_profiles p
    where p.user_id <> viewer_id
      and p.display_name is not null
      and (
        position(q in lower(p.username)) > 0
        or position(q in lower(p.display_name)) > 0
      )
    order by sort_rank, p.username
    limit result_limit
  ),
  groups as (
    select
      'group'::text as result_type,
      g.id as result_id,
      null::text as username,
      null::text as display_name,
      null::text as avatar_path,
      null::text as bio,
      g.name as group_name,
      nullif(btrim(g.description), '') as group_description,
      g.purpose as group_purpose,
      g.group_type,
      g.group_image_path,
      creator.username as creator_username,
      creator.display_name as creator_display_name,
      creator.avatar_path as creator_avatar_path,
      (
        select count(*)::bigint
        from public.akiba_group_memberships gm
        where gm.group_id = g.id and gm.status = 'active'
      ) as member_count,
      case when exists (
        select 1 from public.akiba_group_join_requests jr
        where jr.group_id = g.id and jr.user_id = viewer_id and jr.status = 'pending'
      ) then 'pending'::text else null::text end as join_status,
      case
        when lower(g.name) = q then 0
        when position(q in lower(g.name)) = 1 then 1
        else 2
      end as sort_rank
    from public.akiba_groups g
    join public.akiba_profiles creator on creator.user_id = g.created_by
    where g.is_discoverable = true
      and g.status = 'active'
      and g.deleted_at is null
      and (
        position(q in lower(g.name)) > 0
        or position(q in lower(coalesce(g.description, ''))) > 0
      )
      and not exists (
        select 1 from public.akiba_group_memberships mine
        where mine.group_id = g.id and mine.user_id = viewer_id and mine.status = 'active'
      )
    order by sort_rank, g.created_at desc
    limit result_limit
  )
  select * from people
  union all
  select * from groups
  order by 17, 1, 2;
end;
$function$;

revoke all on function public.akiba_search_discovery(text, integer) from public, anon;
grant execute on function public.akiba_search_discovery(text, integer) to authenticated;

create or replace function public.akiba_get_public_group_preview(p_group_id uuid)
returns table (
  group_id uuid,
  group_name text,
  group_description text,
  group_purpose text,
  group_type text,
  group_image_path text,
  created_at timestamptz,
  creator_username text,
  creator_display_name text,
  creator_avatar_path text,
  member_count bigint,
  join_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  viewer_id uuid := auth.uid();
begin
  if viewer_id is null then raise exception 'Authentication is required'; end if;
  if p_group_id is null then return; end if;

  return query
  select
    g.id, g.name, nullif(btrim(g.description), ''), g.purpose, g.group_type,
    g.group_image_path, g.created_at,
    creator.username, creator.display_name, creator.avatar_path,
    (select count(*)::bigint from public.akiba_group_memberships gm
      where gm.group_id = g.id and gm.status = 'active'),
    case
      when exists (select 1 from public.akiba_group_memberships m
        where m.group_id = g.id and m.user_id = viewer_id and m.status = 'active')
        then 'member'::text
      when exists (select 1 from public.akiba_group_join_requests jr
        where jr.group_id = g.id and jr.user_id = viewer_id and jr.status = 'pending')
        then 'pending'::text
      else 'none'::text
    end
  from public.akiba_groups g
  join public.akiba_profiles creator on creator.user_id = g.created_by
  where g.id = p_group_id
    and g.is_discoverable = true
    and g.status = 'active'
    and g.deleted_at is null;
end;
$function$;

revoke all on function public.akiba_get_public_group_preview(uuid) from public, anon;
grant execute on function public.akiba_get_public_group_preview(uuid) to authenticated;

create or replace function public.akiba_request_public_group_join(p_group_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  group_row public.akiba_groups%rowtype;
  plan_row public.akiba_group_plan_entitlements%rowtype;
  existing_request_id uuid;
  request_id uuid;
  active_count integer;
begin
  if actor_id is null then raise exception 'Authentication is required'; end if;
  if p_group_id is null then raise exception 'Invalid group'; end if;
  if not exists (
    select 1 from public.akiba_profiles
    where user_id = actor_id and nullif(btrim(display_name), '') is not null
  ) then raise exception 'Complete your Akiba profile before requesting to join'; end if;

  select * into group_row from public.akiba_groups
  where id = p_group_id for update;
  if not found or group_row.status <> 'active' or group_row.deleted_at is not null
     or group_row.is_discoverable is not true then
    raise exception 'This public group is no longer accepting membership requests';
  end if;

  if exists (select 1 from public.akiba_group_blocks
    where group_id = p_group_id and user_id = actor_id) then
    raise exception 'You are blocked from joining this group';
  end if;
  if exists (select 1 from public.akiba_group_memberships
    where group_id = p_group_id and user_id = actor_id and status = 'active') then
    raise exception 'You are already a member of this group';
  end if;

  select * into plan_row from public.akiba_group_plan_entitlements
  where plan_code = group_row.group_plan_code and is_active = true;
  if not found then raise exception 'The group plan is unavailable'; end if;

  select count(*) into active_count from public.akiba_group_memberships
  where group_id = p_group_id and status = 'active';
  if active_count >= plan_row.max_members then raise exception 'Group capacity reached'; end if;

  select id into existing_request_id from public.akiba_group_join_requests
  where group_id = p_group_id and user_id = actor_id and status = 'pending'
  for update;
  if existing_request_id is not null then return existing_request_id; end if;

  insert into public.akiba_group_join_requests(group_id, user_id)
  values (p_group_id, actor_id) returning id into request_id;

  insert into public.akiba_group_activity(group_id, actor_id, event_type, summary)
  values (p_group_id, actor_id, 'membership_request_submitted',
    'A person requested to join the group.');

  insert into public.akiba_group_notifications
    (user_id, group_id, actor_id, source_event_id, event_type, title, body, href)
  values
    (group_row.created_by, p_group_id, actor_id, request_id,
     'membership_request_received', 'New membership request',
     'Someone requested to join your public group.',
     '/workspace/groups/' || p_group_id::text || '/membership')
  on conflict (user_id, source_event_id) do nothing;

  return request_id;
end;
$function$;

revoke all on function public.akiba_request_public_group_join(uuid) from public, anon;
grant execute on function public.akiba_request_public_group_join(uuid) to authenticated;

create or replace function public.akiba_create_discovery_group_invitation(
  p_group_id uuid,
  p_username text,
  p_token_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  normalized_username text := lower(btrim(coalesce(p_username, '')));
  target_user_id uuid;
  invitation_id uuid;
  group_name text;
begin
  if actor_id is null then raise exception 'Authentication is required'; end if;
  if p_group_id is null or normalized_username !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'Invalid group invitation details';
  end if;

  select user_id into target_user_id from public.akiba_profiles
  where username = normalized_username;
  if target_user_id is null then raise exception 'No Akiba account was found for that username'; end if;
  if target_user_id = actor_id then raise exception 'You cannot invite yourself'; end if;

  invitation_id := public.akiba_create_group_invitation(
    p_group_id, p_token_hash, p_expires_at, null, normalized_username
  );

  select name into group_name from public.akiba_groups where id = p_group_id;
  insert into public.akiba_group_notifications
    (user_id, group_id, actor_id, source_event_id, event_type, title, body, href)
  values
    (target_user_id, p_group_id, actor_id, invitation_id, 'invitation_received',
     'Group invitation', 'You have been invited to join ' || group_name || '.',
     '/workspace/invitations')
  on conflict (user_id, source_event_id) do nothing;

  return invitation_id;
end;
$function$;

revoke all on function public.akiba_create_discovery_group_invitation(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.akiba_create_discovery_group_invitation(uuid, text, text, timestamptz) to authenticated;

commit;
