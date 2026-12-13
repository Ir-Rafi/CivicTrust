"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { memo, useCallback, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { SeverityScore } from "@/components/issues/severity-breakdown";
import type { MapFocus, MapHotspot, MapLayers, MapPoint } from "@/components/officer/issue-map";
import { IssueMapLazy } from "@/components/officer/issue-map-lazy";
import { DetailPanelSkeleton } from "@/components/skeletons";
import { ISSUE_TYPES } from "@/lib/issue-types";
import type { OfficerQueueSummaryItem } from "@/lib/cached-reads";
import type { OrderFlag } from "@/lib/dashboard";
import { statusTone } from "@/lib/format";
import { HOTSPOT_MIN_REPORTS, HOTSPOT_RADIUS_M, hotspotDrawRadius, hotspotState, type Hotspot } from "@/lib/hotspot-rules";
import { fill, num, type Dict, type Lang } from "@/lib/i18n";
import {
  applyQueueFilters,
  FILTERS,
  officerQueueHref,
  readQueueSelection,
  withOfficerView,
  type Filter,
  type OfficerView,
  type QueueSelection,
} from "@/lib/officer-queue";

type QueueDict = Pick<Dict, "officer" | "issueType" | "visualClass" | "common" | "status">;

/** Filter the loaded queue without a server navigation; modified clicks still open a deep link. */
function FilterLink({ href, onSelect, children, ...props }: {
  href: string;
  onSelect?: () => void;
  children: ReactNode;
  className: string;
  "aria-current"?: "true";
}) {
  function select(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onSelect?.();
    if (href !== window.location.pathname + window.location.search) window.history.pushState(null, "", href);
  }
  return <a href={href} onClick={select} {...props}>{children}</a>;
}

