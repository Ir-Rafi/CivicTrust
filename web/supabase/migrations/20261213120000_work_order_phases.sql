-- Additive milestone workflow. Existing issue/work-order enums and full-payment gate are untouched.
-- Partial settlements are separate from payment_status: an unfinished job is never a fixed repair.
create table public.work_order_phase_plans (
  work_order_id bigint primary key references public.work_orders(id) on delete cascade,
  previous_order_id bigint unique references public.work_orders(id),
  state text not null default 'active' check (state in ('active','stopped')),
  baseline_percent numeric(5,2) not null default 0 check (baseline_percent >= 0 and baseline_percent < 100),
  completed_percent numeric(5,2) not null default 0 check (completed_percent between 0 and 100),
  stopped_at timestamptz,
  settlement_reviewed_at timestamptz,
  settlement_reason text,
  partial_amount numeric(14,2) not null default 0 check (partial_amount >= 0),
  partial_status text not null default 'withheld' check (partial_status in ('withheld','eligible','released')),
  partial_released_at timestamptz,
  completion_score numeric(5,2) check (completion_score between 0 and 100),
  check (completed_percent >= baseline_percent)
);
-- No second FK between issues and work_orders: that would make existing PostgREST joins ambiguous.
alter table public.issues add column unfinished_work_order_id bigint;
create index issues_unfinished_idx on public.issues(unfinished_work_order_id) where unfinished_work_order_id is not null;

create table public.work_order_phases (
  id bigint generated always as identity primary key,
  work_order_id bigint not null references public.work_order_phase_plans(work_order_id) on delete cascade,
  position integer not null check (position between 1 and 10),
  description text not null check (char_length(description) between 3 and 500),
  target integer not null check (target between 1 and 100),
  due_at timestamptz not null,
  threshold integer not null check (threshold between 0 and 365),
  unit text not null check (unit in ('day','week','month')),
  cutoff_at timestamptz not null,
  approved_percent numeric(5,2) check (approved_percent between 0 and 100),
  unique(work_order_id,position)
);
create index work_order_phases_cutoff_idx on public.work_order_phases(cutoff_at);
create table public.work_order_phase_evidence (
  id bigint generated always as identity primary key,
  phase_id bigint not null references public.work_order_phases(id) on delete cascade,
  photo_path text not null,
  captured_at timestamptz not null,
  created_at timestamptz not null default now(),
  ai jsonb,
  ai_error text,
  distance_m double precision not null check (distance_m between 0 and 15),
  officer_percent numeric(5,2) check (officer_percent between 0 and 100),
  officer_reason text,
  reviewed_at timestamptz,
  reviewed_by text
);
create index work_order_phase_evidence_phase_idx on public.work_order_phase_evidence(phase_id,id desc);
alter table public.work_order_phase_plans enable row level security;
alter table public.work_order_phases enable row level security;
alter table public.work_order_phase_evidence enable row level security;
revoke all on public.work_order_phase_plans, public.work_order_phases, public.work_order_phase_evidence from anon, authenticated;
grant select,insert,update,delete on public.work_order_phase_plans, public.work_order_phases, public.work_order_phase_evidence to service_role;
grant usage,select on sequence public.work_order_phases_id_seq, public.work_order_phase_evidence_id_seq to service_role;

-- One transaction per stop, with row locks and audit. Caller cannot supply an artificial clock.
create function public.civic_phase_expire(target_order bigint default null, dry_run boolean default false)
returns integer language plpgsql set search_path = public as $$
declare p record; n integer := 0;
begin
  for p in select w.id,w.issue_id from public.work_orders w
    join public.work_order_phase_plans m on m.work_order_id=w.id
    where m.state='active' and w.status in ('open','in_progress','rejected','submitted')
      and (target_order is null or w.id=target_order)
      and exists (select 1 from public.work_order_phases f where f.work_order_id=w.id
        and f.cutoff_at < now() and coalesce(f.approved_percent,0)<f.target)
    order by w.id for update of w,m
  loop
    n := n+1;
    if not dry_run then
      update public.work_order_phase_plans set state='stopped',stopped_at=now() where work_order_id=p.id;
      update public.work_orders set status='cancelled' where id=p.id;
      update public.issues set unfinished_work_order_id=p.id,status='assigned' where id=p.issue_id;
      insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
      values ('system','Phase deadline check','phase_work_stopped','work_order',p.id,jsonb_build_object('issue_id',p.issue_id));
    end if;
  end loop;
  return n;
