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
