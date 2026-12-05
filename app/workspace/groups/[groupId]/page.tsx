import Link from "next/link";
import { createHash, randomBytes } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { setGroupAdmin } from "@/app/workspace/actions";
import { createClient } from "@/lib/supabase/server";
import NotificationRealtime from "@/app/workspace/notification-realtime";
import NotificationBell, { type NotificationBellItem } from "@/app/workspace/notification-bell";
import MessageBell from "@/app/workspace/message-bell";
import WorkspaceHeader from "@/app/workspace/workspace-header";
import GroupWorkspaceActions from "./group-workspace-actions";
import GroupImageLightbox from "./group-image-lightbox";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import ChatBubbleOutlineOutlinedIcon from "@mui/icons-material/ChatBubbleOutlineOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";

type Props = { params: Promise<{ groupId: string }>; searchParams?: Promise<{ membershipError?: string; membershipUpdated?: string }> };
type Member = {
  user_id: string;
  role: "group_creator" | "group_admin" | "member";
  joined_at: string;
  profile?: { display_name: string | null; username: string; avatar_path: string | null };
};

const groupTypeLabels: Record<string, string> = {
  birthday: "Birthday", wedding: "Wedding", graduation: "Graduation", meeting: "Meeting",
  funeral_bereavement: "Funeral & Bereavement", party_celebration: "Party & Celebration",
  trip_vacation: "Trip & Vacation", community_event: "Community Event", fundraiser: "Fundraiser",
  other_event: "Other Event", rent_housing: "Rent & Housing", education: "Education",
  business_investment: "Business & Investment", land_property: "Land & Property", vehicle_purchase: "Vehicle Purchase",
  fundraising: "Fundraising", project_purchase: "Project Purchase", family_support: "Family Support",
  shared_savings: "Shared Savings", community_project: "Community Project", other_goal: "Other Goal",
  rotating_savings: "Rotating Savings", table_banking: "Table Banking", accumulating_savings: "Accumulating Savings",
  investment_chama: "Investment Chama", other_chama: "Other Chama",
};
function initials(value: string) {
  return value.trim().split(/\\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}
function formatActivityDate(value: string) {
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}
function money(value: number, currency: string) {
  try { return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return currency + " " + value.toLocaleString("en"); }
}
function moneyMinor(value: number, currency: string) {
  try { return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value / 100); }
  catch { return currency + " " + (value / 100).toLocaleString("en"); }
}

