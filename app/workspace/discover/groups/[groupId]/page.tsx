import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requestPublicGroupJoin } from "@/app/workspace/actions";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ groupId: string }>;
  searchParams?: Promise<{ requested?: string; error?: string }>;
};

type PublicGroupPreview = {
  group_id: string;
  group_name: string;
  group_description: string | null;
  group_purpose: string;
  group_type: string;
  group_image_path: string | null;
  created_at: string;
  creator_username: string;
  creator_display_name: string;
  creator_avatar_path: string | null;
  member_count: number | string;
  join_status: "member" | "pending" | "none";
};

function initials(value: string) {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}

export default async function PublicGroupPreviewPage({ params, searchParams }: Props) {
  const { groupId } = await params;
  const query = searchParams ? await searchParams : {};
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) notFound();

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login?next=" + encodeURIComponent("/workspace/discover/groups/" + groupId));

  const { data, error } = await supabase.rpc("akiba_get_public_group_preview", { p_group_id: groupId });
  if (error) {
    console.error("Public group preview could not be loaded", { code: error.code });
    notFound();
  }
  const group = (Array.isArray(data) ? data[0] : null) as PublicGroupPreview | null;
  if (!group) notFound();
  if (group.join_status === "member") redirect("/workspace/groups/" + group.group_id);

  const groupImage = group.group_image_path
    ? supabase.storage.from("group-images").getPublicUrl(group.group_image_path).data.publicUrl
    : null;
  const creatorAvatar = group.creator_avatar_path
    ? supabase.storage.from("avatars").getPublicUrl(group.creator_avatar_path).data.publicUrl
    : null;

  return (
    <main className="ak-dashboard ak-workspace-app">
      <section className="ak-main">
        <header className="ak-topbar">
          <Link href="/workspace" className="ak-settings-back-link">← Back to workspace</Link>
        </header>
        <div className="ak-dashboard-content ak-workspace-content ak-public-group-preview">
          <div className="ak-workspace-page-heading">
            <div><span className="ak-section-eyebrow">SEARCH &amp; DISCOVERY</span><h1>Group preview</h1><p>Explore the group before deciding whether to request membership.</p></div>
          <Link className="ak-workspace-back" href="/workspace">Dashboard</Link>
          </div>

          {query.requested === "1" && group.join_status === "pending" ? <p className="ak-settings-success" role="status">Join request sent. The Group Creator will review it.</p> : null}
          {query.error ? <p className="ak-finance-error" role="alert">{query.error}</p> : null}

          <section className="ak-panel ak-public-group-card">
            <div className="ak-public-group-hero">
              {groupImage ? <img className="ak-public-group-image" src={groupImage} alt="" /> : <span className="ak-public-group-image ak-public-group-fallback" aria-hidden="true">◎</span>}
              <div><h2>{group.group_name}</h2><p>{group.group_purpose === "event" ? "Event" : group.group_purpose === "chama" ? "Chama" : "Goal"} · {group.group_type.replaceAll("_", " ")}</p></div>
            </div>
            {group.group_description ? <p className="ak-public-group-description">{group.group_description}</p> : <p className="ak-public-group-description">The Group Creator has not added a description yet.</p>}
            <div className="ak-public-group-meta"><span>{Number(group.member_count).toLocaleString()} active {Number(group.member_count) === 1 ? "member" : "members"}</span><span>Creator-led membership</span></div>
            <div className="ak-settings-divider" />
            <div className="ak-public-group-creator">
              {creatorAvatar ? <img src={creatorAvatar} alt="" /> : <span>{initials(group.creator_display_name)}</span>}
              <div><small>GROUP CREATOR</small><strong>{group.creator_display_name}</strong><Link href={"/workspace/people/" + group.creator_username}>@{group.creator_username}</Link></div>
            </div>
            <div className="ak-public-group-access-note"><strong>What happens if you request to join?</strong><p>Your request goes to the Group Creator. You become a member only after they approve it. Group chat, member-only activity and financial features remain unavailable until then.</p></div>
            <div className="ak-public-group-action">
              {group.join_status === "pending" ? <p role="status">Your join request is pending review.</p> : (
                <form action={requestPublicGroupJoin}>
                  <input type="hidden" name="group_id" value={group.group_id} />
                  <button className="ak-primary" type="submit">Request to join</button>
                </form>
              )}
              <Link href="/workspace">Return to dashboard</Link>
            </div>
          </section>
          <footer className="ak-footer"><span className="ak-footer-attribution">Akiba · A Globe Technologies product · Globe Software Division</span><span>Do more, together.</span></footer>
        </div>
      </section>
    </main>
  );
}