end $$;

-- Atomic phased assignment; preserving the issue's classification, severity, and original budget.
create function public.civic_phase_assign(v_issue bigint,v_kind text,v_assignee bigint,v_cost numeric,
  v_deadline timestamptz,v_basis jsonb,v_phases jsonb,v_actor text,v_handover text default null)
returns jsonb language plpgsql set search_path = public as $$
declare i public.issues; old public.work_order_phase_plans; w public.work_orders;
  f jsonb; prior_order record; prev_target numeric:=0; prev_due timestamptz:=now(); pos integer:=0; days integer; cost numeric:=v_cost; baseline numeric:=0;
begin
  -- Serialize assignments for an issue. Old jobs remain intact for scorecards and audit.
  select * into i from public.issues where id=v_issue for update;
  if not found or i.status in ('fixed','confirmed','rejected') then raise exception 'Issue is not assignable'; end if;
  if exists(select 1 from public.work_orders where issue_id=v_issue and status in ('open','in_progress','submitted')) then raise exception 'Issue already has active work'; end if;
  if v_kind not in ('contractor','ngo') or
     (v_kind='contractor' and not exists(select 1 from public.contractors where id=v_assignee and active)) or
     (v_kind='ngo' and not exists(select 1 from public.ngos where id=v_assignee and active)) then raise exception 'Active assignee required'; end if;
  if i.unfinished_work_order_id is not null then
    select * into old from public.work_order_phase_plans where work_order_id=i.unfinished_work_order_id for update;
    if old.state<>'stopped' or old.settlement_reviewed_at is null or length(trim(coalesce(v_handover,'')))<3 then raise exception 'Review unfinished work and provide a handover reason before reassignment'; end if;
    if exists(select 1 from public.work_orders where id=old.work_order_id and
       ((v_kind='contractor' and contractor_id=v_assignee) or (v_kind='ngo' and ngo_id=v_assignee))) then raise exception 'Assign unfinished work to a new organisation'; end if;
    baseline:=old.completed_percent;
    if baseline>=100 then raise exception 'No remaining work to assign'; end if;
    select greatest(coalesce(agreed_cost,0)-old.partial_amount,0) into cost from public.work_orders where id=old.work_order_id;
  end if;
  if cost is null or cost<0 or cost>999999999999 then raise exception 'Valid agreed cost required'; end if;
  if jsonb_typeof(v_phases)<>'array' or jsonb_array_length(v_phases) not between 1 and 10 then raise exception 'Define 1 to 10 phases'; end if;
  prev_target:=baseline;
  for f in select value from jsonb_array_elements(v_phases) loop
    if (f->>'target')::integer<=prev_target or (f->>'target')::integer>100 or (f->>'dueAt')::timestamptz<=prev_due
       or length(trim(f->>'description')) not between 3 and 500 or (f->>'threshold')::integer not between 0 and 365
       or (f->>'unit') not in ('day','week','month') then raise exception 'Invalid phase targets, description, due times or thresholds'; end if;
    prev_target:=(f->>'target')::integer; prev_due:=(f->>'dueAt')::timestamptz;
  end loop;
  if prev_target<>100 or prev_due<>v_deadline then raise exception 'Last phase must reach 100 percent at the deadline'; end if;
  for prior_order in update public.work_orders set status='cancelled' where issue_id=v_issue and status='rejected' returning id loop
    insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
    values('officer',v_actor,'work_order_cancelled','work_order',prior_order.id,jsonb_build_object('issue_id',v_issue,'reason','reassigned after a rejected repair'));
  end loop;
  insert into public.work_orders(issue_id,assignee_type,contractor_id,ngo_id,agreed_cost,deadline,deadline_basis,created_by)
  values(v_issue,v_kind,case when v_kind='contractor' then v_assignee end,case when v_kind='ngo' then v_assignee end,cost,v_deadline,v_basis,v_actor) returning * into w;
  insert into public.work_order_phase_plans(work_order_id,previous_order_id,baseline_percent,completed_percent)
  values(w.id,i.unfinished_work_order_id,baseline,baseline);
  for f in select value from jsonb_array_elements(v_phases) loop
    pos:=pos+1; days:=(f->>'threshold')::integer * case f->>'unit' when 'week' then 7 when 'month' then 30 else 1 end;
    insert into public.work_order_phases(work_order_id,position,description,target,due_at,threshold,unit,cutoff_at)
    values(w.id,pos,f->>'description',(f->>'target')::integer,(f->>'dueAt')::timestamptz,(f->>'threshold')::integer,f->>'unit',(f->>'dueAt')::timestamptz+make_interval(days=>days));
  end loop;
  update public.issues set status='assigned',unfinished_work_order_id=null where id=v_issue;
  insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
  values('officer',v_actor,'work_order_created','work_order',w.id,jsonb_build_object('issue_id',v_issue,'previous_order_id',i.unfinished_work_order_id,'baseline_percent',baseline,'agreed_cost',cost,'handover_reason',v_handover,'phases',v_phases));
  return to_jsonb(w);