export default async function GroupDetailPage({ params, searchParams }: Props) {
  const { groupId } = await params;
  const query = searchParams ? await searchParams : {};
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: group, error: groupError }, { data: profile }] = await Promise.all([
    supabase.from("akiba_groups").select("id,name,purpose,group_type,description,currency_code,target_amount,event_date,event_location,deadline,group_image_path,group_plan_code,status,deactivated_at,scheduled_delete_at,created_at,created_by").eq("id", groupId).maybeSingle(),
    supabase.from("akiba_profiles").select("username,display_name,avatar_path").eq("user_id", user.id).maybeSingle(),
  ]);
  if (groupError || !group) notFound();
  if (!profile?.display_name?.trim()) redirect("/onboarding");
  const target = group.target_amount === null ? null : Number(group.target_amount);

  const { data: plan } = await supabase.from("akiba_group_plan_entitlements")
    .select("max_members,required_group_admins,max_group_admins")
    .eq("plan_code", group.group_plan_code).maybeSingle();

  const [{ data: membership }, { data: groupUnreadRows }, { data: notificationUnreadCount }, { data: notificationPreview }, { data: notificationPreference }] = await Promise.all([
    supabase.from("akiba_group_memberships")
      .select("role,status,joined_at").eq("group_id", group.id).eq("user_id", user.id).maybeSingle(),
    supabase.rpc("akiba_list_my_group_chat_unread_counts"),
    supabase.rpc("akiba_count_my_unread_group_notifications"),
    supabase.rpc("akiba_list_my_group_notifications", { p_limit: 5 }),
    supabase.from("akiba_group_notification_preferences")
      .select("is_muted").eq("group_id", group.id).eq("user_id", user.id).maybeSingle(),
  ]);
  if (!membership || membership.status !== "active") notFound();
  const chatUnreadCount = Number(((groupUnreadRows ?? []) as { group_id: string; unread_count: number | string }[]).find((row) => row.group_id === group.id)?.unread_count ?? 0);
  const notificationCount = Number(notificationUnreadCount ?? 0);
  const notificationRows = (notificationPreview ?? []) as NotificationBellItem[];
  const groupNotificationsMuted = Boolean(notificationPreference?.is_muted);

  const { data: memberRows, error: membersError } = await supabase.from("akiba_group_memberships")
    .select("user_id,role,joined_at").eq("group_id", group.id).eq("status", "active").order("joined_at", { ascending: true });

  let members: Member[] = [];
  let profilesError = false;
  if (!membersError && memberRows?.length) {
    const ids = memberRows.map((member) => member.user_id);
    const { data: profiles, error } = await supabase.from("akiba_profiles")
      .select("user_id,display_name,username,avatar_path").in("user_id", ids);
    profilesError = Boolean(error);
    const byId = new Map((profiles ?? []).map((item) => [item.user_id, item]));
    members = memberRows.map((member) => ({ ...member, profile: byId.get(member.user_id) ?? undefined }));
  }

  const { data: activityRows, error: activityQueryError } = await supabase
    .from("akiba_group_activity")
    .select("id,actor_id,event_type,summary,occurred_at")
    .eq("group_id", group.id)
    .order("occurred_at", { ascending: false })
    .limit(6);
  const [{ data: contributionTransactions, error: contributionTransactionError }, { data: contributionLedgerLines, error: contributionLedgerError }] = await Promise.all([
    supabase.from("akiba_financial_transactions")
      .select("id,reference,description,currency_code,effective_at")
      .eq("group_id", group.id)
      .eq("transaction_type", "contribution")
      .order("effective_at", { ascending: false }),
    supabase.from("akiba_financial_ledger_entries")
      .select("transaction_id,amount_minor")
      .eq("group_id", group.id)
      .eq("account_code", "group_funds")
      .eq("direction", "credit"),
  ]);
  const contributionLinesByTransaction = new Map<string, number>();
  for (const line of contributionLedgerLines ?? []) {
    contributionLinesByTransaction.set(line.transaction_id, (contributionLinesByTransaction.get(line.transaction_id) ?? 0) + Number(line.amount_minor));
  }
  const confirmedContributions = (contributionTransactions ?? []).filter((item) => contributionLinesByTransaction.has(item.id));
  const confirmedContributionMinor = confirmedContributions.reduce((sum, item) => sum + (contributionLinesByTransaction.get(item.id) ?? 0), 0);
  const financeReadError = Boolean(contributionTransactionError || contributionLedgerError);
  const targetMinor = target === null ? null : Math.round(target * 100);
  const targetProgress = targetMinor && targetMinor > 0 ? Math.min(100, Math.round((confirmedContributionMinor / targetMinor) * 100)) : null;
  const groupActivity = activityRows ?? [];
  const activeMemberNames = new Map(members.map((member) => [
    member.user_id,
    member.profile?.display_name?.trim() || (member.user_id === user.id ? "You" : "A group member"),
  ]));

  const activeGroupAdminCount = members.filter((member) => member.role === "group_admin").length;
  const requiredGroupAdmins = plan?.required_group_admins ?? 3;
  const leadershipReady = activeGroupAdminCount >= requiredGroupAdmins;
  const isGroupCreator = group.created_by === user.id && membership.role === "group_creator";
  let groupInvitationUrl: string | null = null;
  const configuredSiteUrl = process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : process.env.NEXT_PUBLIC_SITE_URL;
  if (configuredSiteUrl && group.status === "active" && !membersError && members.length < (plan?.max_members ?? 100)) {
    try {
      const siteUrl = new URL(configuredSiteUrl);
      if (siteUrl.protocol === "https:" || siteUrl.hostname === "localhost") {
        const token = randomBytes(32).toString("hex");
        const tokenHash = createHash("sha256").update(token).digest("hex");
        const { data: persistentToken, error: linkError } = await supabase.rpc("akiba_get_or_create_group_invite_link", {
          p_group_id: group.id, p_token: token, p_token_hash: tokenHash,
        });
        if (!linkError && persistentToken && /^[0-9a-f]{64}$/.test(persistentToken)) {
          groupInvitationUrl = new URL("/invitations/" + persistentToken, siteUrl).toString();
        } else if (linkError) {
          console.error("Akiba group invitation link could not be loaded", { message: linkError.message });
        }
      }
    } catch (linkError) {
      console.error("Akiba group invitation URL could not be prepared", { message: linkError instanceof Error ? linkError.message : "Unknown error" });
    }
  }
  const purposeLabel = group.purpose === "event" ? "Event" : group.purpose === "chama" ? "Chama" : "Goal";
  const categoryLabel = groupTypeLabels[group.group_type] ?? "Other";
  const groupImageUrl = group.group_image_path ? supabase.storage.from("group-images").getPublicUrl(group.group_image_path).data.publicUrl : null;
  const avatarUrl = profile.avatar_path ? supabase.storage.from("avatars").getPublicUrl(profile.avatar_path).data.publicUrl : null;
  const firstName = profile.display_name.trim().split(/\\s+/)[0];
  const primaryDateMeta = group.purpose === "event" && group.event_date
    ? { label: "Date", value: formatDate(group.event_date) }
    : null;
  const deadlineMeta = group.deadline
    ? { label: "Deadline", value: formatDate(group.deadline) }
    : null;

  return (
    <main className="ak-dashboard ak-workspace-app">
      <NotificationRealtime />
      

      <section className="ak-main">
        <WorkspaceHeader displayName={profile.display_name} username={profile.username} avatarUrl={avatarUrl} controls={<><NotificationBell unreadCount={notificationCount} notifications={notificationRows.slice(0, 5)} /><MessageBell /></>} />

        <div className="ak-dashboard-content ak-workspace-content">
          <section className="ak-workspace-banner" aria-label="Group information">
            <div className="ak-workspace-banner-image" aria-hidden="true" />
            <div className="ak-workspace-banner-shade" aria-hidden="true" />
            <div className="ak-workspace-hero-content">
              <GroupImageLightbox src={groupImageUrl} name={group.name} initials={initials(group.name)} />
              <div className="ak-workspace-banner-copy">
                <h1>{group.name}</h1>
                <p>{group.description?.trim() || "A shared space for people to come together and make things happen."}</p>
                <div className="ak-workspace-banner-meta" aria-label="Key group details">
                  {((group.purpose === "event" && group.event_location) || primaryDateMeta || deadlineMeta) && <div className="ak-workspace-banner-meta-row">
                    {group.purpose === "event" && group.event_location && <span><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>{group.event_location}</span>}
                    {primaryDateMeta && <span><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>{primaryDateMeta.value}</span>}
                    {deadlineMeta && <span><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>Contribution deadline: {deadlineMeta.value}</span>}
                  </div>}
                  <div className="ak-workspace-banner-meta-row">
                    <span><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v14H4zM8 9h8M8 13h5" /></svg>{purposeLabel}</span>
                    <span><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" /></svg>{categoryLabel}</span>
                    {targetMinor !== null && <span><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>Target Amount: {moneyMinor(targetMinor, group.currency_code)}</span>}
                  </div>
                </div>
              </div>
            </div>
            <div className="ak-workspace-hero-actions"><GroupWorkspaceActions groupId={group.id} groupName={group.name} invitationUrl={groupInvitationUrl} initialNotificationsMuted={groupNotificationsMuted} isGroupCreator={isGroupCreator} /></div>
          </section>

          <nav className="ak-group-tabs" aria-label="Group workspace">
            <Link className="active" aria-current="page" href={`/workspace/groups/${group.id}`}><DashboardOutlinedIcon />Overview</Link>
            <Link href={`/workspace/groups/${group.id}/finances`}><AccountBalanceWalletOutlinedIcon />Finances</Link>
            <Link href={`/workspace/groups/${group.id}/membership`}><GroupsOutlinedIcon />Membership</Link>
            <Link href={`/workspace/groups/${group.id}/chat`}><ChatBubbleOutlineOutlinedIcon />Chat{chatUnreadCount > 0 && <span className="ak-group-tab-unread-badge">{chatUnreadCount > 99 ? "99+" : chatUnreadCount}</span>}</Link>
            {isGroupCreator ?             <Link href={`/workspace/groups/${group.id}/settings`}><SettingsOutlinedIcon />Settings</Link> :             <span aria-disabled="true" title="Only the Group Creator can access group settings"><SettingsOutlinedIcon />Settings</span>}
          </nav>
          {group.status !== "active" && <div className="ak-workspace-card ak-group-deactivated-banner">
            <strong>This group has been deactivated.</strong>
            <p>New invitations, membership changes and financial activity are disabled. Historical group information remains available during the retention period.</p>
            {group.scheduled_delete_at && <small>Scheduled deletion: {formatDate(group.scheduled_delete_at)}</small>}
          </div>}

          {query.membershipError && <p className="ak-finance-error" role="alert">{query.membershipError}</p>}
          {query.membershipUpdated && <p className="ak-workspace-footnote" role="status">Group leadership updated.</p>}
          <section className="ak-workspace-summary" aria-label="Group at a glance">
            <article className="ak-workspace-summary-card">
              <span className="ak-summary-icon members" aria-hidden="true"><GroupsOutlinedIcon /></span>
              <div><small>Active members</small><strong>{membersError ? "—" : members.length + (plan ? " / " + plan.max_members : "")}</strong><span>{membersError ? "Member count unavailable" : "Current group membership"}</span></div>
            </article>
            <article className="ak-workspace-summary-card">
              <span className="ak-summary-icon target" aria-hidden="true"><AccountBalanceWalletOutlinedIcon /></span>
              <div><small>Target amount</small><strong>{target === null ? "Not set" : money(target, group.currency_code)}</strong><span>{target === null ? "Set a shared financial goal" : "Group financial goal"}</span></div>
            </article>
            <article className="ak-workspace-summary-card">
              <span className="ak-summary-icon role" aria-hidden="true"><DashboardOutlinedIcon /></span>
              <div><small>Your access</small><strong>{membership.role === "group_creator" ? "Creator" : membership.role === "group_admin" ? "Admin" : "Member"}</strong><span>Joined {formatDate(membership.joined_at)}</span></div>
            </article>
          </section>
          <div className="ak-workspace-overview-grid">
            <div className="ak-workspace-primary-column">
              <section className="ak-workspace-card ak-workspace-progress">
                <div className="ak-workspace-card-heading"><div><span className="ak-section-eyebrow">FINANCIALS</span><h2>Financial progress</h2><p>Keep track of the group’s goal and review recorded transactions.</p></div><Link className="ak-count-pill" href={`/workspace/groups/${group.id}/finances`}>View finances</Link></div>
                {financeReadError ? <div className="ak-workspace-empty"><strong>Financial progress is temporarily unavailable</strong><p>Open Finances to review the recorded transactions. No balance has been estimated.</p><Link href={`/workspace/groups/${group.id}/finances`} className="ak-finance-inline-link">Open group finances →</Link></div> : <div className="ak-overview-finance-summary">
                  <div className="ak-overview-finance-topline">
                    <div><small>Confirmed contributions</small><strong>{moneyMinor(confirmedContributionMinor, group.currency_code)}</strong><span>{confirmedContributions.length} posted {confirmedContributions.length === 1 ? "contribution" : "contributions"}</span></div>
                    <Link href={`/workspace/groups/${group.id}/finances`} className="ak-finance-inline-link">View finances →</Link>
                  </div>
                  {targetMinor !== null && targetProgress !== null ? <div className="ak-overview-target-progress">
                    <div><span>Progress toward target</span><strong>{targetProgress}%</strong></div>
                    <div className="ak-overview-target-track" role="img" aria-label={`${targetProgress}% of group target reached`}><span style={{ width: `${targetProgress}%` }} /></div>
                    <p>{moneyMinor(Math.max(0, targetMinor - confirmedContributionMinor), group.currency_code)} remaining of {moneyMinor(targetMinor, group.currency_code)}</p>
                  </div> : <p className="ak-overview-no-target">Set a group target to track progress toward your shared goal.</p>}
                  <p className="ak-overview-finance-note">Only provider-confirmed contributions posted to the group funds ledger are counted. Akiba does not hold group funds.</p>
                </div>}
              </section>

              <section className="ak-workspace-card ak-group-activity-card" id="activity">
                <div className="ak-workspace-card-heading">
                  <div><span className="ak-section-eyebrow">GROUP HISTORY</span><h2>Recent activity</h2><p>Important updates recorded in this group.</p></div>
                  <span className="ak-count-pill">Latest updates</span>
                </div>
                {activityQueryError ? <div className="ak-workspace-empty"><strong>Activity couldn’t be loaded</strong><p>Please refresh the page to try again.</p></div>
                  : groupActivity.length === 0 ? <div className="ak-workspace-empty ak-activity-empty"><span aria-hidden="true"><HistoryOutlinedIcon /></span><div><strong>No group activity yet</strong><p>Membership and group updates will appear here as they happen.</p></div></div>
                  : <ol className="ak-group-activity-list">{groupActivity.map((item) => {
                    const actorName = item.actor_id ? activeMemberNames.get(item.actor_id) : null;
                    return <li className="ak-group-activity-item" key={item.id}>
                      <span className="ak-group-activity-icon" aria-hidden="true"><HistoryOutlinedIcon /></span>
                      <div className="ak-group-activity-copy">
                        <p>{item.summary || "A group update was recorded."}</p>
                        <span>{actorName || "Group activity"} <span aria-hidden="true">·</span> <time dateTime={item.occurred_at}>{formatActivityDate(item.occurred_at)}</time></span>
                      </div>
                    </li>;
                  })}</ol>}
              </section>

              <section className="ak-workspace-card" id="members">
                <div className="ak-workspace-card-heading"><div><span className="ak-section-eyebrow">YOUR COMMUNITY</span><h2>Members</h2><p>Meet the people who make this group happen.</p></div><span className="ak-count-pill">{membersError ? "—" : members.length + " members"}</span></div>
                {membersError ? <div className="ak-workspace-empty"><strong>Members couldn’t be loaded</strong><p>Please refresh the page to try again.</p></div>
                  : members.length === 0 ? <div className="ak-workspace-empty"><strong>No members to show yet</strong><p>Active group members will appear here.</p></div>
                  : <div className="ak-workspace-member-list">{members.map((member) => {
                    const name = member.profile?.display_name?.trim() || (member.user_id === user.id ? "You" : "Akiba member");
                    const photo = member.profile?.avatar_path ? supabase.storage.from("avatars").getPublicUrl(member.profile.avatar_path).data.publicUrl : null;
                    return <div className="ak-workspace-member" key={member.user_id}>
                      <Link className="ak-profile-member-link" href={member.profile?.username ? "/workspace/people/" + encodeURIComponent(member.profile.username) : "/workspace"}>
                        {photo ? <img src={photo} alt="" /> : <span className="ak-workspace-member-fallback">{initials(name)}</span>}
                        <span><strong>{name}{member.user_id === user.id ? <em>You</em> : null}</strong><small>{member.profile?.username ? "@" + member.profile.username : "Akiba member"}</small></span>
                      </Link>
                      <div className="ak-workspace-member-role"><span className={member.role !== "member" ? "admin" : ""}>{member.role === "group_creator" ? "Group Creator" : member.role === "group_admin" ? "Group Admin" : "Member"}</span>
                      {isGroupCreator && member.role !== "group_creator" && <form action={setGroupAdmin}>
                        <input type="hidden" name="group_id" value={group.id} />
                        <input type="hidden" name="user_id" value={member.user_id} />
                        <input type="hidden" name="action" value={member.role === "group_admin" ? "demote" : "appoint"} />
                        <button type="submit" disabled={!plan || (member.role === "member" && activeGroupAdminCount >= plan.max_group_admins)}>{member.role === "group_admin" ? "Demote" : "Appoint"}</button>
                      </form>}</div>
                    </div>;
                  })}</div>}
                {profilesError && !membersError && <p className="ak-workspace-footnote">Some profile details are temporarily unavailable.</p>}
                {isGroupCreator && <p className="ak-workspace-footnote">You may appoint or demote active members as Group Admins. The launch plan allows {plan?.max_group_admins ?? "—"} Group Admins.</p>}
              </section>
            </div>

            <aside className="ak-workspace-side-column">
              <section className="ak-workspace-card ak-leadership-status" aria-label="Group leadership readiness">
                <div className="ak-workspace-card-heading">
                  <div><span className="ak-section-eyebrow">GOVERNANCE</span><h2>Leadership</h2></div>
                  <span className={`ak-leadership-indicator ${leadershipReady ? "is-ready" : "is-pending"}`}><span aria-hidden="true" />{leadershipReady ? "Ready" : "In progress"}</span>
                </div>
                <div className="ak-leadership-progress" role="img" aria-label={`${activeGroupAdminCount} of ${requiredGroupAdmins} required Group Admins appointed`}>
                  <span style={{ width: `${Math.min(100, (activeGroupAdminCount / Math.max(1, requiredGroupAdmins)) * 100)}%` }} />
                </div>
                <div className="ak-leadership-count"><strong>{activeGroupAdminCount} of {requiredGroupAdmins}</strong><span>required Group Admins appointed</span></div>
                <p>{leadershipReady ? "The required leadership team is in place." : "Contributions remain disabled until the required Group Admins are appointed."}</p>
                {isGroupCreator && !leadershipReady && <Link className="ak-finance-inline-link" href={`/workspace/groups/${group.id}/membership`}>Manage group leadership →</Link>}
              </section>
              <section className="ak-workspace-card ak-overview-next-step">
                <span className="ak-section-eyebrow">SUGGESTED NEXT STEP</span>
                {group.status !== "active" ? <><h2>Review group records</h2><p>This group is inactive. Its historical information remains available.</p><Link className="ak-finance-inline-link" href={`/workspace/groups/${group.id}/finances`}>Review finances →</Link></>
                  : isGroupCreator && !leadershipReady ? <><h2>Complete group leadership</h2><p>Appoint the required Group Admins before contributions can proceed.</p><Link className="ak-finance-inline-link" href={`/workspace/groups/${group.id}/membership`}>Manage leadership →</Link></>
                  : isGroupCreator && target === null ? <><h2>Set a group target</h2><p>A target helps members understand the group’s shared financial goal.</p><Link className="ak-finance-inline-link" href={`/workspace/groups/${group.id}/settings`}>Open group settings →</Link></>
                  : <><h2>Stay in the conversation</h2><p>Keep members aligned with the latest group discussions.</p><Link className="ak-finance-inline-link" href={`/workspace/groups/${group.id}/chat`}>Open group chat →</Link></>}
              </section>
              <section className="ak-workspace-card ak-workspace-invite"><span className="ak-invite-symbol">＋</span><span className="ak-section-eyebrow">MAKE IT A GROUP EFFORT</span><h2>Bring your people in</h2><p>Invite people, view the membership directory and manage group roles from the Membership area.</p><Link className="ak-membership-open-link" href={`/workspace/groups/${group.id}/membership`}>Open Membership →</Link></section>
              <section className="ak-workspace-card"><div className="ak-workspace-card-heading"><div><span className="ak-section-eyebrow">AT A GLANCE</span><h2>About this group</h2></div></div><dl className="ak-workspace-details">
                <div><dt>Group type</dt><dd>{purposeLabel}</dd></div>
                <div><dt>Category</dt><dd>{categoryLabel}</dd></div>
                {group.purpose === "event" && group.event_location && <div><dt>Location</dt><dd>{group.event_location}</dd></div>}
                {group.purpose === "event" && group.event_date && <div><dt>Event date</dt><dd>{formatDate(group.event_date)}</dd></div>}
                {group.deadline && <div><dt>Deadline</dt><dd>{formatDate(group.deadline)}</dd></div>}
                {target !== null && <div><dt>Target amount</dt><dd>{money(target, group.currency_code)}</dd></div>}
                <div><dt>Currency</dt><dd>{group.currency_code}</dd></div><div><dt>Created</dt><dd>{formatDate(group.created_at)}</dd></div>
              </dl></section>
            </aside>
          </div>
          <footer className="ak-footer"><span className="ak-footer-attribution">Akiba · A Globe Technologies product · Globe Software Division</span><span>Do more, together.</span></footer>
        </div>
      </section>
    </main>
  );
}
