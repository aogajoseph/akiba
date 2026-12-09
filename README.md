# Akiba

Akiba is a collaborative financial platform for groups, built by Globe Software, a division of Globe Technologies Ltd. It brings group organisation, membership, communication and shared financial visibility into one workspace.

## Product scope

Akiba is designed around three distinct operating boundaries:

1. **The application:** the complete group collaboration experience and its finance presentation, accounting records and non-payout financial workflows.
2. **Controlled sandbox workflows:** isolated testing of contribution processing and withdrawal approval/staging. Sandbox activity is simulated and must never be presented as money held by Akiba or as completed real-world settlement.
3. **Deferred real-money infrastructure:** custody of customer funds, provider settlement, legally/operationally meaningful funds reservations, payout execution and live transaction facilitation remain disabled or out of scope until the company has the required banking infrastructure, approved provider integrations and operational controls.

## Application capabilities

The authenticated Akiba workspace includes:

- **Identity and account management:** Supabase authentication, user profiles, privacy settings and account preferences.
- **Groups:** creation and management of Event and Goal groups, group information, public/private visibility and discovery.
- **Membership:** invitations, join requests, membership administration and group roles, including Group Creator and administrative/member access.
- **Collaboration:** group conversations, messaging, attachments, reactions, presence and group activity.
- **Notifications:** updates and notifications for activity across a user's groups.
- **Group finance:** financial summaries, contribution and transaction records, balances, finance reporting and withdrawal workflow presentation.
- **Accounting foundation:** ledger-backed financial records, contribution intents/payment attempts, withdrawal requests and internal accounting reservations, with supporting audit and verification records.

Availability of an individual workflow can depend on its configuration and integration status. In particular, the contribution callback and reconciliation lifecycle in the main branch still requires the evidence-persistence and database-RPC integration work to be completed and validated before it should be treated as a fully operational end-to-end contribution flow.

## Financial operating model

### Controlled sandbox

Sandbox functionality is for controlled engineering and operational testing only. It may be used to exercise contribution-processing paths and internal withdrawal approval, accounting and staging workflows when the relevant sandbox configuration is explicitly enabled.

- Clearly identify sandbox/simulated activity in the interface, records and reports.
- Simulated balances and ledger entries are test accounting data; they are not proof that Akiba has received, safeguarded or holds corresponding funds.
- An internal accounting reservation or withdrawal staging record is not a reservation of actual customer funds.
- Sandbox testing must not trigger a real payout or imply that a provider has settled a transaction.
- Keep test-group restrictions and sandbox credentials separate from any future live-provider configuration.

### Deferred real-money capabilities

The following capabilities are deliberately deferred and must not be enabled merely by configuring a sandbox provider:

- Custody or safeguarding of customer funds.
- Actual provider settlement or confirmation of funds received.
- Real reservations or holds against funds held by Akiba.
- Payout submission, execution and provider payout callbacks.
- Live transaction facilitation.

These capabilities require appropriate banking/custody arrangements, approved provider APIs, compliance and legal review, reconciliation procedures, security controls and operational readiness. Payout execution is currently disabled. Do not enable live money movement until those prerequisites have been met and explicitly approved.

## Technology

- Next.js 16 and React 19
- TypeScript
- Supabase Auth and PostgreSQL
- PostgreSQL Row Level Security (RLS)
- Supabase Realtime and Storage
- Vercel deployment

## Requirements

- Node.js 20.9 or later
- npm

## Local development

1. Install dependencies:

   `npm install`

2. Copy `.env.example` to `.env.local`.

3. Configure the required Supabase and site URL values:

   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `NEXT_PUBLIC_SITE_URL`

4. Configure Supabase Auth with the local callback/redirect URL, `http://localhost:3000/auth/callback`, and the corresponding URL for each deployed environment.

5. Start the development server:

   `npm run dev`

6. Open [http://localhost:3000](http://localhost:3000) and sign in.

Supabase migrations are maintained in `supabase/migrations`. Apply and verify migrations using the project's established Supabase workflow before testing database-dependent changes.

## Environment configuration

Configure environment variables in the appropriate local or Vercel environment.

- The Supabase URL and publishable key are client-safe. Never expose a Supabase secret or service-role key through a `NEXT_PUBLIC_*` variable.
- `SUPABASE_SECRET_KEY` is server-only.
- M-Pesa/Daraja credentials and callback secrets are server-only and must be sandbox credentials for sandbox testing.
- Sandbox collection requires explicit opt-in through `MPESA_SANDBOX_COLLECTION_ENABLED`; setting `MPESA_ENVIRONMENT=sandbox` alone must not be treated as approval to enable collection.
- SMTP variables are server-only and are required for outbound group invitation email delivery.

Use the values and comments in `.env.example` as the configuration reference. Do not put production provider credentials in Preview or local environments.

## Checks

Run the project's standard checks before submitting changes:

- `npm run lint`
- `npm run typecheck`
- `npm run build`

Database changes should also be validated against a clean migration setup and the relevant SQL regression tests. Financial workflow changes require tests for callback authentication, evidence persistence, duplicate delivery, reconciliation and the prevention of unintended payout execution.

## Security and financial safety

- Server-side actions must authenticate and authorize the current user.
- PostgreSQL RLS must enforce access to user and group data.
- Privileged Supabase keys, payment credentials, callback tokens and cron secrets must remain server-side.
- Treat provider callbacks and reconciliation results as untrusted until independently authenticated and verified.
- Keep an auditable distinction between simulated activity, internal accounting state and externally confirmed financial events.
- Never describe internal ledger balances, staged withdrawals or accounting reservations as customer funds held by Akiba.
- Do not enable custody, settlement, real funds reservation, payout execution or live transaction facilitation until the required infrastructure, integrations, approvals and operational controls are in place.
