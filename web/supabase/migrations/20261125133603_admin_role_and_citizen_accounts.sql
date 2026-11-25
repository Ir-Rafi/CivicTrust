-- Admin role and citizen accounts.
--
-- 1. An admin manages staff accounts and contractor/NGO organisations from the app. Like an
--    officer, an admin account belongs to no organisation.
-- 2. Citizens sign in (Google), so each report and each confirm/dispute is linked to a real
--    account. "Only a citizen who reported the issue can confirm or dispute it" now compares
--    account IDs instead of names. Earlier rows keep a NULL user id.

alter table public.staff_accounts drop constraint staff_accounts_role_check;
alter table public.staff_accounts
  add constraint staff_accounts_role_check check (role in ('officer', 'contractor', 'ngo', 'admin'));

alter table public.staff_accounts drop constraint staff_accounts_org_matches_role;
alter table public.staff_accounts
  add constraint staff_accounts_org_matches_role check (
    (role in ('officer', 'admin') and contractor_id is null and ngo_id is null)
    or (role = 'contractor' and contractor_id is not null and ngo_id is null)
    or (role = 'ngo' and ngo_id is not null and contractor_id is null)
  );

alter table public.reports
  add column reporter_user_id uuid references auth.users (id) on delete set null;
create index reports_reporter_user_id_idx on public.reports (reporter_user_id);

alter table public.citizen_feedback
  add column citizen_user_id uuid references auth.users (id) on delete set null;
create index citizen_feedback_citizen_user_id_idx on public.citizen_feedback (citizen_user_id);

comment on column public.reports.reporter_user_id is
  'Signed-in citizen who sent the report (Supabase Auth user). NULL for reports sent before citizen sign-in.';
comment on column public.citizen_feedback.citizen_user_id is
  'Signed-in citizen who confirmed or disputed the repair. Must be a reporter of the issue.';

-- Admins appear in the audit log under their own role. Widening the allowed values leaves every
-- existing entry (and the hash chain) unchanged.
alter table public.audit_log drop constraint audit_log_actor_role_check;
alter table public.audit_log
  add constraint audit_log_actor_role_check
  check (actor_role in ('citizen', 'officer', 'contractor', 'ngo', 'public', 'admin', 'system', 'ai'));
