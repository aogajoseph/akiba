# Stage 8 — Database Security Audit (Initial Findings)

**Project:** Akiba production Supabase project  
**Project ref:** `grqocvyuszapuszxdqfa`  
**Audit date:** 2026-12-12  
**Scope:** Initial read-only database/RLS and Supabase security-advisor inspection. No production schema, data, Auth settings, or application code was changed.

## Executive summary

The initial production database scan found several positive controls, plus two areas requiring follow-up. This is an initial audit record, not a declaration that the database is fully secure.

## Verified controls

- All 43 tables in the `public` schema have Row Level Security enabled.
- No `public` UPDATE policy was found without a `WITH CHECK` clause.
- No `public` SECURITY DEFINER function was found without an explicit `search_path` setting.
- No `public` SECURITY DEFINER function is executable by the `anon` role.
- The 13 public tables reported by the Supabase advisor as having RLS enabled but no policies also have no SELECT, INSERT, UPDATE, or DELETE table privileges for either `anon` or `authenticated`. These tables are therefore inaccessible through those roles under the inspected grants; the absence of policies is deny-by-default, not evidence of public exposure.
- A source-text scan found no authenticated-callable public SECURITY DEFINER function whose definition lacks the text `auth.uid()`. This is only a screening check; it does not prove that each function's authorization predicates are correct.

## Findings requiring follow-up

### 1. Authenticated-callable SECURITY DEFINER functions

Supabase's current security checks report **47 public SECURITY DEFINER functions executable by `authenticated`**. None is executable by `anon`, and all 47 passed the initial textual `auth.uid()` presence screen. These functions run with their owner's database privileges and must be reviewed individually for:
- caller identity and ownership/membership/role checks;
- row scoping and protection against IDOR/BOLA;
- validation of caller-controlled arguments;
- whether the function genuinely needs SECURITY DEFINER;
- explicit and least-privilege EXECUTE grants.

The advisor is a warning pattern, not proof that all 47 are vulnerabilities. Do not blanket-revoke or convert these functions: many appear to implement intentional authenticated workflows, and changing grants blindly could break core group functionality.

### 2. Leaked-password protection disabled

Supabase Auth currently reports leaked-password protection as disabled. This should be evaluated and enabled through the project's Auth configuration after checking the relevant product behavior and user-facing password flow. No hosted Auth setting was changed during this read-only audit.

### 3. Thirteen RLS-enabled tables have no policies

The affected tables are:
- `akiba_finance_notification_recipients`
- `akiba_group_chat_preferences`
- `akiba_group_chat_presence`
- `akiba_group_deletion_records`
- `akiba_group_deletion_storage_jobs`
- `akiba_group_invite_links`
- `akiba_group_lifecycle_audit`
- `akiba_internal_moderators`
- `akiba_payment_attempts`
- `akiba_payment_providers`
- `akiba_payout_attempts`
- `akiba_provider_events`
- `akiba_provider_verifications`

The live grant inspection found no table privileges for `anon` or `authenticated` on these tables. Their current posture is restrictive. We should preserve that unless a reviewed application requirement proves a narrowly scoped policy is needed.

## Initial production scan counts

| Check | Result |
|---|---:|
| Public tables | 43 |
| Public tables with RLS disabled | 0 |
| Public tables with RLS enabled and no policies | 13 |
| Public SECURITY DEFINER functions | 61 |
| Public SECURITY DEFINER functions executable by authenticated | 47 |
| Public SECURITY DEFINER functions executable by anon | 0 |
| Public SECURITY DEFINER functions without explicit search_path | 0 |
| Authenticated-callable definers without textual auth.uid() check | 0 |
| UPDATE policies missing WITH CHECK | 0 |

## Next audit actions

