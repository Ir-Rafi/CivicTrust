-- Planning insights (finals item 6): PostGIS groups reports into hotspots for the officer map.
--
-- Each citizen report keeps its own GPS point, so clustering reports (not issues) counts how
-- often people have reported trouble in one place, including duplicates merged into one issue.
-- DBSCAN: a report joins a hotspot when at least `min_reports` reports (itself included) lie
-- within `radius_m` metres of it; chains of such reports form one hotspot. Points are projected
-- to UTM zone 46N (EPSG:32646, metres) so the radius is a true ground distance for Dhaka.
-- The rule's parameters live in src/lib/hotspot-rules.ts and are passed in by the app.
-- Rejected issues are left out. Returns exact locations: officer screens only.

create or replace function public.report_hotspots(
  radius_m double precision default 100,
  min_reports integer default 3
)
returns table (
  hotspot_id integer,
  lat double precision,
  lng double precision,
  extent_m double precision,
  report_count bigint,
  issue_count bigint,
  open_issue_count bigint,
  max_open_severity integer,
  issue_ids bigint[],
  top_issue_type text,
  area_en text,
  area_bn text,
  first_report_at timestamptz,
  last_report_at timestamptz
)
language sql
stable
set search_path = public, extensions
as $$
  with pts as (
    select
      r.issue_id,
      r.created_at,
      extensions.st_transform(r.location::extensions.geometry, 32646) as g,
      i.status,
      i.severity,
      i.issue_type,
      i.area_en,
      i.area_bn
    from public.reports r
    join public.issues i on i.id = r.issue_id
    where i.status <> 'rejected'
  ),
  clustered as (
    select
      p.*,
      extensions.st_clusterdbscan(
        p.g,
        least(greatest(report_hotspots.radius_m, 10), 1000),
        least(greatest(report_hotspots.min_reports, 2), 50)
      ) over () as cid
    from pts p
  ),
  hotspots as (
    select
      c.cid,
      extensions.st_centroid(extensions.st_collect(c.g)) as centre,
      array_agg(c.g) as geoms,
      count(*) as report_count,
      count(distinct c.issue_id) as issue_count,
      count(distinct c.issue_id) filter (where c.status not in ('fixed', 'confirmed')) as open_issue_count,
      max(c.severity) filter (where c.status not in ('fixed', 'confirmed'))::integer as max_open_severity,
      array_agg(distinct c.issue_id order by c.issue_id) as issue_ids,
      mode() within group (order by c.issue_type) as top_issue_type,
      mode() within group (order by c.area_en) as area_en,
      mode() within group (order by c.area_bn) as area_bn,
      min(c.created_at) as first_report_at,
      max(c.created_at) as last_report_at
    from clustered c
    where c.cid is not null
    group by c.cid
  )
  select
    (row_number() over (
      order by h.open_issue_count > 0 desc, h.max_open_severity desc nulls last, h.report_count desc, h.cid
    ))::integer,
    extensions.st_y(extensions.st_transform(h.centre, 4326)),
    extensions.st_x(extensions.st_transform(h.centre, 4326)),
    round((select max(extensions.st_distance(g, h.centre)) from unnest(h.geoms) as g)::numeric, 1)::double precision,
    h.report_count,
    h.issue_count,
    h.open_issue_count,
    h.max_open_severity,
    h.issue_ids,
    h.top_issue_type,
    h.area_en,
    h.area_bn,
    h.first_report_at,
    h.last_report_at
  from hotspots h
  order by 1;
$$;

revoke execute on function public.report_hotspots(double precision, integer) from public, anon, authenticated;
grant execute on function public.report_hotspots(double precision, integer) to service_role;
