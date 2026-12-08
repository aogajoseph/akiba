"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type WithdrawalApproval = {
  approverId: string;
  approverLabel: string;
  decision: "approved" | "rejected";
  decidedAt: string;
  rejectionReason: string | null;
};

type WithdrawalApprover = {
  userId: string;
  label: string;
  approval: WithdrawalApproval | null;
};

type WithdrawalRequest = {
  id: string;
  initiatorId: string;
  initiatorLabel: string;
  currencyCode: string;
  recipientAmountMinor: number;
  akibaFeeMinor: number;
  providerFeeMinor: number;
  totalDebitMinor: number;
  recipientName: string;
  destinationLabel: string;
  reason: string;
  status: string;
  createdAt: string;
  quoteExpiresAt: string | null;
  stagingDeadlineAt: string | null;
  resolutionNote: string | null;
};

type WithdrawalFlag = {
  id: string;
  memberId: string;
  memberLabel: string;
  reason: string;
  status: string;
  createdAt: string;
};

type Props = {
  groupId: string;
  currencyCode: string;
  currentUserId: string;
  isCreator: boolean;
  isGroupAdmin: boolean;
  isOrdinaryMember: boolean;
  groupActive: boolean;
  leadershipReady: boolean;
  sandboxEnabled: boolean;
  request: WithdrawalRequest | null;
  approvers: WithdrawalApprover[];
  flags: WithdrawalFlag[];
  loadError: boolean;
};

const unresolvedStatuses = new Set([
  "pending_approval",
  "approved",
  "staging",
  "payout_queued",
  "payout_submitted",
  "payout_processing",
  "reconciliation_required",
  "processing",
  "failed_pending_reconciliation",
]);

const statusCopy: Record<string, string> = {
  pending_approval: "Awaiting Group Admin approvals",
  approved: "Approved — awaiting staging",
  staging: "In the configured staging period",
  payout_queued: "Queued for sandbox payout processing",
  payout_submitted: "Payout instruction submitted",
  payout_processing: "Payout processing",
  reconciliation_required: "Payout requires reconciliation",
  processing: "Processing",
  completed: "Completed — provider confirmation received",
  rejected: "Request rejected",
  cancelled: "Request cancelled",
  cancelled_flagged: "Request cancelled after review",
  failed_pending_reconciliation: "Failed — reconciliation required",
  failed: "Payout failed and reconciled",
};

function formatMoney(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minor / 100);
  } catch {
    return currency + " " + (minor / 100).toLocaleString("en");
  }
}

