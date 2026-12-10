\set ON_ERROR_STOP on
begin;

-- Use fixed UUIDs so the object path and group-image policy are deterministic.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-4000-8000-000000008801','authenticated','authenticated','group-image-creator@akiba.test','',now(),now(),now()),
  ('00000000-0000-4000-8000-000000008802','authenticated','authenticated','group-image-member@akiba.test','',now(),now(),now()),
  ('00000000-0000-4000-8000-000000008803','authenticated','authenticated','group-image-outsider@akiba.test','',now(),now(),now())
on conflict (id) do nothing;

insert into public.akiba_profiles (user_id, username, display_name)
values
  ('00000000-0000-4000-8000-000000008801','imgcreator','Image Creator'),
  ('00000000-0000-4000-8000-000000008802','imgmember','Image Member'),
  ('00000000-0000-4000-8000-000000008803','imgoutsider','Image Outsider')
on conflict (user_id) do update set username = excluded.username, display_name = excluded.display_name;

-- The group-creation trigger requires the creator identity to match auth.uid().
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000008801', true);

insert into public.akiba_groups (id, name, purpose, group_type, currency_code, created_by, group_image_path, is_discoverable)
values
  ('10000000-0000-4000-8000-000000008801','Private image access test','goal','shared_savings','KES',
   '00000000-0000-4000-8000-000000008801',
   '00000000-0000-4000-8000-000000008801/10000000-0000-4000-8000-000000008801.jpg',false),
  ('10000000-0000-4000-8000-000000008802','Public image access test','goal','shared_savings','KES',
   '00000000-0000-4000-8000-000000008801',
   '00000000-0000-4000-8000-000000008802/10000000-0000-4000-8000-000000008802.jpg',true)
on conflict (id) do nothing;

insert into public.akiba_group_memberships (group_id, user_id, role, status)
values
  ('10000000-0000-4000-8000-000000008801','00000000-0000-4000-8000-000000008801','group_creator','active'),
  ('10000000-0000-4000-8000-000000008801','00000000-0000-4000-8000-000000008802','member','active'),
  ('10000000-0000-4000-8000-000000008802','00000000-0000-4000-8000-000000008801','group_creator','active')
on conflict do nothing;

insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
values
  ('group-images','00000000-0000-4000-8000-000000008801/10000000-0000-4000-8000-000000008801.jpg',
   '00000000-0000-4000-8000-000000008801','00000000-0000-4000-8000-000000008801',
   '{"mimetype":"image/jpeg","size":1}'::jsonb),
  ('group-images','00000000-0000-4000-8000-000000008802/10000000-0000-4000-8000-000000008802.jpg',
   '00000000-0000-4000-8000-000000008801','00000000-0000-4000-8000-000000008801',
   '{"mimetype":"image/jpeg","size":1}'::jsonb)
on conflict (bucket_id, name) do nothing;

do $test$
declare
  bucket_is_public boolean;
begin
  select public into bucket_is_public from storage.buckets where id = 'group-images';
  if bucket_is_public is distinct from false then
    raise exception 'Group image bucket must be private';
  end if;
end;
$test$;

-- Anonymous callers must not enumerate any group-image object.
set local role anon;
do $test$
declare
  object_count integer;
begin
  select count(*) into object_count from storage.objects where bucket_id = 'group-images';
  if object_count <> 0 then
    raise exception 'Anonymous role enumerated group-image objects';
  end if;
end;
$test$;
reset role;

-- A signed-in non-member cannot enumerate a private group's image, while an
-- active member can read it. Discoverable groups remain previewable to users.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000008803', true);
do $test$
declare
  object_count integer;
begin
  select count(*) into object_count
  from storage.objects
  where bucket_id = 'group-images'
    and name = '00000000-0000-4000-8000-000000008801/10000000-0000-4000-8000-000000008801.jpg';
  if object_count <> 0 then
    raise exception 'Non-member enumerated a private-group image';
  end if;
end;
$test$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000008802', true);
do $test$
declare
  object_count integer;
begin
  select count(*) into object_count
  from storage.objects
  where bucket_id = 'group-images'
    and name = '00000000-0000-4000-8000-000000008801/10000000-0000-4000-8000-000000008801.jpg';
  if object_count <> 1 then
    raise exception 'Active group member could not read the private-group image';
  end if;
end;
$test$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000008803', true);
do $test$
declare
  object_count integer;
begin
  select count(*) into object_count
  from storage.objects
  where bucket_id = 'group-images'
    and name = '00000000-0000-4000-8000-000000008802/10000000-0000-4000-8000-000000008802.jpg';
  if object_count <> 1 then
    raise exception 'Signed-in viewer could not read a discoverable group image';
  end if;
end;
$test$;
reset role;

rollback;