1. Review all 47 authenticated-callable SECURITY DEFINER functions in logical groups (membership/invitations, group administration, reporting/profile, finance/withdrawal, notifications).
2. Separately review the 14 non-authenticated-callable SECURITY DEFINER functions for service-role and trigger-only execution boundaries.
3. Inspect grants and RLS policies for storage objects and Realtime authorization.
4. Review API/server actions for authorization, rate limits, request-size bounds, and service-role client usage.
5. Add regression tests for any confirmed gaps before proposing migrations.

## Important boundary

No blanket grant changes, function rewrites, RLS policy changes, Auth setting changes, or production writes were performed as part of this initial inspection.


## Additional checks completed during Section 1

### Storage and Realtime policy review

- `group-images`, `akiba-group-chat-attachments`, and `akiba-group-report-evidence` buckets are private.
- The `avatars` bucket is public, with image-only MIME types and a 3 MiB size limit; this is a separate public-profile asset boundary.
- Group-image reads are limited to authenticated users who pass `akiba_private.can_access_group_image(name)`; upload, update, and delete rules bind paths to the caller's user ID and validate the expected group-image path format.
- Chat attachment reads and uploads require active membership in an active group; uploads bind the second path segment to the uploader's user ID.
- Report evidence reads require internal moderator authorization.
- Realtime group chat and presence policies bind the topic to an active group and active membership. Typing broadcasts also require the payload user ID to match `auth.uid()`. User notification broadcasts are scoped to the caller's own notification topic.

### Finance/withdrawal function spot checks

Reviewed the live definitions of:
- `akiba_decide_withdrawal_request`: requires a non-initiating active Group Admin in the frozen approval roster and validates the decision input.
- `akiba_flag_withdrawal`: permits only active ordinary members to flag during the staging window.
- `akiba_remove_withdrawal_flag`: permits a member to remove only their own active flag during staging.
- `akiba_create_sandbox_withdrawal_request`: requires the active Group Creator, validates amounts and fields, and checks sandbox provider capabilities.
- `akiba_claim_daraja_sandbox_payouts` and `akiba_claim_daraja_sandbox_payout_for_request`: service-role-only execution, sandbox-only guards, synthetic quote requirements, frozen Admin approval roster checks, and active reservation checks.

### Payout execution boundary verified

The live Daraja provider is enabled for sandbox workflows, but its `payout_submission_enabled` capability is **false**. The payout claim/submission RPCs are not executable by `anon` or `authenticated`; they are granted only to `service_role`. The reviewed claim functions also check `payout_submission_enabled = true` before claiming a payout. This supports the current disabled-payout boundary; no payout setting was changed.

## SECURITY DEFINER review — authenticated-callable group

The live definitions of all **47 authenticated-callable public SECURITY DEFINER functions** were reviewed in logical groups: membership/invitations/group administration, profile/discovery, reporting/moderation, finance/withdrawal, notifications, and chat/presence.

The reviewed functions generally enforce the caller's identity against the relevant target row and group membership/role, validate their workflow inputs, and use a fixed search path. The detailed checks include:
- membership and invitation mutations: group and invitation ownership/recipient checks, active membership, group status, capacity, and block status;
- Group Admin/Creator operations: creator ownership or active role checks, target membership validation, and unresolved-withdrawal safeguards;
- group discovery and profile reads: discoverability filters and viewer-aware contact visibility;
- report submission and evidence: per-user submission throttling, reporter ownership, pending status, storage-path binding, MIME/size bounds, and moderator authorization;
- notifications and chat: per-user row scoping or active group membership checks;
- withdrawal actions: active Group Creator/ordinary-member/Admin role checks, frozen approval roster enforcement, and staging-window state checks.

### Finding 8-DB-01 — discovery invitation username lookup precedes group authorization

**Severity:** Low (authenticated information disclosure; no unauthorized invitation or membership mutation observed).

The live `akiba_create_discovery_group_invitation(uuid,text,text,timestamptz)` implementation looked up `p_username` in `akiba_profiles` before calling `akiba_create_group_invitation`, where active group membership is enforced. An authenticated non-member could therefore distinguish an existing username from a nonexistent one by comparing the function's error responses, even though the subsequent invitation creation was rejected.

