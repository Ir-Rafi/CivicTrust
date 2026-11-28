-- Contractor ratings after confirmed repairs, AI preliminary repair scores,
-- and updated contractor_scorecards() with AI and citizen rating aggregates.

-- 1. AI preliminary score columns on work_orders (set by the ML pipeline / backend service).
alter table public.work_orders
  add column if not exists ai_preliminary_rating numeric(3, 2)
    check (ai_preliminary_rating is null or (ai_preliminary_rating >= 1 and ai_preliminary_rating <= 5)),
  add column if not exists ai_preliminary_model text,
  add column if not exists ai_preliminary_notes text
    check (ai_preliminary_notes is null or char_length(ai_preliminary_notes) <= 1000),
  add column if not exists ai_preliminary_breakdown jsonb,
  add column if not exists ai_preliminary_scored_at timestamptz;

-- 2. Citizen ratings on confirmed repairs (1-5 stars, once per citizen per work order).
create table if not exists public.contractor_ratings (
  id bigint generated always as identity primary key,
  work_order_id bigint not null references public.work_orders (id) on delete cascade,
  issue_id bigint not null references public.issues (id) on delete cascade,
  contractor_id bigint references public.contractors (id) on delete set null,
  ngo_id bigint references public.ngos (id) on delete set null,
  citizen_user_id uuid not null references auth.users (id) on delete cascade,
  citizen_name text not null check (length(trim(citizen_name)) between 1 and 120),
  rating smallint not null check (rating between 1 and 5),
  low_rating_reason text check (
    low_rating_reason is null
    or low_rating_reason in ('not_fixed', 'poor_quality', 'site_left_messy', 'too_slow')
  ),
  comment text check (comment is null or char_length(comment) <= 1000),
  flagged_for_review boolean not null default false,
  created_at timestamptz not null default now(),
  constraint contractor_ratings_one_per_citizen_per_order unique (work_order_id, citizen_user_id),
  constraint contractor_ratings_exactly_one_assignee check (
    (contractor_id is not null and ngo_id is null)
    or (ngo_id is not null and contractor_id is null)
  ),
  constraint contractor_ratings_low_rating_requires_reason check (
    rating >= 3 or low_rating_reason is not null
  )
);

create index if not exists contractor_ratings_work_order_id_idx on public.contractor_ratings (work_order_id);
create index if not exists contractor_ratings_contractor_id_idx on public.contractor_ratings (contractor_id);
create index if not exists contractor_ratings_ngo_id_idx on public.contractor_ratings (ngo_id);
create index if not exists contractor_ratings_citizen_user_id_idx on public.contractor_ratings (citizen_user_id);

-- Server-only, matching every other table in the schema.
alter table public.contractor_ratings enable row level security;
revoke all on public.contractor_ratings from anon, authenticated;
grant select, insert, update, delete on public.contractor_ratings to service_role;
grant usage, select on sequence public.contractor_ratings_id_seq to service_role;

-- 3. Expand contractor_scorecards() with AI preliminary and citizen rating aggregates.
-- Must drop first because the RETURNS TABLE signature adds new output columns.
drop function if exists public.contractor_scorecards();

create function public.contractor_scorecards()
returns table (
  contractor_id bigint,
  contractor_name text,
  company text,
  assigned_count bigint,
  approved_count bigint,
  rejected_count bigint,
  disputed_count bigint,
  on_time_count bigint,
  on_time_rate numeric,
  ai_rating_avg numeric,
  ai_rated_jobs bigint,
  citizen_rating_avg numeric,
  citizen_rating_count bigint
)
language sql
stable
set search_path = public
as $$
  with latest_proof as (
    select distinct on (p.work_order_id)
      p.work_order_id, coalesce(p.officer_decision, p.verdict) as decision
    from public.repair_proofs p
    order by p.work_order_id, p.created_at desc, p.id desc
  ), completion as (
    select p.work_order_id, min(p.created_at) as completed_at
    from public.repair_proofs p
    where coalesce(p.officer_decision, p.verdict) = 'approved'
    group by p.work_order_id
  ), order_stats as (
    select
      c.id,
      c.name,
      c.company,
      count(w.id) as assigned_count,
      count(w.id) filter (where w.status = 'approved') as approved_count,
      count(w.id) filter (where w.status <> 'approved' and lp.decision = 'rejected') as rejected_count,
      count(w.id) filter (where w.status = 'approved' and k.completed_at <= w.deadline) as on_time_count,
      count(w.id) filter (where w.status = 'approved' or w.deadline < now()) as due_count,
      round(
        avg(w.ai_preliminary_rating) filter (where w.ai_preliminary_rating is not null and w.status <> 'cancelled')::numeric,
        2
      ) as ai_rating_avg,
      count(w.id) filter (where w.ai_preliminary_rating is not null and w.status <> 'cancelled') as ai_rated_jobs
    from public.contractors c
    left join public.work_orders w on w.contractor_id = c.id
    left join latest_proof lp on lp.work_order_id = w.id
    left join completion k on k.work_order_id = w.id
    group by c.id, c.name, c.company
  ), disputes as (
    select w.contractor_id, count(f.id) as disputed_count
    from public.citizen_feedback f
    join public.work_orders w on w.id = f.work_order_id
    where f.verdict = 'disputed' and w.contractor_id is not null
    group by w.contractor_id
  ), ratings as (
    select
      cr.contractor_id,
      round(avg(cr.rating)::numeric, 2) as citizen_rating_avg,
      count(cr.id) as citizen_rating_count
    from public.contractor_ratings cr
    where cr.contractor_id is not null
    group by cr.contractor_id
  )
  select
    s.id,
    s.name,
    s.company,
    s.assigned_count,
    s.approved_count,
    s.rejected_count,
    coalesce(d.disputed_count, 0),
    s.on_time_count,
    case when s.due_count = 0 then null
      else round((s.on_time_count::numeric / s.due_count::numeric) * 100, 1)
    end,
    s.ai_rating_avg,
    s.ai_rated_jobs,
    r.citizen_rating_avg,
    coalesce(r.citizen_rating_count, 0)
  from order_stats s
  left join disputes d on d.contractor_id = s.id
  left join ratings r on r.contractor_id = s.id
  order by s.name;
$$;

revoke execute on function public.contractor_scorecards() from public, anon, authenticated;
grant execute on function public.contractor_scorecards() to service_role;
