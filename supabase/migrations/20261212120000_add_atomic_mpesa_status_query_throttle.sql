begin;

alter table public.akiba_payment_attempts
  add column if not exists status_query_checked_at timestamptz;

comment on column public.akiba_payment_attempts.status_query_checked_at is
  'Timestamp of the last atomically claimed contributor-facing status query; separate from updated_at so concurrent requests cannot bypass the cooldown.';

commit;
