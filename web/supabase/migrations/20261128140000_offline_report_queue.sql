-- Offline citizen report queue support: client-generated idempotency key and offline queue timestamp.
-- Prevents duplicate reports if a queued upload succeeds on the server right as the network drops,
-- and records when the report was queued offline for freshness auditing.

alter table public.reports
  add column if not exists client_report_id uuid,
  add column if not exists queued_at timestamptz;

create unique index if not exists reports_client_report_id_uidx
  on public.reports (reporter_user_id, client_report_id)
  where client_report_id is not null;

comment on column public.reports.client_report_id is
  'Client-generated UUID for idempotent sync of offline-queued citizen reports.';
comment on column public.reports.queued_at is
  'Timestamp when the report was saved to the browser offline queue (null for immediate online reports).';
