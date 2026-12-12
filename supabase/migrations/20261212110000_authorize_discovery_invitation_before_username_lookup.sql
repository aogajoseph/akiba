begin;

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
  group_status text;
  target_user_id uuid;
  invitation_id uuid;
  group_name text;
begin
  if actor_id is null then raise exception 'Authentication is required'; end if;
  if p_group_id is null
     or normalized_username !~ '^[a-z][a-z0-9_]{2,19}$'
     or p_token_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_expires_at is null
     or p_expires_at <= now()
     or p_expires_at > now() + interval '30 days' then
    raise exception 'Invalid group invitation details';
  end if;

  -- Authorize access to this group before looking up the requested username.
  -- Otherwise authenticated non-members can use this wrapper to probe whether
  -- arbitrary usernames correspond to Akiba accounts.
  select status into group_status
  from public.akiba_groups
  where id = p_group_id
  for update;
  if not found then raise exception 'Group not found'; end if;
  if group_status <> 'active' then
    raise exception 'This group is deactivated and cannot accept invitations';
  end if;
  if not exists (
    select 1 from public.akiba_group_memberships
    where group_id = p_group_id
      and user_id = actor_id
      and status = 'active'
  ) then
    raise exception 'Only active group members can invite people';
  end if;

  select user_id into target_user_id
  from public.akiba_profiles
  where username = normalized_username;
  if target_user_id is null then
    raise exception 'No Akiba account was found for that username';
  end if;
  if target_user_id = actor_id then
    raise exception 'You cannot invite yourself';
  end if;

  invitation_id := public.akiba_create_group_invitation(
    p_group_id, p_token_hash, p_expires_at, null, normalized_username
  );

  select name into group_name
  from public.akiba_groups
  where id = p_group_id;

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