end $$;

create function public.civic_phase_submit(v_phase bigint,v_path text,v_captured timestamptz,v_distance double precision,v_ai jsonb,v_error text,v_actor text,v_role text)
returns bigint language plpgsql set search_path = public as $$
declare f public.work_order_phases; p public.work_order_phase_plans; w public.work_orders; eid bigint;
begin
  select * into f from public.work_order_phases where id=v_phase;
  select * into w from public.work_orders where id=f.work_order_id for update;
  select * into p from public.work_order_phase_plans where work_order_id=w.id for update;
  if p.state is distinct from 'active' or w.status not in ('open','in_progress','rejected') or now()>f.cutoff_at then raise exception 'Phase is closed; refresh the job'; end if;
  if exists(select 1 from public.work_order_phases where work_order_id=w.id and position<f.position and coalesce(approved_percent,0)<target)
     or coalesce(f.approved_percent,0)>=f.target then raise exception 'Submit the next unfinished phase'; end if;
  if v_captured<greatest(w.created_at,now()-interval '30 minutes') or v_captured>now()+interval '2 minutes' or v_distance<0 or v_distance>15 then raise exception 'Fresh on-site evidence required'; end if;
  if exists(select 1 from public.work_order_phase_evidence where phase_id=v_phase and reviewed_at is null) then raise exception 'Evidence is already awaiting officer review'; end if;
  insert into public.work_order_phase_evidence(phase_id,photo_path,captured_at,distance_m,ai,ai_error)
  values(v_phase,v_path,v_captured,v_distance,v_ai,v_error) returning id into eid;
  insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
  values(v_role,v_actor,'phase_evidence_submitted','work_order',w.id,jsonb_build_object('phase_id',v_phase,'evidence_id',eid,'ai',v_ai,'ai_error',v_error));
  return eid;
end $$;

create function public.civic_phase_review(v_evidence bigint,v_percent numeric,v_reason text,v_actor text)
returns void language plpgsql set search_path = public as $$
declare e public.work_order_phase_evidence; f public.work_order_phases; p public.work_order_phase_plans; w public.work_orders;
begin
  select * into e from public.work_order_phase_evidence where id=v_evidence;
  select * into f from public.work_order_phases where id=e.phase_id;
  select * into w from public.work_orders where id=f.work_order_id for update;
  select * into p from public.work_order_phase_plans where work_order_id=w.id for update;
  if e.id is null or e.reviewed_at is not null or p.settlement_reviewed_at is not null or w.status not in ('open','in_progress','rejected','cancelled') then raise exception 'Evidence can no longer be reviewed'; end if;
  if length(trim(v_reason))<3 or v_percent<p.completed_percent or v_percent>f.target or v_percent>100 then raise exception 'Supply a reason and a completion between previously approved progress and this phase target'; end if;
  update public.work_order_phase_evidence set officer_percent=v_percent,officer_reason=v_reason,reviewed_by=v_actor,reviewed_at=now() where id=e.id;
  update public.work_order_phases set approved_percent=v_percent where id=f.id;
  update public.work_order_phase_plans set completed_percent=v_percent,completion_score=round((v_percent-baseline_percent)/(100-baseline_percent)*100,2) where work_order_id=w.id;
  insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
  values('officer',v_actor,'phase_evidence_reviewed','work_order',w.id,jsonb_build_object('phase_id',f.id,'evidence_id',e.id,'completion_percent',v_percent,'reason',v_reason));
