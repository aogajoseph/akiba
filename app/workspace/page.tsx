import Link from "next/link";
import { redirect } from "next/navigation";
import { acceptGroupInvitationById, declineGroupInvitationById } from "@/app/workspace/actions";
import { createClient } from "@/lib/supabase/server";
import NotificationRealtime from "@/app/workspace/notification-realtime";
import NotificationBell, { type NotificationBellItem } from "@/app/workspace/notification-bell";
import MessageBell from "@/app/workspace/message-bell";
import WorkspaceHeader from "@/app/workspace/workspace-header";
import NotificationActivityLink from "@/app/workspace/notification-activity-link";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PeopleAltOutlinedIcon from "@mui/icons-material/PeopleAltOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";

type Group = {
  id: string;
  name: string;
  purpose: string;
  group_type: string;
  description: string | null;
  currency_code: string;
  created_at: string;
  group_image_path: string | null;
};

type Invitation = {
  invitation_id: string;
  group_id: string;
  group_name: string;
  group_description: string | null;
  inviter_display_name: string | null;
  inviter_username: string | null;
  expires_at: string;
  created_at: string;
};

type Notification = NotificationBellItem & { group_id: string };

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(new Date(value));
}

function money(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minor / 100);
  } catch {
    return currency + " " + (minor / 100).toLocaleString("en");
  }
}

