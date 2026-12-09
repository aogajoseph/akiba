begin;

-- End the temporary five-minute HQ Preview test window. All groups return
-- to the standard two-hour withdrawal staging period.
update public.akiba_groups
set withdrawal_staging_seconds = 7200,
    updated_at = clock_timestamp()
where id = 'ff4d3bbf-7d7d-4513-a083-be85d876b908'::uuid
  and name = 'Globe Technologies HQ'
  and withdrawal_staging_seconds <> 7200;

-- Keep Daraja registered for sandbox workflow and reconciliation, but fail
-- closed on any new B2C payout instruction until a separately approved test.
update public.akiba_payment_providers
set capabilities = jsonb_set(
      coalesce(capabilities, '{}'::jsonb),
      '{payout_submission_enabled}',
      'false'::jsonb,
      true
    ),
    updated_at = clock_timestamp()
where provider_code = 'safaricom_daraja'
  and capabilities ->> 'environment' = 'sandbox'
  and capabilities ->> 'payout_submission_enabled' is distinct from 'false';

commit;
