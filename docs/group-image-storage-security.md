# Group image storage security rollout

Group images are stored in the private `group-images` bucket. The database migration applies object-level access rules, and the application serves images through `/api/groups/[groupId]/image`, which requires an authenticated session. Storage RLS independently checks that the caller is an active member or that the group is discoverable, active, and not deleted.

## Production rollout

1. Merge the private-group-image access branch only after the Supabase Preview, database migration, and application CI checks pass.
2. Apply the new migration to the production Supabase project.
3. Purge the `group-images` CDN cache from a trusted admin environment. Before the bucket became private, public object URLs may have been cached at CDN edges. Run:

   ```bash
   SUPABASE_URL="https://<project-ref>.supabase.co" \
   SUPABASE_SERVICE_ROLE_KEY="<server-side-service-role-key>" \
   node supabase/scripts/purge-group-image-cache.mjs
   ```

   The purge operation requires the service-role key and is not available on every Supabase plan. Never place that key in a browser environment, commit it, or expose it in build logs. CDN invalidation can take up to 60 seconds to propagate; browser caches may retain previously downloaded images until their original cache TTL expires.

4. Verify that the `group-images` bucket is private and that anonymous Storage API requests cannot list or download objects. Confirm active group members and signed-in viewers of discoverable groups can still load images through the application route.

The cache-purge script intentionally is not run by CI and does not contain credentials. It is a one-time production rollout operation.
