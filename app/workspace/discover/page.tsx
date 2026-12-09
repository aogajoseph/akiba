import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

type Props = { searchParams?: Promise<{ query?: string }> };
type DiscoveryResult = {
  result_type: "person" | "group";
  result_id: string | null;
  username: string | null;
  display_name: string | null;
  avatar_path: string | null;
  bio: string | null;
  group_name: string | null;
  group_description: string | null;
  group_purpose: string | null;
  group_type: string | null;
  group_image_path: string | null;
  creator_username: string | null;
  creator_display_name: string | null;
  creator_avatar_path: string | null;
  member_count: number | string | null;
  join_status: string | null;
  sort_rank: number;
};

function initials(value: string) {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}

export default async function SearchDiscoveryPage({ searchParams }: Props) {
  const params = searchParams ? await searchParams : {};
  const query = (params.query ?? "").trim().slice(0, 80);
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login?next=" + encodeURIComponent("/workspace/discover?query=" + query));

  let people: DiscoveryResult[] = [];
  let groups: DiscoveryResult[] = [];
  let searchError = false;
  if (query.length >= 2) {
    const { data, error } = await supabase.rpc("akiba_search_discovery", { p_query: query, p_limit: 8 });
    if (error) {
      console.error("Search & Discovery page query failed", { code: error.code });
      searchError = true;
    } else {
      const rows = (data ?? []) as DiscoveryResult[];
      people = rows.filter((row) => row.result_type === "person");
      groups = rows.filter((row) => row.result_type === "group");
    }
  }

  return (
    <main className="ak-dashboard ak-workspace-app">
      <section className="ak-main">
        <header className="ak-topbar"><Link href="/workspace" className="ak-settings-back-link">← Back to workspace</Link></header>
        <div className="ak-dashboard-content ak-workspace-content ak-discovery-page">
          <div className="ak-workspace-page-heading"><div><span className="ak-section-eyebrow">SEARCH &amp; DISCOVERY</span><h1>Find people and groups</h1><p>Discover Akiba members and public groups to connect with.</p></div><Link className="ak-workspace-back" href="/workspace">Dashboard</Link></div>
          <form className="ak-discovery-page-search" method="get" role="search">
            <label htmlFor="discovery-query">Search people or groups</label>
            <div><input id="discovery-query" name="query" type="search" defaultValue={query} minLength={2} maxLength={80} placeholder="Username, person or group name" /><button className="ak-primary" type="submit">Search</button></div>
          </form>
          {searchError ? <p className="ak-finance-error" role="alert">Search is temporarily unavailable. Please try again.</p> : null}
          {query.length < 2 ? <section className="ak-panel"><p className="ak-discovery-empty">Enter at least two characters to find people and public groups.</p></section> : null}
          {query.length >= 2 && !searchError && people.length === 0 && groups.length === 0 ? <section className="ak-panel"><p className="ak-discovery-empty">No people or public groups found for “{query}”. Try a username or a different group name.</p></section> : null}
          {people.length > 0 && <section className="ak-panel ak-discovery-page-section"><div className="ak-panel-heading"><div><h2>People</h2><p>Registered Akiba members matching your search.</p></div><span className="ak-panel-count">{people.length} found</span></div><div className="ak-discovery-page-list">
            {people.map((person) => {
              const photo = person.avatar_path ? supabase.storage.from("avatars").getPublicUrl(person.avatar_path).data.publicUrl : null;
              const name = person.display_name || person.username || "Akiba member";
              return <Link className="ak-discovery-page-result" key={person.username} href={"/workspace/people/" + person.username}>
                {photo ? <img src={photo} alt="" /> : <span>{initials(name)}</span>}
                <div><strong>{name}</strong><small>@{person.username}</small>{person.bio ? <p>{person.bio}</p> : null}</div><b aria-hidden="true">›</b>
              </Link>;
            })}
          </div></section>}
          {groups.length > 0 && <section className="ak-panel ak-discovery-page-section"><div className="ak-panel-heading"><div><h2>Public groups</h2><p>Preview a group and request to join.</p></div><span className="ak-panel-count">{groups.length} found</span></div><div className="ak-discovery-page-list">
            {groups.map((group) => {
              const photo = group.group_image_path ? supabase.storage.from("group-images").getPublicUrl(group.group_image_path).data.publicUrl : null;
              return <Link className="ak-discovery-page-result" key={group.result_id} href={"/workspace/discover/groups/" + group.result_id}>
                {photo ? <img src={photo} alt="" /> : <span>◎</span>}
                <div><strong>{group.group_name}</strong><small>{group.group_purpose === "event" ? "Event" : "Goal"} · {Number(group.member_count ?? 0).toLocaleString()} members</small>{group.group_description ? <p>{group.group_description}</p> : null}{group.join_status === "pending" ? <small>Join request pending</small> : null}</div><b aria-hidden="true">›</b>
              </Link>;
            })}
          </div></section>}
          <footer className="ak-footer"><span className="ak-footer-attribution">Akiba · A Globe Technologies product · Globe Software Division</span><span>Do more, together.</span></footer>
        </div>
      </section>
    </main>
  );
}