end $$;

create function public.civic_phase_settle(v_order bigint,v_percent numeric,v_reason text,v_actor text)
returns void language plpgsql set search_path = public as $$
declare p public.work_order_phase_plans; w public.work_orders; amount numeric;
begin
  select * into w from public.work_orders where id=v_order for update;
  select * into p from public.work_order_phase_plans where work_order_id=v_order for update;
  if p.state is distinct from 'stopped' or p.settlement_reviewed_at is not null then raise exception 'Stopped work awaiting settlement required'; end if;
  -- The officer may correct the photo estimate after a site inspection, recorded with a reason.
  if v_percent<p.baseline_percent or length(trim(v_reason))<3 then raise exception 'Confirm the inspected completion percentage with a reason'; end if;
  if v_percent>=100 then raise exception 'A stopped job cannot be settled as fully repaired'; end if;
  amount:=case when w.assignee_type='ngo' then 0 else round(coalesce(w.agreed_cost,0)*(v_percent-p.baseline_percent)/(100-p.baseline_percent),2) end;
  update public.work_order_phase_plans set completed_percent=v_percent,settlement_reviewed_at=now(),settlement_reason=v_reason,partial_amount=amount,
    partial_status=case when amount>0 then 'eligible' else 'withheld' end,
    completion_score=round((v_percent-baseline_percent)/(100-baseline_percent)*100,2) where work_order_id=v_order;
  insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
  values('officer',v_actor,'phase_partial_settlement_approved','work_order',v_order,jsonb_build_object('completion_percent',v_percent,'amount',amount,'reason',v_reason));
end $$;

create function public.civic_phase_release(v_order bigint,v_actor text)
returns void language plpgsql set search_path = public as $$
declare p public.work_order_phase_plans;
begin
  select * into p from public.work_order_phase_plans where work_order_id=v_order for update;
  if p.state is distinct from 'stopped' or p.settlement_reviewed_at is null or p.partial_status<>'eligible' or p.partial_amount<=0 then raise exception 'Officer-approved partial settlement required'; end if;
  update public.work_order_phase_plans set partial_status='released',partial_released_at=now() where work_order_id=v_order;
  insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
  values('officer',v_actor,'phase_partial_payment_released','work_order',v_order,jsonb_build_object('amount',p.partial_amount,'completion_percent',p.completed_percent));
end $$;

-- Protect every existing final-repair write path, including direct service-role callers.
create function public.civic_phase_final_guard() returns trigger language plpgsql set search_path=public as $$
begin
  if exists(select 1 from public.work_order_phase_plans where work_order_id=new.work_order_id) and
    exists(select 1 from public.work_order_phase_plans p where p.work_order_id=new.work_order_id and
      (p.state='stopped' or exists(select 1 from public.work_order_phases f where f.work_order_id=p.work_order_id and coalesce(f.approved_percent,0)<f.target))) then
    raise exception 'Complete officer-approved phases before final repair verification';
  end if;
  return new;
end $$;
create trigger phase_final_repair_guard before insert on public.repair_proofs for each row execute function public.civic_phase_final_guard();

do $$ declare f record; begin
  for f in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace and proname like 'civic_phase_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;

-- Supabase supports pg_cron. This adds a minute-level deadline job without changing existing cron jobs.
create extension if not exists pg_cron with schema pg_catalog;
do $$ begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('civictrust-phase-cutoff','* * * * *','select public.civic_phase_expire();');
  end if;
end $$;