export default async function WorkspacePage() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");
  const [{ data: profile, error: profileError }, { data: groups, error: groupsError }, { data: invitations, error: invitationsError }, { data: notifications, error: notificationsError }, { data: unreadNotificationCountData }] = await Promise.all([
    supabase.from("akiba_profiles").select("username, display_name, avatar_path").eq("user_id", user.id).maybeSingle(),
    supabase.from("akiba_groups").select("id,name,purpose,group_type,description,currency_code,created_at,group_image_path").order("created_at", { ascending: false }),
    supabase.rpc("akiba_list_my_group_invitations"),
    supabase.rpc("akiba_list_my_group_notifications", { p_limit: 5 }),
    supabase.rpc("akiba_count_my_unread_group_notifications"),
  ]);

  if (profileError || !profile?.display_name?.trim()) redirect("/onboarding");

  const unreadNotificationCount = Number(unreadNotificationCountData ?? 0);
  const notificationRows = (notifications ?? []) as Notification[];
  const groupRows = (groups ?? []) as Group[];
  const invitationRows = (invitations ?? []) as Invitation[];
  const groupIds = groupRows.map((group) => group.id);
  const groupImageUrls = new Map(groupRows.filter((group) => group.group_image_path).map((group) => [group.id, supabase.storage.from("group-images").getPublicUrl(group.group_image_path!).data.publicUrl]));

  type LedgerEntry = { currency_code: string; direction: string; amount_minor: number };
  type Reservation = { currency_code: string; amount_minor: number };
  const loadLedgerEntries = async () => {
    const rows: LedgerEntry[] = [];
    for (let offset = 0; groupIds.length > 0; offset += 1000) {
      const { data, error } = await supabase.from("akiba_financial_ledger_entries")
        .select("currency_code,direction,amount_minor")
        .in("group_id", groupIds)
        .eq("account_code", "group_funds")
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (error) return { data: null, error };
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    return { data: rows, error: null };
  };
  const loadActiveReservations = async () => {
    const rows: Reservation[] = [];
    for (let offset = 0; groupIds.length > 0; offset += 1000) {
      const { data, error } = await supabase.from("akiba_financial_reservations")
        .select("currency_code,amount_minor")
        .in("group_id", groupIds)
        .eq("status", "active")
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (error) return { data: null, error };
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    return { data: rows, error: null };
  };
  const [participantResult, ledgerResult, reservationResult] = await Promise.all([
    groupIds.length
      ? supabase.from("akiba_group_memberships").select("id", { count: "exact", head: true }).in("group_id", groupIds).eq("status", "active")
      : Promise.resolve({ count: 0, error: null }),
    loadLedgerEntries(),
    loadActiveReservations(),
  ]);

  const availableByCurrency = new Map<string, number>();
  for (const group of groupRows) {
    if (!availableByCurrency.has(group.currency_code)) availableByCurrency.set(group.currency_code, 0);
  }
  for (const entry of ledgerResult.data ?? []) {
    const amount = Number(entry.amount_minor);
    availableByCurrency.set(entry.currency_code, (availableByCurrency.get(entry.currency_code) ?? 0) + (entry.direction === "credit" ? amount : -amount));
  }
  for (const reservation of reservationResult.data ?? []) {
    availableByCurrency.set(reservation.currency_code, (availableByCurrency.get(reservation.currency_code) ?? 0) - Number(reservation.amount_minor));
  }
  const availableBalances = Array.from(availableByCurrency.entries())
    .map(([currency, amount]) => money(amount, currency))
    .join(" · ");

  const avatarUrl = profile.avatar_path
    ? supabase.storage.from("avatars").getPublicUrl(profile.avatar_path).data.publicUrl
    : null;
  const displayName = profile.display_name;
   const firstName = displayName.trim().split(/\s+/)[0];

  return (
    <main className="ak-dashboard">
      

      <NotificationRealtime />
      <section className="ak-main">
        <WorkspaceHeader displayName={displayName} username={profile.username} avatarUrl={avatarUrl} controls={<><NotificationBell unreadCount={unreadNotificationCount} notifications={notificationRows.slice(0, 5)} /><MessageBell /></>} />

        <div className="ak-dashboard-content">
          <div className="ak-welcome">
            <div><h1>Welcome, {firstName} <span aria-hidden="true">👋</span></h1><p>See what&apos;s happening across your groups.</p></div>
            <Link href="/workspace/new" className="ak-primary"><span>＋</span> Create New Group</Link>
          </div>

          {groupsError && <div className="ak-alert" role="alert">We couldn&apos;t load your groups. Please refresh the page and try again.</div>}

          {invitationsError ? (
            <section className="ak-panel" aria-labelledby="pending-invitations-heading">
              <div className="ak-panel-heading"><div><h2 id="pending-invitations-heading">Group invitations</h2><p>We couldn&apos;t check for pending invitations. Please refresh the page.</p></div></div>
            </section>
          ) : invitationRows.length > 0 ? (
            <section className="ak-panel ak-invitations-panel" aria-labelledby="pending-invitations-heading">
              <div className="ak-panel-heading"><div><span className="ak-eyebrow">ACTION NEEDED</span><h2 id="pending-invitations-heading">You&apos;ve been invited to join a group</h2><p>Review your invitations and choose whether to join.</p></div><span className="ak-panel-count">{invitationRows.length} pending</span></div>
              <div className="ak-workspace-member-list">
                {invitationRows.map((invite) => (
                  <article className="ak-workspace-member ak-inbox-invitation" key={invite.invitation_id}>
                    <span className="ak-workspace-member-fallback" aria-hidden="true">♧</span>
                    <div>
                      <strong>{invite.group_name}</strong>
                      <small>Invited by {invite.inviter_display_name || (invite.inviter_username ? "@" + invite.inviter_username : "A group member")}</small>
                      {invite.group_description ? <p>{invite.group_description}</p> : null}
                      <small>Expires {new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(new Date(invite.expires_at))}</small>
                    </div>
                    <div className="ak-inbox-actions">
                      <form action={acceptGroupInvitationById}><input type="hidden" name="invitation_id" value={invite.invitation_id} /><input type="hidden" name="return_to" value="/workspace" /><button type="submit" className="workspace-primary">Accept</button></form>
                      <form action={declineGroupInvitationById}><input type="hidden" name="invitation_id" value={invite.invitation_id} /><input type="hidden" name="return_to" value="/workspace" /><button type="submit" className="ak-member-danger">Decline</button></form>
                    </div>
                  </article>
                ))}
              </div>
              <Link className="ak-panel-footer" href="/workspace/invitations">View all invitations</Link>
            </section>
          ) : null}

          <div className="ak-metrics">
            <article className="ak-metric"><span className="ak-metric-icon pink"><GroupsOutlinedIcon fontSize="small" /></span><span className="ak-metric-label">Groups</span><strong>{groupsError ? "—" : groupRows.length}</strong><small>Your shared spaces</small></article>
            <article className="ak-metric"><span className="ak-metric-icon violet"><PeopleAltOutlinedIcon fontSize="small" /></span><span className="ak-metric-label">Participants</span><strong>{groupsError || participantResult.error ? "—" : participantResult.count ?? 0}</strong><small>Across your groups</small></article>
            <article className="ak-metric"><span className="ak-metric-icon green"><AccountBalanceWalletOutlinedIcon fontSize="small" /></span><span className="ak-metric-label">Balances</span><strong className="ak-metric-balance">{groupsError || ledgerResult.error || reservationResult.error ? "—" : availableBalances || "—"}</strong><small>Available for withdrawal</small></article>
          </div>

          <div className="ak-dashboard-grid">
            <div className="ak-dashboard-primary">
              <section className="ak-panel" id="your-groups">
                <div className="ak-panel-heading"><div><h2>Your Groups</h2><p>Shared plans and purposes you&apos;re part of.</p></div>{groupRows.length > 0 && <span className="ak-panel-count">{groupRows.length} total</span>}</div>
                {groupsError ? <div className="ak-inline-error">Your groups couldn&apos;t be loaded. <a href="/workspace">Try again</a>.</div> : groupRows.length === 0 ? (
                  <div className="ak-empty"><span className="ak-empty-icon">♧</span><h3>Your first group starts here</h3><p>Create a group for a celebration, a family goal, a trip or anything you want to organise together.</p><Link href="/workspace/new" className="ak-primary">＋ Create your first Group</Link></div>
                ) : (
                  <div className="ak-group-list">{groupRows.slice(0, 5).map((group) => <Link href={"/workspace/groups/" + group.id} className="ak-group-row" key={group.id}>{groupImageUrls.get(group.id) ? <img className="ak-group-icon ak-group-image" src={groupImageUrls.get(group.id)} alt="" /> : <span className={"ak-group-icon " + (group.purpose === "event" ? "event" : "goal")}>{group.purpose === "event" ? "▦" : "◎"}</span>}<span className="ak-group-copy"><strong>{group.name}</strong><small>{group.purpose === "event" ? "Event" : group.purpose === "chama" ? "Chama" : "Goal"} · {group.group_type.replaceAll("_", " ")} · {group.currency_code}{group.description ? " · " + group.description : ""}</small></span><span className="ak-group-date">{shortDate(group.created_at)}</span><span className="ak-chevron">›</span></Link>)}</div>
                )}
                {groupRows.length > 5 && <Link className="ak-panel-footer" href="/workspace/groups">See all your groups</Link>}
              </section>

              

              <section className="ak-panel ak-activity-panel">
                <div className="ak-panel-heading"><div><h2>Recent Activity</h2><p>Your five latest notifications across all groups.</p></div></div>
                {notificationsError ? <div className="ak-inline-error">Recent notifications couldn&apos;t be loaded.</div> : notificationRows.length === 0 ? <div className="ak-empty ak-empty-compact"><span className="ak-empty-icon">◷</span><h3>No notifications yet</h3><p>Updates from your groups will appear here.</p></div> : <div className="ak-activity-list">{notificationRows.map((item) => <NotificationActivityLink key={item.id} id={item.id} href={item.href} unread={!item.read_at} title={item.title} body={item.body} date={shortDate(item.created_at)} eventType={item.event_type} />)}</div>}
                <Link className="ak-panel-footer" href="/workspace/notifications">See all notifications</Link>
              </section>
            </div>

            <aside className="ak-dashboard-aside">
              <section className="ak-panel ak-quick-panel"><div className="ak-panel-heading"><h2>Quick Actions</h2></div><Link href="/workspace/new" className="ak-quick-action"><span className="ak-quick-icon pink">♧</span><span><strong>Create New Group</strong><small>Start organising together</small></span><b>›</b></Link><Link href="/workspace/groups" className="ak-quick-action"><span className="ak-quick-icon violet">▤</span><span><strong>Explore My Groups</strong><small>View all your shared spaces</small></span><b>›</b></Link></section>
              <section className="ak-panel ak-account-shortcuts"><div className="ak-panel-heading"><h2>Account &amp; profile</h2></div><Link href="/workspace/profile" className="ak-quick-action"><span className="ak-quick-icon pink">♙</span><span><strong>Your profile</strong><small>Manage how group members see you</small></span><b>›</b></Link><Link href="/workspace/account-settings" className="ak-quick-action"><span className="ak-quick-icon violet">⚙</span><span><strong>Account settings</strong><small>Security and preferences</small></span><b>›</b></Link></section>
            </aside>
          </div>
          <footer className="ak-footer"><span className="ak-footer-attribution">Akiba · A Globe Technologies product · Globe Software Division</span><span>Do more, together.</span></footer>
        </div>
      </section>
    </main>
  );
}
