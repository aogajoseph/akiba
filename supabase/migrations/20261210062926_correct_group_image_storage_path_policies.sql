begin;

-- Keep the database migration history aligned with the production correction.
-- Use canonical UUID segments and a character class for the literal extension dot.
create or replace function akiba_private.can_access_group_image(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  group_id uuid;
begin
  if actor_id is null or p_object_name is null then
    return false;
  end if;

  if p_object_name !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?[.](jpg|jpeg|png|webp)$' then
    return false;
  end if;

  group_id := substring(
    split_part(p_object_name, '/', 2)
    from '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'
  )::uuid;

  return exists (
    select 1
    from public.akiba_groups g
    where g.id = group_id
      and g.group_image_path = p_object_name
      and g.deleted_at is null
      and (
        (g.status = 'active' and g.is_discoverable is true)
        or exists (
          select 1
          from public.akiba_group_memberships m
          where m.group_id = g.id
            and m.user_id = actor_id
            and m.status = 'active'
        )
      )
  );
end;
$function$;

revoke all on function akiba_private.can_access_group_image(text) from public, anon, authenticated;
grant execute on function akiba_private.can_access_group_image(text) to authenticated;

drop policy if exists "Users upload their own group images" on storage.objects;
drop policy if exists "Users update their own group images" on storage.objects;
drop policy if exists "Users delete their own group images" on storage.objects;

create policy "Users upload their own group images"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'group-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?[.](jpg|jpeg|png|webp)$'
);

create policy "Users update their own group images"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'group-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?[.](jpg|jpeg|png|webp)$'
)
with check (
  bucket_id = 'group-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?[.](jpg|jpeg|png|webp)$'
);

create policy "Users delete their own group images"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'group-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?[.](jpg|jpeg|png|webp)$'
);

commit;
