import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type RouteContext = { params: Promise<{ groupId: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { groupId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) {
    return new Response(null, { status: 404 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return new Response(null, { status: 404 });
  }

  // RLS exposes the group row to active members. Discoverable groups are
  // intentionally previewable to signed-in users through the preview RPC.
  const { data: memberGroup } = await supabase
    .from("akiba_groups")
    .select("id,group_image_path,status,deleted_at")
    .eq("id", groupId)
    .maybeSingle();

  let imagePath = memberGroup?.group_image_path ?? null;
  if (memberGroup && (memberGroup.status !== "active" || memberGroup.deleted_at)) {
    return new Response(null, { status: 404 });
  }

  if (!memberGroup) {
    const { data: preview, error: previewError } = await supabase.rpc(
      "akiba_get_public_group_preview",
      { p_group_id: groupId },
    );
    const publicGroup = !previewError && Array.isArray(preview) ? preview[0] : null;
    imagePath = publicGroup?.group_image_path ?? null;
  }

  if (!imagePath) {
    return new Response(null, { status: 404 });
  }

  // Storage RLS independently re-checks group visibility and membership.
  const { data: image, error: imageError } = await supabase
    .storage
    .from("group-images")
    .download(imagePath);

  if (imageError || !image) {
    return new Response(null, { status: 404 });
  }

  const contentType = image.type.toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
    return new Response(null, { status: 415 });
  }

  return new Response(image, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store, max-age=0",
      "Vary": "Cookie",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