A narrowly scoped fix and regression test have been added to this Stage 8 branch:
- migration: `20261212110000_authorize_discovery_invitation_before_username_lookup.sql`;
- regression test: `supabase/tests/search_discovery.test.sql`.

The updated function validates its inputs and checks that the caller is an active member of an active target group before querying the username. The regression test asserts that a non-member receives the authorization error even when probing a syntactically valid but nonexistent username. This fix is **not deployed to production**; it remains subject to CI, review, and the user's merge decision.

No other confirmed authorization bypass was identified in the 47 authenticated-callable function definitions reviewed. This does not replace runtime testing of every role boundary.

## Remaining SECURITY DEFINER functions

The other **14 public SECURITY DEFINER functions** were checked for effective grants:
- `anon`: no EXECUTE privilege;
- `authenticated`: no EXECUTE privilege;
- `service_role`: EXECUTE privilege.

They are therefore not directly callable by ordinary authenticated users or anonymous visitors through the inspected grants. They include internal trigger helpers, password-reset/account-deletion helpers, service-worker routines, M-Pesa contribution posting, and Daraja sandbox callback/claim routines. Their internal logic is being reviewed separately because several are privileged service operations. The two Daraja claim routines were already spot-checked and require sandbox mode, `payout_submission_enabled = true`, an eligible request, a matching active reservation, and unanimous approval by the frozen Admin roster.

## Section 1 status

- Initial public RLS and table-grant review: complete.
- Storage and Realtime authorization-policy review: complete.
- All 47 authenticated-callable SECURITY DEFINER definitions: reviewed; one low-severity information-disclosure issue has a branch-only fix and regression test pending CI.
- The 14 service-role/trigger SECURITY DEFINER functions: implementation and grant review complete; none is executable by `anon` or `authenticated`.
- Leaked-password protection remains disabled in hosted Supabase Auth and requires a separate configuration decision.

Section 1 is **not yet signed off**. The new migration and regression test must pass CI, and the Auth configuration follow-up must be resolved or explicitly recorded as accepted risk.

## Application call-site cross-check — M-Pesa dual-evidence posting

A cross-check of the service-role-only `post_mpesa_contribution` RPC against its application call sites found a separate integration defect to address during the Stage 8 API/server-action review:
- The live function signature requires six arguments, including `p_callback_event_id` and `p_provider_verification_id`.
- The callback and internal reconciliation routes still call the legacy argument shape using `p_provider_result_code`.
- Those routes also do not populate the callback-authentication fields required by the live posting function or insert a matching `akiba_provider_verifications` record.

Consequently, a successful provider status query is not currently converted into the dual-evidence record required by the database posting function; the RPC call cannot satisfy the live contract. This is a contribution-posting reliability/integration issue, not an identified path for unauthorized ledger posting. Do not weaken the database function or restore the legacy signature to make the old route work. The routes, provider verification persistence, idempotency, and regression tests must be reviewed and corrected together before claiming M-Pesa contribution posting is verified.

## Application/API review items queued

- Review all API routes and server actions that use the service-role client, confirming a prior authenticated caller check or a separate high-entropy machine-secret boundary and that every database operation is scoped to that identity.
- Review the contribution status endpoint's per-attempt provider-query throttle for concurrent-request races and abuse amplification.
- Review callback and cron endpoints for payload-size, authentication, replay, retry, and request-rate controls.
- Confirm all current RPC call sites match the live database signatures and that evidence records required by SECURITY DEFINER posting functions are actually created.

### Review of the 14 service-role/trigger SECURITY DEFINER implementations

