-- Keep predecessor history protected, while allowing an issue's normal cascading deletion to
-- remove its entire work-order chain in one transaction. The original immediate FK could check
-- the predecessor before the successor's own cascade ran.
alter table public.work_order_phase_plans
  alter constraint work_order_phase_plans_previous_order_id_fkey deferrable initially deferred;

-- Re-read evidence after taking the per-order lock: a concurrent officer may have reviewed it
-- while this request was waiting. No existing repair/quality/payment functions are replaced.
create or replace function public.civic_phase_review(v_evidence bigint,v_percent numeric,v_reason text,v_actor text)
returns void language plpgsql set search_path = public as $$
declare e public.work_order_phase_evidence; f public.work_order_phases; p public.work_order_phase_plans; w public.work_orders;
begin
  select * into e from public.work_order_phase_evidence where id=v_evidence;
  select * into f from public.work_order_phases where id=e.phase_id;
  select * into w from public.work_orders where id=f.work_order_id for update;
  select * into p from public.work_order_phase_plans where work_order_id=w.id for update;
  select * into e from public.work_order_phase_evidence where id=v_evidence;
  if e.id is null or e.reviewed_at is not null or p.settlement_reviewed_at is not null or w.status not in ('open','in_progress','rejected','cancelled') then raise exception 'Evidence can no longer be reviewed'; end if;
  if length(trim(v_reason))<3 or v_percent<p.completed_percent or v_percent>f.target or v_percent>100 then raise exception 'Supply a reason and a completion between previously approved progress and this phase target'; end if;
  update public.work_order_phase_evidence set officer_percent=v_percent,officer_reason=v_reason,reviewed_by=v_actor,reviewed_at=now() where id=e.id;
  update public.work_order_phases set approved_percent=v_percent where id=f.id;
  update public.work_order_phase_plans set completed_percent=v_percent,completion_score=round((v_percent-baseline_percent)/(100-baseline_percent)*100,2) where work_order_id=w.id;
  insert into public.audit_log(actor_role,actor_name,action,entity,entity_id,payload)
  values('officer',v_actor,'phase_evidence_reviewed','work_order',w.id,jsonb_build_object('phase_id',f.id,'evidence_id',e.id,'completion_percent',v_percent,'reason',v_reason));
end $$;

create or replace function public.civic_phase_submit(v_phase bigint,v_path text,v_captured timestamptz,v_distance double precision,v_ai jsonb,v_error text,v_actor text,v_role text)
returns bigint language plpgsql set search_path = public as $$
declare f public.work_order_phases; p public.work_order_phase_plans; w public.work_orders; eid bigint;
begin
  select * into f from public.work_order_phases where id=v_phase;
  select * into w from public.work_orders where id=f.work_order_id for update;
  select * into p from public.work_order_phase_plans where work_order_id=w.id for update;
  select * into f from public.work_order_phases where id=v_phase;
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

revoke execute on function public.civic_phase_submit(bigint,text,timestamptz,double precision,jsonb,text,text,text), public.civic_phase_review(bigint,numeric,text,text) from public,anon,authenticated;
grant execute on function public.civic_phase_submit(bigint,text,timestamptz,double precision,jsonb,text,text,text), public.civic_phase_review(bigint,numeric,text,text) to service_role;
