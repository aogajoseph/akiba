import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOut } from "@/app/auth-actions";
import { createClient } from "@/lib/supabase/server";
import NotificationRealtime from "@/app/workspace/notification-realtime";
import NotificationBell from "@/app/workspace/notification-bell";
import MessageBell from "@/app/workspace/message-bell";
import WorkspaceHeader from "@/app/workspace/workspace-header";
import NotificationSidebarLink from "@/app/workspace/notification-sidebar-link";
import MessagesSidebarLink from "@/app/workspace/messages-sidebar-link";
import FinancePanel from "./finance-panel";
import WithdrawalPanel from "./withdrawal-panel";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import ChatBubbleOutlineOutlinedIcon from "@mui/icons-material/ChatBubbleOutlineOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";

type Props = { params: Promise<{ groupId: string }> };
type PostedTransaction = {
  id: string;
  reference: string;
  description: string;
  currency_code: string;
  transaction_type: string;
  effective_at: string;
  created_by: string | null;
  actor_label: string;
  amount_minor: number;
};

function initials(value: string) {
  return value.trim().split(/\\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}
function money(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minor / 100);
  } catch {
    return currency + " " + (minor / 100).toLocaleString("en");
  }
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export default async function GroupFinancesPage({ params }: Props) {
  const { groupId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: group, error: groupError }, { data: profile }] = await Promise.all([
    supabase.from("akiba_groups").select("id,name,currency_code,target_amount,group_image_path,group_plan_code,status,scheduled_delete_at,created_by").eq("id", groupId).maybeSingle(),
    supabase.from("akiba_profiles").select("username,display_name,avatar_path").eq("user_id", user.id).maybeSingle(),
  ]);
  if (groupError || !group) notFound();
  if (!profile?.display_name?.trim()) redirect("/onboarding");

  const [{ data: membership }, { data: leadershipMembers }, { data: groupPlan }] = await Promise.all([
    supabase.from("akiba_group_memberships").select("status,role").eq("group_id", group.id).eq("user_id", user.id).maybeSingle(),
    supabase.from("akiba_group_memberships").select("role").eq("group_id", group.id).eq("status", "active"),
    supabase.from("akiba_group_plan_entitlements").select("required_group_admins").eq("plan_code", group.group_plan_code).maybeSingle(),
  ]);
  if (!membership || membership.status !== "active") notFound();
  const isCreator = group.created_by === user.id && membership.role === "group_creator";
  const activeGroupAdminCount = (leadershipMembers ?? []).filter((member) => member.role === "group_admin").length;
  const activeGroupCreatorCount = (leadershipMembers ?? []).filter((member) => member.role === "group_creator").length;
  const requiredGroupAdmins = Math.max(groupPlan?.required_group_admins ?? 3, 3);
  const leadershipReady = Boolean(groupPlan) && activeGroupCreatorCount === 1 && activeGroupAdminCount >= requiredGroupAdmins;

  const loadPostedTransactions = async () => {
    const rows: Array<{
      id: string;
      reference: string;
      description: string;
      currency_code: string;
      transaction_type: string;
      effective_at: string;
      created_by: string | null;
    }> = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("akiba_financial_transactions")
        .select("id,reference,description,currency_code,transaction_type,effective_at,created_by")
        .eq("group_id", group.id)
        .order("effective_at", { ascending: false })
        .range(offset, offset + 999);
      if (error) return { data: null, error };
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    return { data: rows, error: null };
  };
  const loadGroupFundsEntries = async () => {
    const rows: Array<{ transaction_id: string; amount_minor: number; direction: string }> = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("akiba_financial_ledger_entries")
        .select("transaction_id,amount_minor,direction")
        .eq("group_id", group.id)
        .eq("account_code", "group_funds")
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (error) return { data: null, error };
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    return { data: rows, error: null };
  };
  const [
    { data: transactions, error: transactionError },
    { data: ledgerLines, error: ledgerError },
  ] = await Promise.all([loadPostedTransactions(), loadGroupFundsEntries()]);

  const groupFundsByTransaction = new Map<string, number>();
  for (const line of ledgerLines ?? []) {
    const signedAmount = Number(line.amount_minor) * (line.direction === "credit" ? 1 : -1);
    groupFundsByTransaction.set(line.transaction_id, (groupFundsByTransaction.get(line.transaction_id) ?? 0) + signedAmount);
  }
  const postedRows = (transactions ?? []).filter((transaction) => groupFundsByTransaction.has(transaction.id));
  const actorIds = Array.from(new Set(postedRows.map((transaction) => transaction.created_by).filter((id): id is string => Boolean(id))));
  const { data: actorProfiles } = actorIds.length
    ? await supabase.from("akiba_profiles").select("user_id,display_name,username").in("user_id", actorIds)
    : { data: [] };
  const actorLabels = new Map((actorProfiles ?? []).map((actor) => [
    actor.user_id,
    actor.display_name?.trim() || (actor.username ? "@" + actor.username : "Group member"),
  ]));
  const history: PostedTransaction[] = postedRows.map((transaction) => ({
    ...transaction,
    actor_label: transaction.created_by ? actorLabels.get(transaction.created_by) ?? "Group member" : "Group member",
    amount_minor: groupFundsByTransaction.get(transaction.id) ?? 0,
  }));
  const postedContributions = history.filter((item) => item.transaction_type === "contribution");
  const totalMinor = postedContributions.reduce((sum, item) => sum + item.amount_minor, 0);
  const postedWithdrawals = history.filter((item) => item.transaction_type === "withdrawal");
  const totalWithdrawalsMinor = postedWithdrawals.reduce((sum, item) => sum + Math.abs(item.amount_minor), 0);
  const groupFundsBalanceMinor = history.reduce((sum, item) => sum + item.amount_minor, 0);
  const targetMinor = group.target_amount === null ? null : Math.round(Number(group.target_amount) * 100);
  const targetProgress = targetMinor && targetMinor > 0 ? Math.min(100, Math.round((totalMinor / targetMinor) * 100)) : 0;

  const unresolvedWithdrawalStatuses = new Set([
    "pending_approval", "approved", "staging", "payout_queued", "payout_submitted",
    "payout_processing", "reconciliation_required", "processing", "failed_pending_reconciliation",
  ]);
  const { data: withdrawalRows, error: withdrawalError } = await supabase
    .from("akiba_withdrawal_requests")
    .select("id,initiator_id,currency_code,recipient_amount_minor,akiba_fee_minor,provider_fee_minor,total_debit_minor,recipient_name,destination_snapshot,reason,status,approval_version,created_at,quote_expires_at,staging_deadline_at,resolution_note")
    .eq("group_id", group.id)
    .order("created_at", { ascending: false })
    .limit(10);
  const selectedWithdrawal = (withdrawalRows ?? []).find((item) => unresolvedWithdrawalStatuses.has(item.status))
    ?? (withdrawalRows ?? [])[0]
    ?? null;

  let withdrawalRosterRows: Array<{ admin_user_id: string }> = [];
  let withdrawalApprovalRows: Array<{ approver_id: string; decision: "approved" | "rejected"; decided_at: string; rejection_reason: string | null }> = [];
  let withdrawalFlagRows: Array<{ id: string; member_id: string; reason: string; status: string; created_at: string }> = [];
  let withdrawalRosterError: unknown = null;
  let withdrawalApprovalsError: unknown = null;
  let withdrawalFlagsError: unknown = null;
  if (selectedWithdrawal) {
    const [rosterResult, approvalsResult, flagsResult] = await Promise.all([
      supabase.from("akiba_withdrawal_approval_roster")
        .select("admin_user_id")
        .eq("withdrawal_request_id", selectedWithdrawal.id)
        .order("snapshotted_at", { ascending: true }),
      supabase.from("akiba_withdrawal_approvals")
        .select("approver_id,decision,decided_at,rejection_reason")
        .eq("withdrawal_request_id", selectedWithdrawal.id)
        .eq("approval_version", selectedWithdrawal.approval_version)
        .order("decided_at", { ascending: true }),
      supabase.from("akiba_withdrawal_flags")
        .select("id,member_id,reason,status,created_at")
        .eq("withdrawal_request_id", selectedWithdrawal.id)
        .order("created_at", { ascending: true }),
    ]);
    withdrawalRosterRows = rosterResult.data ?? [];
    withdrawalApprovalRows = (approvalsResult.data ?? []) as typeof withdrawalApprovalRows;
    withdrawalFlagRows = flagsResult.data ?? [];
    withdrawalRosterError = rosterResult.error;
    withdrawalApprovalsError = approvalsResult.error;
    withdrawalFlagsError = flagsResult.error;
  }
  const workflowActorIds = Array.from(new Set([
    ...(selectedWithdrawal ? [selectedWithdrawal.initiator_id] : []),
    ...withdrawalRosterRows.map((item) => item.admin_user_id),
    ...withdrawalFlagRows.map((item) => item.member_id),
  ]));
  const workflowProfilesResult = workflowActorIds.length
    ? await supabase.from("akiba_profiles").select("user_id,display_name,username").in("user_id", workflowActorIds)
    : null;
  const workflowProfiles = workflowProfilesResult?.data ?? [];
  const workflowLabels = new Map((workflowProfiles ?? []).map((item) => [
    item.user_id,
    item.display_name?.trim() || (item.username ? "@" + item.username : "Group member"),
  ]));
  const workflowApprovers = withdrawalRosterRows.map((roster) => {
    const approval = withdrawalApprovalRows.find((item) => item.approver_id === roster.admin_user_id) ?? null;
    return {
      userId: roster.admin_user_id,
      label: workflowLabels.get(roster.admin_user_id) ?? "Group Admin",
      approval: approval ? {
        approverId: approval.approver_id,
        approverLabel: workflowLabels.get(approval.approver_id) ?? "Group Admin",
        decision: approval.decision,
        decidedAt: approval.decided_at,
        rejectionReason: approval.rejection_reason,
      } : null,
    };
  });
  const withdrawalFlags = withdrawalFlagRows.map((flag) => ({
    id: flag.id,
    memberId: flag.member_id,
    memberLabel: workflowLabels.get(flag.member_id) ?? "Group member",
    reason: flag.reason,
    status: flag.status,
    createdAt: flag.created_at,
  }));
  const destinationSnapshot = selectedWithdrawal?.destination_snapshot as Record<string, unknown> | null;
  const withdrawalRequestView = selectedWithdrawal ? {
    id: selectedWithdrawal.id,
    initiatorId: selectedWithdrawal.initiator_id,
    initiatorLabel: workflowLabels.get(selectedWithdrawal.initiator_id) ?? "Group Creator",
    currencyCode: selectedWithdrawal.currency_code,
    recipientAmountMinor: Number(selectedWithdrawal.recipient_amount_minor),
    akibaFeeMinor: Number(selectedWithdrawal.akiba_fee_minor),
    providerFeeMinor: Number(selectedWithdrawal.provider_fee_minor),
    totalDebitMinor: Number(selectedWithdrawal.total_debit_minor),
    recipientName: selectedWithdrawal.recipient_name,
    destinationLabel: typeof destinationSnapshot?.destination_label === "string" ? destinationSnapshot.destination_label : "",
    reason: selectedWithdrawal.reason,
    status: selectedWithdrawal.status,
    createdAt: selectedWithdrawal.created_at,
    quoteExpiresAt: selectedWithdrawal.quote_expires_at,
    stagingDeadlineAt: selectedWithdrawal.staging_deadline_at,
    resolutionNote: selectedWithdrawal.resolution_note,
  } : null;
  const withdrawalLoadError = Boolean(withdrawalError || withdrawalRosterError || withdrawalApprovalsError || withdrawalFlagsError);
  const avatarUrl = profile.avatar_path ? supabase.storage.from("avatars").getPublicUrl(profile.avatar_path).data.publicUrl : null;
  const sandboxEnabled = process.env.MPESA_ENVIRONMENT === "sandbox" &&
    process.env.MPESA_SANDBOX_COLLECTION_ENABLED === "true" &&
    group.currency_code === "KES";
  const readError = Boolean(transactionError || ledgerError);

  return (
    <main className="ak-dashboard ak-workspace-app">
      <NotificationRealtime />

      <section className="ak-main">
        <WorkspaceHeader displayName={profile.display_name} username={profile.username} avatarUrl={avatarUrl} controls={<><NotificationBell /><MessageBell /></>} />

        <div className="ak-dashboard-content ak-workspace-content">
          <section className="ak-finance-heading" aria-labelledby="ak-finance-page-title">
            <div className="ak-finance-heading-copy">
              <Link className="ak-workspace-back" href={`/workspace/groups/${group.id}`}>← Back to {group.name}</Link>
              <span className="ak-section-eyebrow">YOUR GROUP’S MONEY</span>
              <h1 id="ak-finance-page-title">Group finances</h1>
              <p>See what has come in, what has gone out, and every transaction recorded for your group.</p>
            </div>
            <div className="ak-finance-heading-meta">
              <span className="ak-finance-currency">{group.currency_code}</span>
              <small>Group currency</small>
            </div>
          </section>

          <nav className="ak-group-tabs" aria-label="Group workspace">
            <Link href={`/workspace/groups/${group.id}`}><DashboardOutlinedIcon />Overview</Link>
            <Link className="active" aria-current="page" href={`/workspace/groups/${group.id}/finances`}><AccountBalanceWalletOutlinedIcon />Finances</Link>
            <Link href={`/workspace/groups/${group.id}/membership`}><GroupsOutlinedIcon />Membership</Link>
            <Link className="" href={`/workspace/groups/${group.id}/chat`}><ChatBubbleOutlineOutlinedIcon />Chat</Link>
            {isCreator ?             <Link href={`/workspace/groups/${group.id}/settings`}><SettingsOutlinedIcon />Settings</Link> :             <span aria-disabled="true" title="Only the Group Creator can access group settings"><SettingsOutlinedIcon />Settings</span>}
          </nav>

          {group.status !== "active" && <div className="ak-workspace-card ak-group-deactivated-banner">
            <strong>This group has been deactivated.</strong>
            <p>New contributions and withdrawals are disabled. Historical financial records remain available during the retention period.</p>
            {group.scheduled_delete_at && <small>Scheduled deletion: {formatDate(group.scheduled_delete_at)}</small>}
          </div>}

          <section className="ak-finance-summary" aria-label="Group finance overview">
            <article className="ak-workspace-summary-card ak-finance-summary-card">
              <span className="ak-finance-summary-icon contributions" aria-hidden="true">↗</span>
              <div><small>Confirmed contributions</small><strong>{readError ? "—" : money(totalMinor, group.currency_code)}</strong><span>{postedContributions.length} posted contributions</span></div>
            </article>
            <article className="ak-workspace-summary-card ak-finance-summary-card">
              <span className="ak-finance-summary-icon withdrawals" aria-hidden="true">↙</span>
              <div><small>Completed withdrawals</small><strong>{readError ? "—" : money(totalWithdrawalsMinor, group.currency_code)}</strong><span>{postedWithdrawals.length} posted withdrawals</span></div>
            </article>
            <article className="ak-workspace-summary-card ak-finance-summary-card">
              <span className="ak-finance-summary-icon transactions" aria-hidden="true">≡</span>
              <div><small>Net posted funds</small><strong>{readError ? "—" : money(groupFundsBalanceMinor, group.currency_code)}</strong><span>Net movement in the group funds ledger</span></div>
            </article>
            <article className="ak-workspace-summary-card ak-finance-summary-card ak-finance-target-card">
              <span className="ak-finance-summary-icon target" aria-hidden="true">◎</span>
              <div>
                <small>Group target</small>
                <strong>{targetMinor === null ? "Not set" : money(targetMinor, group.currency_code)}</strong>
                {targetMinor === null ? <span>A shared goal for this group</span> : <>
                  <span>{targetProgress}% reached through confirmed contributions</span>
                  <span className="ak-finance-target-track" role="progressbar" aria-label="Group target progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={targetProgress}><i style={{ width: targetProgress + "%" }} /></span>
                </>}
              </div>
            </article>
          </section>

          <div className="ak-finance-grid">
            <FinancePanel groupId={group.id} currencyCode={group.currency_code} enabled={sandboxEnabled && group.status === "active"} groupActive={group.status === "active"} leadershipReady={leadershipReady} requiredGroupAdmins={requiredGroupAdmins} />
            <section className="ak-workspace-card ak-finance-history" aria-labelledby="ak-finance-history-title">
              <div className="ak-workspace-card-heading ak-finance-section-heading">
                <div><span className="ak-section-eyebrow">YOUR GROUP’S ACTIVITY</span><h2 id="ak-finance-history-title">Recent transactions</h2><p>A clear record of confirmed money movements, newest first.</p></div>
                <span className="ak-count-pill">{readError ? "Unavailable" : history.length + " transactions"}</span>
              </div>
              {readError ? (
                <div className="ak-workspace-empty"><strong>Transaction history couldn’t be loaded</strong><p>Refresh the page to try again. No balances have been estimated.</p></div>
              ) : history.length === 0 ? (
                <div className="ak-workspace-empty"><strong>Your group’s transactions will appear here</strong><p>Once a contribution or withdrawal is confirmed and posted, you’ll find its details in this activity list.</p></div>
              ) : (
                <div className="ak-finance-table-wrap">
                  <table className="ak-finance-table">
                    <thead><tr><th scope="col">Date</th><th scope="col">Activity</th><th scope="col">Member</th><th scope="col">Reference</th><th scope="col" className="amount">Amount</th></tr></thead>
                    <tbody>
                      {history.map((item) => (
                        <tr key={item.id}>
                          <td><time dateTime={item.effective_at}>{formatDate(item.effective_at)}</time></td>
                          <td><span className={`ak-finance-table-type ${item.amount_minor < 0 ? "debit" : "credit"}`}>{item.transaction_type.replace(/_/g, " ")}</span><strong>{item.description || item.transaction_type.replace(/_/g, " ")}</strong></td>
                          <td>{item.actor_label}</td>
                          <td><span className="ak-finance-reference">{item.reference}</span></td>
                          <td className={`amount ${item.amount_minor < 0 ? "debit" : "credit"}`}>{item.amount_minor < 0 ? "−" : "+"}{money(Math.abs(item.amount_minor), item.currency_code)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
          <WithdrawalPanel
            groupId={group.id}
            currencyCode={group.currency_code}
            currentUserId={user.id}
            isCreator={isCreator}
            isGroupAdmin={membership.role === "group_admin"}
            isOrdinaryMember={membership.role !== "group_admin" && membership.role !== "group_creator"}
            groupActive={group.status === "active"}
            leadershipReady={leadershipReady}
            sandboxEnabled={process.env.MPESA_ENVIRONMENT === "sandbox"}
            request={withdrawalRequestView}
            approvers={workflowApprovers}
            flags={withdrawalFlags}
            loadError={withdrawalLoadError}
          />
          <p className="ak-finance-disclaimer">Akiba does not hold or store group funds or M-Pesa PINs. Payments are processed by the payment provider. Pending, failed, cancelled or unverified payments are not included in the confirmed total.</p>
          <footer className="ak-footer"><span className="ak-footer-attribution">Akiba · A Globe Technologies product · Globe Software Division</span><span>Do more, together.</span></footer>
        </div>
      </section>
    </main>
  );
}