function formatDate(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

export default function WithdrawalPanel(props: Props) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [destinationLabel, setDestinationLabel] = useState("");
  const [reason, setReason] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [flagReason, setFlagReason] = useState("");
  const [flagBusy, setFlagBusy] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clockNow, setClockNow] = useState<number | null>(null);
  const [modalMode, setModalMode] = useState<"withdraw" | "approve" | null>(null);

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const request = props.request;
  const unresolved = Boolean(request && unresolvedStatuses.has(request.status));
  const myApproval = props.approvers.find((approver) => approver.userId === props.currentUserId)?.approval ?? null;
  const canDecide = Boolean(
    request &&
    request.status === "pending_approval" &&
    props.isGroupAdmin &&
    props.approvers.some((approver) => approver.userId === props.currentUserId) &&
    !myApproval
  );
  const approvedCount = props.approvers.filter((approver) => approver.approval?.decision === "approved").length;
  const rejectedCount = props.approvers.filter((approver) => approver.approval?.decision === "rejected").length;
  const rejectedApproval = props.approvers.find((approver) => approver.approval?.decision === "rejected");
  const activeFlags = props.flags.filter((flag) => flag.status === "active");
  const myActiveFlag = activeFlags.find((flag) => flag.memberId === props.currentUserId) ?? null;
  const flaggingOpen = Boolean(
    request &&
    request.status === "staging" &&
    request.stagingDeadlineAt &&
    clockNow !== null && new Date(request.stagingDeadlineAt).getTime() > clockNow
  );
  const canFlag = Boolean(flaggingOpen && props.isOrdinaryMember && !myActiveFlag);
  const canCancel = Boolean(
    request &&
    request.initiatorId === props.currentUserId &&
    props.isCreator &&
    ["pending_approval", "staging", "payout_queued"].includes(request.status)
  );

  useEffect(() => {
    const openWorkflow = (event: Event) => {
      const mode = (event as CustomEvent<"withdraw" | "approve">).detail;
      if (mode === "withdraw" && props.isCreator && props.groupActive && props.leadershipReady && !unresolved) setModalMode("withdraw");
      if (mode === "approve" && props.isGroupAdmin && canDecide) setModalMode("approve");
    };
    window.addEventListener("akiba-finance-open-withdrawal", openWorkflow);
    return () => window.removeEventListener("akiba-finance-open-withdrawal", openWorkflow);
  }, [props.isCreator, props.groupActive, props.leadershipReady, props.isGroupAdmin, unresolved, canDecide]);

  async function createRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const parsedAmount = Number(amount);
    if (!Number.isSafeInteger(parsedAmount) || parsedAmount < 1 || parsedAmount > 250000) {
      setError("Enter a whole KES amount between 1 and 250,000.");
      return;
    }
    if (!recipientName.trim() || !destinationLabel.trim() || !reason.trim()) {
      setError("Complete the recipient, sandbox destination label and withdrawal purpose.");
      return;
    }

    const key = idempotencyKey ?? crypto.randomUUID();
    setIdempotencyKey(key);
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { data, error: rpcError } = await supabase.rpc("akiba_create_sandbox_withdrawal_request", {
        p_group_id: props.groupId,
        p_recipient_amount_minor: String(parsedAmount * 100),
        p_recipient_name: recipientName.trim(),
        p_destination_label: destinationLabel.trim(),
        p_reason: reason.trim(),
        p_idempotency_key: key,
      });
      if (rpcError) throw rpcError;
      if (!data) throw new Error("Akiba did not return a withdrawal request reference.");
      setNotice("Sandbox withdrawal request created. No payout has been sent.");
      setAmount("");
      setRecipientName("");
      setDestinationLabel("");
      setReason("");
      setIdempotencyKey(null);
      setModalMode(null);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the withdrawal request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(decision: "approved" | "rejected") {
    if (!request || decisionBusy) return;
    if (decision === "rejected" && !rejectionReason.trim()) {
      setError("Enter a reason before rejecting this request.");
      return;
    }
    setDecisionBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc("akiba_decide_withdrawal_request", {
        p_withdrawal_request_id: request.id,
        p_decision: decision,
        p_rejection_reason: decision === "rejected" ? rejectionReason.trim() : null,
      });
      if (rpcError) throw rpcError;
      setNotice(decision === "approved" ? "Your approval has been recorded." : "Your rejection has been recorded.");
      setRejectionReason("");
      setModalMode(null);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not record your decision.");
    } finally {
      setDecisionBusy(false);
    }
  }

  async function flagWithdrawal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request || flagBusy || !flagReason.trim()) return;
    setFlagBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc("akiba_flag_withdrawal", {
        p_withdrawal_request_id: request.id,
        p_reason: flagReason.trim(),
      });
      if (rpcError) throw rpcError;
      setFlagReason("");
      setNotice("Your concern has been recorded for this withdrawal.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not flag this withdrawal.");
    } finally {
      setFlagBusy(false);
    }
  }

  async function removeFlag(flagId: string) {
    if (flagBusy) return;
    setFlagBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc("akiba_remove_withdrawal_flag", {
        p_flag_id: flagId,
      });
      if (rpcError) throw rpcError;
      setNotice("Your flag has been removed.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove your flag.");
    } finally {
      setFlagBusy(false);
    }
  }

  async function cancelRequest() {
    if (!request || cancelBusy || !canCancel) return;
    const confirmed = window.confirm(
      "Cancel this withdrawal request? The group reservation will be released if the backend confirms that no payout has been submitted or has an uncertain outcome."
    );
    if (!confirmed) return;
    setCancelBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc("akiba_cancel_withdrawal_request", {
        p_withdrawal_request_id: request.id,
      });
      if (rpcError) throw rpcError;
      setNotice("The withdrawal request was cancelled and its reservation released.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel this withdrawal request.");
    } finally {
      setCancelBusy(false);
    }
  }

  return (
    <section id="ak-finance-withdrawal" className="ak-workspace-card ak-finance-withdrawal" aria-labelledby="ak-finance-withdrawal-title">
      <div className="ak-workspace-card-heading ak-finance-section-heading">
        <div>
          
          <h2 id="ak-finance-withdrawal-title">Pending withdrawals</h2>
          
        </div>
      </div>

      {props.loadError ? (
        <div className="ak-workspace-empty">
          <strong>Withdrawal workflow couldn’t be loaded</strong>
          <p>Refresh the page to try again. No withdrawal balance has been estimated.</p>
        </div>
      ) : request ? (
        <div className="ak-finance-withdrawal-request">
          <div className="ak-finance-withdrawal-topline">
            <div>
              <span className="ak-section-eyebrow">LATEST REQUEST</span>
              <strong>{statusCopy[request.status] ?? request.status.replace(/_/g, " ")}</strong>
              <small>Requested {formatDate(request.createdAt)} · Ref {request.id}</small>
            </div>
            <span className={"ak-finance-withdrawal-status " + (unresolved ? "pending" : request.status === "completed" ? "success" : "terminal")}>
              {unresolved ? "In progress" : request.status === "completed" ? "Completed" : "Resolved"}
            </span>
          </div>

          <div className="ak-finance-withdrawal-details">
            <div><small>Recipient</small><strong>{request.recipientName}</strong></div>
            <div><small>Recipient amount</small><strong>{formatMoney(request.recipientAmountMinor, request.currencyCode)}</strong></div>
            <div><small>Akiba fee</small><strong>{formatMoney(request.akibaFeeMinor, request.currencyCode)}</strong></div>
            <div><small>Provider fee</small><strong>{formatMoney(request.providerFeeMinor, request.currencyCode)}</strong></div>
            <div><small>{unresolved ? "Reserved group deduction" : "Group deduction"}</small><strong>{formatMoney(request.totalDebitMinor, request.currencyCode)}</strong></div>
            <div><small>Initiated by</small><strong>{request.initiatorLabel}</strong></div>
          </div>

          <div className="ak-finance-withdrawal-purpose">
            <small>Purpose</small>
            <p>{request.reason}</p>
            <small>Destination reference: {request.destinationLabel || "Not available"}</small>
            <small>Quote expires: {formatDate(request.quoteExpiresAt)}</small>
          </div>

          {props.approvers.length > 0 && (
            <div className="ak-finance-approval-tracker">
              <div className="ak-finance-approval-heading">
                <strong>Group Admin approvals</strong>
                <span>{approvedCount} of {props.approvers.length} approved{rejectedCount > 0 ? ` · ${rejectedCount} rejected` : ""}</span>
              </div>
              <ul>
                {props.approvers.map((approver) => (
                  <li key={approver.userId}>
                    <span>{approver.label}</span>
                    <span className={"ak-finance-approval-state " + (approver.approval?.decision ?? "waiting")}>
                      {approver.approval?.decision === "approved" ? "Approved" : approver.approval?.decision === "rejected" ? "Rejected" : "Awaiting decision"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {request.status === "pending_approval" && props.approvers.length === 0 && (
            <p className="ak-finance-reconciliation-note">No approval roster is available for this request. Approval actions are disabled until the request is reviewed.</p>
          )}

          {request.status === "pending_approval" && modalMode === "approve" && (
            <div className="ak-finance-modal-backdrop" role="presentation"><section className="ak-finance-modal" role="dialog" aria-modal="true" aria-labelledby="ak-finance-approval-modal-title"><button type="button" className="ak-finance-modal-close" aria-label="Close" onClick={() => setModalMode(null)}>×</button><h2 id="ak-finance-approval-modal-title">Review withdrawal request</h2><div className="ak-finance-approval-actions">
              {canDecide ? (
                <>
                  <p>Your decision is recorded against this request’s frozen approval roster.</p>
                  <div className="ak-finance-approval-buttons">
                    <button type="button" className="ak-finance-primary-button" disabled={decisionBusy} onClick={() => decide("approved")}>
                      {decisionBusy ? "Saving…" : "Approve request"}
                    </button>
                  </div>
                  <label htmlFor="ak-finance-rejection-reason">Rejection reason</label>
                  <textarea id="ak-finance-rejection-reason" rows={2} maxLength={500} value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} placeholder="Explain why this request should not proceed." />
                  <button type="button" className="ak-finance-secondary-button" disabled={decisionBusy || !rejectionReason.trim()} onClick={() => decide("rejected")}>
                    Reject request
                  </button>
                </>
              ) : myApproval ? (
                <p>Your {myApproval.decision} decision was recorded on {formatDate(myApproval.decidedAt)}.</p>
              ) : props.isCreator ? (
                <p>The Group Creator cannot approve their own request. The appointed Group Admins must review it.</p>
              ) : (
                <p>Only Group Admins included in the request-time approval roster can approve or reject this request.</p>
              )}
            </div></section></div>
          )}

          {request.status === "staging" && request.stagingDeadlineAt && (
            <p className="ak-finance-staging-note">Staging deadline: {formatDate(request.stagingDeadlineAt)}. The request remains reserved during this review period.</p>
          )}

          {request.status === "staging" && (
            <div className="ak-finance-member-flags">
              <div className="ak-finance-flag-heading">
                <strong>Member concerns</strong>
                <span>{activeFlags.length} active {activeFlags.length === 1 ? "flag" : "flags"}</span>
              </div>
              {activeFlags.length > 0 ? (
                <ul>
                  {activeFlags.map((flag) => (
                    <li key={flag.id}>
                      <div><strong>{flag.memberLabel}</strong><p>{flag.reason}</p><small>Raised {formatDate(flag.createdAt)}</small></div>
                      {flag.memberId === props.currentUserId && (
                        <button type="button" className="ak-finance-text-button" disabled={flagBusy} onClick={() => removeFlag(flag.id)}>
                          {flagBusy ? "Saving…" : "Remove my flag"}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ak-finance-flag-empty">No active member concerns have been raised.</p>
              )}
              {canFlag && (
                <form className="ak-finance-flag-form" onSubmit={flagWithdrawal}>
                  <label htmlFor="ak-finance-flag-reason">Raise a concern about this withdrawal</label>
                  <textarea
                    id="ak-finance-flag-reason"
                    rows={2}
                    maxLength={500}
                    value={flagReason}
                    onChange={(event) => setFlagReason(event.target.value)}
                    placeholder="Explain the concern so the Group Creator can review it."
                    required
                  />
                  <button type="submit" className="ak-finance-secondary-button" disabled={flagBusy || !flagReason.trim()}>
                    {flagBusy ? "Submitting…" : "Flag this withdrawal"}
                  </button>
                </form>
              )}
              {myActiveFlag && <p className="ak-finance-flag-own-note">You have an active flag on this request. You can remove it while the staging window remains open.</p>}
              {!flaggingOpen && <p className="ak-finance-flag-own-note">The member flagging window has closed.</p>}
              {!props.isOrdinaryMember && <p className="ak-finance-flag-own-note">Only active ordinary group members can raise a flag. Group Creators and Group Admins cannot flag requests.</p>}
            </div>
          )}

          {canCancel && (
            <div className="ak-finance-cancel-actions">
              <div><strong>Cancel this request</strong><p>You can cancel before payout submission. The backend will refuse cancellation if a payout has already been submitted or its outcome is uncertain.</p></div>
              <button type="button" className="ak-finance-secondary-button" disabled={cancelBusy} onClick={cancelRequest}>
                {cancelBusy ? "Cancelling…" : "Cancel withdrawal request"}
              </button>
            </div>
          )}
          {request.status === "reconciliation_required" || request.status === "failed_pending_reconciliation" ? (
            <p className="ak-finance-reconciliation-note">The payout outcome is not yet reconciled. The reservation must remain in place until the backend confirms the final outcome.</p>
          ) : null}
          {request.resolutionNote && <p className="ak-finance-resolution-note">{request.resolutionNote}</p>}
          {rejectedApproval?.approval?.rejectionReason && (
            <p className="ak-finance-resolution-note">Rejection reason: {rejectedApproval.approval.rejectionReason}</p>
          )}
        </div>
      ) : (
        <div className="ak-workspace-empty">
          <strong>No withdrawal requests yet</strong>
          
        </div>
      )}

      {!props.loadError && !unresolved && props.isCreator && modalMode === "withdraw" && (
        !props.groupActive ? (
          <div className="ak-finance-disabled"><strong>This group has been deactivated</strong><p>New withdrawal requests are disabled.</p></div>
        ) : !props.leadershipReady ? (
          <div className="ak-finance-disabled"><strong>Group leadership is not yet established</strong><p>Appoint the required Group Admins before requesting a withdrawal.</p></div>
        ) : !props.sandboxEnabled || props.currencyCode !== "KES" ? (
          <div className="ak-finance-disabled"><strong>Sandbox withdrawal requests are not enabled here</strong><p>This workflow is available only for KES groups in the configured sandbox environment.</p></div>
        ) : (
          <div className="ak-finance-modal-backdrop" role="presentation"><section className="ak-finance-modal" role="dialog" aria-modal="true" aria-labelledby="ak-finance-withdrawal-modal-title"><button type="button" className="ak-finance-modal-close" aria-label="Close" onClick={() => setModalMode(null)}>×</button><h2 id="ak-finance-withdrawal-modal-title">New withdrawal request</h2><form className="ak-finance-withdrawal-form" onSubmit={createRequest}>
            <div className="ak-finance-withdrawal-form-heading">
              <strong>Start a withdrawal request</strong>
              <span>KES only · 1–250,000</span>
            </div>
            <label htmlFor="ak-finance-withdrawal-amount">Recipient amount (KES)</label>
            <input id="ak-finance-withdrawal-amount" type="number" inputMode="numeric" min="1" max="250000" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} required />
            <label htmlFor="ak-finance-withdrawal-recipient">Recipient name</label>
            <input id="ak-finance-withdrawal-recipient" type="text" maxLength={160} value={recipientName} onChange={(event) => setRecipientName(event.target.value)} required />
            <label htmlFor="ak-finance-withdrawal-destination">Destination reference</label>
            <input id="ak-finance-withdrawal-destination" type="text" minLength={3} maxLength={48} pattern="[A-Za-z0-9][A-Za-z0-9 _.-]{2,47}" value={destinationLabel} onChange={(event) => setDestinationLabel(event.target.value)} placeholder="e.g. TEST-RECIPIENT-01" required />
            <label htmlFor="ak-finance-withdrawal-reason">Withdrawal purpose</label>
            <textarea id="ak-finance-withdrawal-reason" rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} required />
            <div className="ak-finance-withdrawal-quote">
              <span>Estimated fees</span>
              <strong>0 KES fees</strong>
              <small>Final processing remains subject to provider confirmation.</small>
            </div>
            <button className="ak-finance-primary-button" type="submit" disabled={submitting}>
              {submitting ? "Creating request…" : "Submit for Group Admin approval"}
            </button>
          </form></section></div>
        )
      )}

      {unresolved && props.isCreator && (
        <p className="ak-finance-request-lock">This group already has an unresolved withdrawal request. A second request cannot be created until the current one is resolved.</p>
      )}
      {notice && <p className="ak-finance-success" role="status">{notice}</p>}
      {error && <p className="ak-finance-error" role="alert">{error}</p>}
    </section>
  );
}