/** Isolated so toggling map layers or flying to a hotspot never re-renders the issue table. */
const OfficerMapSection = memo(function OfficerMapSection({
  points,
  selectedId,
  hotspots,
  selection,
  view,
  lang,
  t,
  onSelectIssue,
}: {
  points: MapPoint[];
  selectedId: number | null;
  hotspots: Hotspot[];
  selection: QueueSelection;
  view: OfficerView;
  lang: Lang;
  t: QueueDict;
  onSelectIssue: (id: number) => void;
}) {
  const [layers, setLayers] = useState<MapLayers>({ clusters: true, heat: true, hotspots: true });
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const areaName = (h: Hotspot) => (lang === "bn" ? (h.areaBn ?? h.areaEn) : h.areaEn) ?? t.officer.hotspotNoArea;
  const mapHotspots = useMemo<MapHotspot[]>(
    () =>
      hotspots.map((h) => ({
        id: h.id,
        lat: h.lat,
        lng: h.lng,
        radiusM: hotspotDrawRadius(h),
        open: hotspotState(h) === "open",
        label: fill(t.officer.hotspotTooltip, {
          area: (lang === "bn" ? (h.areaBn ?? h.areaEn) : h.areaEn) ?? t.officer.hotspotNoArea,
          reports: num(h.reportCount, lang),
        }),
      })),
    [hotspots, lang, t.officer],
  );
  const ruleValues = useMemo(() => ({ radius: num(HOTSPOT_RADIUS_M, lang), min: num(HOTSPOT_MIN_REPORTS, lang) }), [lang]);
  const layerLabels: [keyof MapLayers, string][] = [
    ["clusters", t.officer.layerClusters],
    ["heat", t.officer.layerHeat],
    ["hotspots", t.officer.layerHotspots],
  ];
  function showHotspot(id: number) {
    setLayers((l) => ({ ...l, hotspots: true }));
    setFocus((f) => ({ hotspotId: id, seq: (f?.seq ?? 0) + 1 }));
  }

  return (
    <section className="card card-low">
      <div className="card-head" style={{ flexWrap: "wrap", gap: 12 }}>
        <h2 className="headline-small">{t.officer.mapTitle}</h2>
        <div className="map-layers" role="group" aria-label={t.officer.mapLayers}>
          {layerLabels.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="filter-link"
              aria-pressed={layers[key]}
              onClick={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="map-frame">
        <IssueMapLazy
          points={points}
          selectedId={selectedId}
          hotspots={mapHotspots}
          layers={layers}
          focus={focus}
          onSelect={onSelectIssue}
        />
      </div>
      {layers.heat && (
        <p className="label-small" style={{ marginTop: 10 }}>
          <span className="heat-legend" aria-hidden="true" /> {t.officer.heatLegend}
        </p>
      )}
      <p className="label-small" style={{ marginTop: 6 }}>
        {t.officer.mapNote}
      </p>

      <div style={{ marginTop: 32 }}>
        <h3 className="headline-small">{t.officer.hotspotsTitle}</h3>
        <p className="label-small" style={{ margin: "4px 0 8px", maxWidth: 620 }}>
          {fill(t.officer.hotspotsHelp, ruleValues)}
        </p>
        {hotspots.length === 0 ? (
          <p className="body-medium">{fill(t.officer.hotspotsEmpty, ruleValues)}</p>
        ) : (
          <ul className="factor-list hotspot-list">
            {hotspots.map((h) => {
              const open = hotspotState(h) === "open";
              return (
                <li key={h.id}>
                  <span>
                    <span style={{ fontWeight: 500 }}>
                      {areaName(h)} · {t.issueType[h.topIssueType]}
                    </span>
                    <span className="label-small" style={{ display: "block" }}>
                      {fill(t.officer.hotspotFigures, {
                        reports: num(h.reportCount, lang),
                        issues: num(h.issueCount, lang),
                        open: num(h.openIssueCount, lang),
                      })}
                      {h.maxOpenSeverity !== null && ` · ${fill(t.officer.hotspotMaxSeverity, { score: num(h.maxOpenSeverity, lang) })}`}
                    </span>
                    <span className="label-small" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 2 }}>
                      {h.issueIds.map((id) => (
                        <Link
                          key={id}
                          href={withOfficerView(officerQueueHref(selection, { issue: id }), view)}
                          scroll={false}
                          className="text-link"
                          onClick={() => onSelectIssue(id)}
                        >
                          #CT-{id}
                        </Link>
                      ))}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-2">
                    <span className={`tag ${open ? "critical" : "verified"}`}>{open ? t.officer.hotspotOpen : t.officer.hotspotResolved}</span>
                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => showHotspot(h.id)}>
                      {t.officer.hotspotShow}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
});

export function OfficerQueue({ all, flagEntries, hotspots, panelIssueId, view, lang, t, children }: {
  all: OfficerQueueSummaryItem[];
  /** Which tab of the officer page is open: the ranked table, or the map and hotspots. */
  view: Extract<OfficerView, "queue" | "map">;
  flagEntries: [number, OrderFlag][];
  hotspots: Hotspot[];
  panelIssueId: number | null;
  lang: Lang;
  t: QueueDict;
  children: ReactNode;
}) {
  const params = useSearchParams();
  const selection = useMemo(() => readQueueSelection(params), [params]);
  const { filter, type, area, selectedId } = selection;
  // Immediate optimistic selection so clicking a row or pin highlights at 0 ms and shows a skeleton
  // in the detail panel while the server streams IssuePanel. Clears automatically once panelIssueId catches up.
  const [optimistic, setOptimistic] = useState<{ id: number; fromPanelId: number | null } | null>(null);
  const pendingIssueId = optimistic && optimistic.fromPanelId === panelIssueId && optimistic.id !== panelIssueId ? optimistic.id : null;
  const activeSelectedId = pendingIssueId ?? selectedId;

  const markSelecting = useCallback(
    (id: number) => {
      if (id !== panelIssueId) setOptimistic({ id, fromPanelId: panelIssueId });
    },
    [panelIssueId],
  );
  const clearOptimistic = useCallback(() => setOptimistic(null), []);

  const flags = useMemo(() => new Map(flagEntries), [flagEntries]);
  // Keep area choices stable while type and status filters change.
  const areas = useMemo(
    () =>
      [...new Map(all.filter((i) => i.area_en).map((i) => [i.area_en!, i.area_bn ?? i.area_en!])).entries()].sort((a, b) =>
        a[0].localeCompare(b[0]),
      ),
    [all],
  );
  // Not keyed on the selected issue: selecting one must not rebuild the map's pins and heat.
  const items = useMemo(() => applyQueueFilters(all, { filter, type, area }, flags), [all, filter, type, area, flags]);
  const points = useMemo(
    () =>
      items.map((i) => ({
        id: i.id,
        lat: i.lat,
        lng: i.lng,
        severity: i.severity,
        reportCount: i.report_count,
        label: `#CT-${i.id} · ${t.issueType[i.issue_type]}`,
      })),
    [items, t.issueType],
  );

  const href = (next: Parameters<typeof officerQueueHref>[1]) => withOfficerView(officerQueueHref({ filter, type, area, selectedId }, next), view);
  const filterLabel: Record<Filter, string> = {
    open: t.officer.filterOpen,
    new: t.officer.filterNew,
    unfinished: lang==='bn'?"অসমাপ্ত কাজ · সর্বোচ্চ অগ্রাধিকার":"Unfinished · highest priority",
    critical: t.officer.filterCritical,
    action: t.officer.filterAction,
    all: t.officer.filterAll,
  };

  return (
    <div className={activeSelectedId ? "officer-queue officer-queue-with-detail" : "officer-queue"}>
      <div className="stack officer-queue-main" style={{ gap: 24 }}>
        {view === "queue" && (
        <section className="card officer-queue-card">
          {activeSelectedId === null && (
            <p className="label-small officer-queue-hint">{t.officer.selectHint}</p>
          )}
          <div className="officer-filters">
            <nav className="filter-group officer-filter-group" aria-label={t.officer.colStatus}>
              <span className="label-small officer-filter-heading" aria-hidden="true">{t.officer.colStatus}</span>
              {FILTERS.map((f) => (
                <FilterLink key={f} href={href({ f, issue: null })} onSelect={clearOptimistic} className="filter-link" aria-current={f === filter ? "true" : undefined}>
                  {filterLabel[f]}
                </FilterLink>
              ))}
            </nav>
            <nav className="filter-group officer-filter-group" aria-label={t.officer.filterType}>
              <span className="label-small officer-filter-heading" aria-hidden="true">{t.officer.filterType}</span>
              <FilterLink href={href({ type: null, issue: null })} onSelect={clearOptimistic} className="filter-link" aria-current={!type ? "true" : undefined}>
                {t.officer.anyType}
              </FilterLink>
              {ISSUE_TYPES.filter((v) => v !== "other").map((v) => (
                <FilterLink key={v} href={href({ type: v, issue: null })} onSelect={clearOptimistic} className="filter-link" aria-current={v === type ? "true" : undefined}>
                  {t.issueType[v]}
                </FilterLink>
              ))}
            </nav>
            {areas.length > 0 && (
              <nav className="filter-group officer-filter-group" aria-label={t.officer.areaFilter}>
                <span className="label-small officer-filter-heading" aria-hidden="true">{t.officer.areaFilter}</span>
                <FilterLink href={href({ area: null, issue: null })} onSelect={clearOptimistic} className="filter-link" aria-current={!area ? "true" : undefined}>
                  {t.officer.anyArea}
                </FilterLink>
                {areas.map(([en, bn]) => (
                  <FilterLink key={en} href={href({ area: en, issue: null })} onSelect={clearOptimistic} className="filter-link" aria-current={en === area ? "true" : undefined}>
                    {lang === "bn" ? bn : en}
                  </FilterLink>
                ))}
              </nav>
            )}
          </div>

          {items.length === 0 ? (
            <p className="body-medium">{t.officer.empty}</p>
          ) : (
            <div className="table-wrap">
              <table className="md-table">
                <thead>
                  <tr>
                    <th>{t.officer.colTicket}</th>
                    <th>{t.officer.colDefect}</th>
                    <th>{t.officer.colSeverity}</th>
                    <th>{t.officer.colStatus}</th>
                    <th className="num">{t.officer.colReports}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => {
                    const flag = flags.get(i.id);
                    return (
                      <tr key={i.id} className={i.id === activeSelectedId ? "is-selected" : undefined}>
                        <td>
                          <Link href={href({ issue: i.id })} scroll={false} className="row-link officer-ticket" onClick={() => markSelecting(i.id)}>
                            <strong>#CT-{i.id}</strong>
                          </Link>
                        </td>
                        <td>
                          <Link href={href({ issue: i.id })} scroll={false} className="row-link" onClick={() => markSelecting(i.id)}>
                            <strong style={{ fontWeight: 500 }}>
                              {t.issueType[i.issue_type]} · {t.visualClass[i.visual_class]}
                            </strong>
                            <span className="label-small" style={{ display: "block" }}>
                              {[i.road_name ?? t.common.noRoad, lang === "bn" ? (i.area_bn ?? i.area_en) : i.area_en].filter(Boolean).join(" · ")}
                            </span>
                          </Link>
                        </td>
                        <td>
                          <SeverityScore score={i.severity} lang={lang} />
                        </td>
                        <td>
                          <span className={`tag ${statusTone(i.status)}`}>{t.status[i.status as keyof typeof t.status] ?? i.status}</span>
                          {flag && (
                            <span className={`tag ${["overdue","unfinished","phase_late"].includes(flag) ? "critical" : "warning"}`} style={{ display: "flex", marginTop: 4 }}>
                              {flag==='unfinished'?(lang==='bn'?"অসমাপ্ত · আবার বরাদ্দ দিন":"Unfinished · reassign"):
                                flag==='phase_late'?(lang==='bn'?"ধাপের সময় পার হয়েছে":"Phase past due"):
                                flag==='phase_review'?(lang==='bn'?"ধাপের অগ্রগতি যাচাই করুন":"Review phase progress"):
                                flag === "review" ? t.officer.flagReview : flag === "payable" ? t.officer.flagPayable : t.officer.flagOverdue}
                            </span>
                          )}
                        </td>
                        <td className="num">{num(i.report_count, lang)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        )}

        {view === "map" && (
          <OfficerMapSection
            points={points}
            selectedId={activeSelectedId}
            hotspots={hotspots}
            selection={selection}
            view={view}
            lang={lang}
            t={t}
            onSelectIssue={markSelecting}
          />
        )}
      </div>

      {activeSelectedId !== null && (
        <aside className="card card-high officer-detail-panel">
          {activeSelectedId === panelIssueId ? children : <DetailPanelSkeleton />}
        </aside>
      )}
    </div>
  );
}