- `akiba_clear_phone_verification_on_change` is attached only as a `BEFORE UPDATE OF phone_number` trigger on `akiba_user_contacts`; it clears verification when the phone number changes and does not accept caller-supplied row identifiers.
- `akiba_consume_password_reset_limit` normalizes and hashes the email, limits attempts to three per 15-minute window, and removes old limiter rows. Its caller is a server-side password-recovery action using the service-role client; Supabase Auth's own endpoint/IP controls remain a second layer.
- `akiba_prepare_account_deletion` explicitly requires the service-role JWT, rejects unresolved Group Creator/Admin/moderator dependencies, anonymizes identity references, and preserves financial records. The server action derives `p_user_id` from the freshly authenticated caller and enforces recent sign-in before invoking it.
- `akiba_verify_group_image_cleanup_secret` compares the supplied secret with the Vault secret; it is service-role-only and is called by the cleanup Edge Function after checking the dedicated request header.
- `akiba_process_due_finance_notifications` and `akiba_process_due_withdrawal_staging` are service-role-only worker functions with bounded batch sizes and row locking. The staging worker releases reservations when flags remain and otherwise queues the request; it does not itself submit a payout.
- Daraja claim, submission-result, status-query, and callback functions require the service-role role. The callback path checks sandbox provider identity, matching request/attempt references, synthetic quote metadata, callback evidence, transaction/receipt matching, and reservation integrity before ledger completion. These functions reconcile a previously submitted attempt; they do not enable new submissions while `payout_submission_enabled` is false.
- `post_mpesa_contribution` is service-role-only and requires both an authenticated callback record and an independent successful provider-verification record before it writes a contribution transaction and balanced ledger entries.
- `akiba_email_exists` and `akiba_join_group_by_link` have no current application call sites in the repository search. Both are service-role-only; the latter also requires `auth.uid()`, so a service-role-only caller cannot use it as an authenticated join operation. Treat both as legacy candidates for a separate cleanup review, not as user-callable endpoints.

The live Daraja provider was rechecked during this review: it remains enabled in `sandbox` environment and `payout_submission_enabled` remains `false`. No provider setting was changed.

## M-Pesa contribution posting contract remediation

The previously recorded call-site mismatch has been corrected on this Stage 8 branch:
- The public callback now records `callback_authenticated_at` and `callback_auth_method='shared_url_token'` only after the shared callback token is validated.
- Both the immediate callback path and the scheduled reconciliation worker persist the independent STK Query response in `akiba_provider_verifications`, keyed idempotently by payment attempt and response digest. The callback event is atomically claimed before the provider query, so concurrent duplicate callbacks do not trigger parallel reconciliation.
- Both paths now call the six-argument `post_mpesa_contribution` RPC with the authenticated callback event ID and persisted verification ID. The callback event is moved to `processing` before the RPC, matching the database function's required state.
- The reconciliation worker refuses to process legacy queue events without callback authentication evidence and sends them to manual review rather than treating them as trusted callbacks.
- Unit tests cover the verification record's binding fields, deterministic SHA-256 digest, and pending/failure classification.

Additional API abuse protections added on this branch:
- A shared bounded request-body reader rejects oversized callback bodies (64 KiB) and contribution-initiation bodies (16 KiB), including chunked requests without `Content-Length`.
- Contributor-facing provider status checks now use a dedicated `status_query_checked_at` timestamp and conditional database updates to enforce the 15-second cooldown atomically under concurrent requests. The schema addition is in `20261212120000_add_atomic_mpesa_status_query_throttle.sql`.
- New M-Pesa collection initiations are limited to five per contributor per rolling 10-minute window through a service-role-only, atomic database RPC and RLS-protected counter table. Existing idempotent retries do not consume a new slot. Migration: `20261212130000_add_mpesa_collection_rate_limit.sql`; SQL regression test: `supabase/tests/mpesa_rate_limit.test.sql`.

These changes are branch-only until reviewed and merged. They have not been deployed to production. A sandbox end-to-end test with Daraja credentials is still required to verify the callback, independent query, evidence persistence, and ledger posting together.

