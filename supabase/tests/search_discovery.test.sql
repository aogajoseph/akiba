\set ON_ERROR_STOP on
begin;

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000009901','authenticated','authenticated','discovery-creator@akiba.test','',now(),now(),now()),
  ('00000000-0000-0000-0000-000000009902','authenticated','authenticated','discovery-searcher@akiba.test','',now(),now(),now()),
  ('00000000-0000-0000-0000-000000009903','authenticated','authenticated','discovery-person@akiba.test','',now(),now(),now()),
  ('00000000-0000-0000-0000-000000009904','authenticated','authenticated','discovery-invitee@akiba.test','',now(),now(),now())
on conflict (id) do nothing;

insert into public.akiba_profiles (user_id, username, display_name, bio)
values
  ('00000000-0000-0000-0000-000000009901','discoverycreator','Discovery Creator','Group creator profile'),
  ('00000000-0000-0000-0000-000000009902','discoverysearcher','Discovery Searcher','Search test account'),
  ('00000000-0000-0000-0000-000000009903','discoverybuddy','Discovery Buddy','A person to find'),
  ('00000000-0000-0000-0000-000000009904','discoveryinvitee','Discovery Invitee','Invitation test account')
on conflict (user_id) do update set
  username = excluded.username,
  display_name = excluded.display_name,
  bio = excluded.bio;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000009901', true);
insert into public.akiba_groups (id, name, purpose, group_type, currency_code, created_by, is_discoverable)
values
  ('10000000-0000-0000-0000-000000009901','Discovery Study Public Group','goal','shared_savings','KES','00000000-0000-0000-0000-000000009901',true),
  ('10000000-0000-0000-0000-000000009902','Discovery Study Private Group','goal','shared_savings','KES','00000000-0000-0000-0000-000000009901',false);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000009902', true);

do $test$
declare
  result_count integer;
  public_preview_count integer;
  private_preview_count integer;
  request_id uuid;
  invitation_id uuid;
  message text;
begin
  select count(*) into result_count
  from public.akiba_search_discovery('discovery', 8)
  where result_type = 'person' and username = 'discoverybuddy';
  if result_count <> 1 then raise exception 'People discovery did not return the matching registered user'; end if;

  select count(*) into result_count
  from public.akiba_search_discovery('discovery study', 8)
  where result_type = 'group' and group_name = 'Discovery Study Public Group';
  if result_count <> 1 then raise exception 'Group discovery did not return the public group'; end if;

  select count(*) into result_count
  from public.akiba_search_discovery('discovery study', 8)
  where result_type = 'group' and group_name = 'Discovery Study Private Group';
  if result_count <> 0 then raise exception 'Group discovery exposed a private group'; end if;

  select count(*) into public_preview_count
  from public.akiba_get_public_group_preview('10000000-0000-0000-0000-000000009901');
  select count(*) into private_preview_count
  from public.akiba_get_public_group_preview('10000000-0000-0000-0000-000000009902');
  if public_preview_count <> 1 or private_preview_count <> 0 then
    raise exception 'Public preview visibility did not enforce discoverability';
  end if;

  begin
    perform public.akiba_create_discovery_group_invitation(
      '10000000-0000-0000-0000-000000009901',
      'nonexistentusername',
      repeat('a', 64),
      now() + interval '7 days'
    );
    raise exception 'A non-member unexpectedly created a discovery invitation';
  exception when others then
    get stacked diagnostics message = message_text;
    if message not like '%Only active group members can invite people%' then
      raise exception 'Non-member invitation attempt disclosed username existence or returned an unexpected error: %', message;
    end if;
  end;

  begin
    perform public.akiba_set_group_discoverability(
      '10000000-0000-0000-0000-000000009902', true
    );
    raise exception 'A non-Creator unexpectedly changed group discoverability';
  exception when others then
    get stacked diagnostics message = message_text;
    if message not like '%Only the Group Creator%' then raise; end if;
  end;

  request_id := public.akiba_request_public_group_join(
    '10000000-0000-0000-0000-000000009901'
  );
  if not exists (
    select 1 from public.akiba_group_join_requests
    where id = request_id and status = 'pending'
      and user_id = '00000000-0000-0000-0000-000000009902'
  ) then raise exception 'Public join request was not created'; end if;
  if exists (
    select 1 from public.akiba_group_memberships
    where group_id = '10000000-0000-0000-0000-000000009901'
      and user_id = '00000000-0000-0000-0000-000000009902'
      and status = 'active'
  ) then raise exception 'A public join request granted membership before approval'; end if;

  begin
    perform public.akiba_decide_group_join_request(request_id, 'approve');
    raise exception 'A non-Creator unexpectedly approved a join request';
  exception when others then
    get stacked diagnostics message = message_text;
    if message not like '%Only the Group Creator%' then raise; end if;
  end;
end;
$test$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000009901', true);
select public.akiba_decide_group_join_request(
  (select id from public.akiba_group_join_requests
   where group_id = '10000000-0000-0000-0000-000000009901'
     and user_id = '00000000-0000-0000-0000-000000009902'
     and status = 'pending'),
  'approve'
);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000009902', true);
select public.akiba_create_discovery_group_invitation(
  '10000000-0000-0000-0000-000000009901',
  'discoveryinvitee',
  repeat('f', 64),
  now() + interval '7 days'
);

do $test$
begin
  if not exists (
    select 1 from public.akiba_group_notifications
    where user_id = '00000000-0000-0000-0000-000000009904'
      and event_type = 'invitation_received'
      and href = '/workspace/invitations'
  ) then raise exception 'Username invitation did not create an in-app notification'; end if;
end;
$test$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000009904', true);
select public.akiba_accept_group_invitation_by_id(
  (select id from public.akiba_group_invitations
   where group_id = '10000000-0000-0000-0000-000000009901'
     and intended_user_id = '00000000-0000-0000-0000-000000009904'
     and status = 'pending')
);

do $test$
begin
  if not exists (
    select 1 from public.akiba_group_memberships
    where group_id = '10000000-0000-0000-0000-000000009901'
      and user_id = '00000000-0000-0000-0000-000000009904'
      and status = 'active' and role = 'member'
  ) then raise exception 'Accepting a username invitation did not create ordinary membership'; end if;
end;
$test$;

rollback;
