-- YOLOX-Nano road-damage detection results (pothole / road_crack) and repair agreement gate logs.
-- Inference runs in the external ml-service with zero DB write access.
-- Shadow mode logs outputs without changing production verdicts or showing UI boxes;
-- active mode enables the deterministic road-repair agreement gate and live boxes.

alter table public.reports
  add column road_damage_result jsonb,
  add column road_damage_model_version text,
  add column road_damage_mode text
    check (road_damage_mode is null or road_damage_mode in ('off', 'shadow', 'active'));

alter table public.repair_proofs
  add column road_damage_before jsonb,
  add column road_damage_after jsonb,
  add column road_damage_agreement jsonb,
  add column road_damage_model_version text,
  add column road_damage_mode text
    check (road_damage_mode is null or road_damage_mode in ('off', 'shadow', 'active'));

create index repair_proofs_road_damage_mode_idx
  on public.repair_proofs (road_damage_mode, created_at desc)
  where road_damage_mode is not null;