## Application/server-action authorization review

Repository-wide call-site searches found the following service-role consumers in the app:
- Account deletion: requires an authenticated Supabase user and a sign-in within the prior 15 minutes; the service-role deletion-preparation RPC receives that authenticated user's ID, and Auth deletion follows only after preparation succeeds.
- Group-report evidence: the report is created through the authenticated user's RPC; service-role Storage uploads are placed under the returned report ID and authenticated user ID, then registered through an authenticated RPC that rechecks ownership. Failed uploads are cleaned up and the incomplete report is removed.
- Invitation preview: the service-role read is gated by possession of a 256-bit invitation token, which is SHA-256 hashed before lookup. Preview does not expose private group images. Accept/decline/join mutations use authenticated RPCs.
- Password recovery: the service-role-only per-email limiter is called before sending recovery instructions; the user-facing response does not reveal whether an email exists or has hit the limit. Supabase Auth's own limits remain a second layer.
- The shared service client imports `server-only`; it is not exposed as a browser client.

All reviewed group-changing server actions authenticate with `auth.getUser()` and then call the relevant SECURITY DEFINER RPC or perform user-scoped RLS writes. The database functions remain the authoritative role/ownership check; UI form fields are not treated as authorization.

## API abuse-control review

Implemented on the Stage 8 branch:
- M-Pesa collection initiation: five new attempts per contributor per 10-minute window, enforced atomically by a service-role-only RPC and RLS-protected counter table; idempotent retries skip the counter.
- M-Pesa status checks: 15-second per-attempt cooldown claimed by conditional database update, so concurrent requests cannot all query Safaricom.
- Request bodies: bounded streaming reads for the 64 KiB callback and 16 KiB contribution initiation endpoints.
- M-Pesa callback authentication: shared URL token checked with constant-time comparison; callback event records the authentication method/time only after the token passes.
- Reconciliation worker: bearer secret checked with constant-time comparison; batch size is three, retry attempts are bounded, and claims move events into a delayed processing state to avoid concurrent workers processing the same due event.
- Group reports and password recovery already have database-side submission/reset throttles; report evidence is bounded by file count, per-file size, MIME type and file-signature validation.

Remaining review items:
- Vercel Firewall inspection found no custom project firewall configuration; the default firewall applies. Therefore there is currently no project-level custom IP/JA4 rate-limit rule for general authentication and low-risk lookup endpoints. Supabase Auth has its own controls; the authenticated username-availability endpoint is not separately throttled. Vercel WAF rate limiting is available on all plans, but the current configuration has no custom rule. Recommend a narrowly scoped rule for username availability only after observing traffic, because IP-based limits can affect multiple legitimate users behind shared networks. The Vercel docs state Hobby/Pro rate-limit keys are IP and JA4 and Hobby allows one rate-limit rule per project.
- A live sandbox integration test remains necessary to exercise callback authentication, callback persistence, independent STK Query evidence, retry/reconciliation, and exactly-once ledger posting. The current Vercel project has Vercel Authentication/SSO protection enabled for non-custom deployment URLs; the Stage 8 Preview deployment is therefore protected from direct Safaricom webhook requests unless a temporary Protection Bypass for Automation is configured. No `VERCEL_AUTOMATION_BYPASS_SECRET` is currently present in project environment variables. Do not weaken preview protection globally or expose the preview URL; if a temporary automation bypass is approved for this test, include it only in the preview callback URL, retain the application's independent callback token, and revoke the bypass after the test.
- The clean-database CI job now passes: all migrations applied from an empty database, followed by successful people/discovery, dual-evidence M-Pesa, collection rate-limit, and private group-image SQL tests. The application validation job also passes unit tests, lint, TypeScript, Edge Function type-check and production build.

These application changes remain branch-only and are not applied to production. No M-Pesa collection or payout setting was enabled by this work.
