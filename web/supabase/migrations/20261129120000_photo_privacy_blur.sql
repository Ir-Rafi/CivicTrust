-- Face and licence-plate privacy blurring pipeline metadata for report and repair photos.
-- Original uploads remain private in photo_path (reports/... or repairs/...).
-- Public gallery views may ONLY read display_photo_path (display/...) when privacy_status = 'ready'
-- and public_approved = true.

alter table public.reports
  add column display_photo_path text,
  add column privacy_status text not null default 'needs_review'
    check (privacy_status in ('ready', 'needs_review', 'failed')),
  add column privacy_detector_version text,
  add column privacy_result jsonb,
  add column privacy_reviewed_by text,
  add column privacy_reviewed_at timestamptz,
  add column public_approved boolean not null default false;

alter table public.reports
  add constraint reports_display_path_prefix_chk
    check (display_photo_path is null or (display_photo_path like 'display/%' and display_photo_path <> photo_path)),
  add constraint reports_public_approved_requires_blur_chk
    check (not public_approved or (display_photo_path is not null and privacy_status = 'ready'));

create index reports_privacy_review_idx
  on public.reports (privacy_status, created_at desc)
  where privacy_status in ('needs_review', 'failed');

create index reports_public_approved_idx
  on public.reports (issue_id, created_at asc)
  where public_approved = true;

alter table public.repair_proofs
  add column display_photo_path text,
  add column privacy_status text not null default 'needs_review'
    check (privacy_status in ('ready', 'needs_review', 'failed')),
  add column privacy_detector_version text,
  add column privacy_result jsonb,
  add column privacy_reviewed_by text,
  add column privacy_reviewed_at timestamptz,
  add column public_approved boolean not null default false;

alter table public.repair_proofs
  add constraint repair_proofs_display_path_prefix_chk
    check (display_photo_path is null or (display_photo_path like 'display/%' and display_photo_path <> photo_path)),
  add constraint repair_proofs_public_approved_requires_blur_chk
    check (not public_approved or (display_photo_path is not null and privacy_status = 'ready'));

create index repair_proofs_privacy_review_idx
  on public.repair_proofs (privacy_status, created_at desc)
  where privacy_status in ('needs_review', 'failed');

create index repair_proofs_public_approved_idx
  on public.repair_proofs (work_order_id, created_at desc)
  where public_approved = true;
