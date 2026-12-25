import { Suspense } from "react";
import { DamageBoxPhoto } from "@/components/issues/damage-box-photo";
import { SeverityBadge, SeverityBreakdown } from "@/components/issues/severity-breakdown";
import { AccountabilityView } from "@/components/officer/accountability-view";
import { requestTime } from "@/lib/accountability";
import { AssistantPanel } from "@/components/officer/assistant-panel";
import { OfficerQueue } from "@/components/officer/officer-queue";
import { AssignForm, OverrideForm, ReleaseButton, ReviewForm } from "@/components/officer/officer-forms";
import { PrivacyReviewPanel } from "@/components/officer/privacy-review-panel";
import { RoleGate } from "@/components/role-gate";
import { HandoffSuspense } from "@/components/motion/handoff-suspense";
import { PageHead, pickView, SectionTabs, type SectionTab } from "@/components/section-tabs";
import { AsymmetricSkeleton, CardSkeleton, DetailPanelSkeleton } from "@/components/skeletons";
import { PaymentLine, WorkOrderStepper, WorkOrderSummary } from "@/components/work-orders/work-order-card";
import {
  cachedAssignees,
  cachedHotspots,
  cachedOfficerQueueSummary,
  cachedOrderFlagEntries,
  cachedAccountabilityData,
  cachedPrivacyReviewQueue,
} from "@/lib/cached-reads";
import { listIssueWorkOrders } from "@/lib/dashboard";
import { dateTime } from "@/lib/format";
import { googleMapsUrl } from "@/lib/geo";
import { dict, num, type Dict, type Lang } from "@/lib/i18n";
import { getIssue } from "@/lib/issues";
import { OFFICER_VIEWS, readQueueSelection, type OfficerView } from "@/lib/officer-queue";
import { getSession } from "@/lib/session";
import { listIssueHistory, listOffers } from "@/lib/workflow";
import { PhaseProgress, PhaseDeadlineRefresh } from "@/components/work-orders/phase-progress";

// Assigning cites the policy via an embedding lookup; leave headroom.
export const maxDuration = 60;

export default function OfficerPage({ searchParams }: PageProps<"/officer">) {
  return (
    <Suspense fallback={<AsymmetricSkeleton />}>
      <OfficerView searchParams={searchParams} />
    </Suspense>
  );
}

async function OfficerView({ searchParams }: Pick<PageProps<"/officer">, "searchParams">) {
  const [{ lang, role, staff }, query] = await Promise.all([getSession(), searchParams]);
  if (role !== "officer") return <RoleGate role="officer" lang={lang} staff={staff} />;
  const t = dict(lang);

  const view = pickView(query.view, OFFICER_VIEWS);
  const { selectedId } = readQueueSelection(new URLSearchParams(typeof query.issue === "string" ? { issue: query.issue } : {}));
  const tabs: SectionTab<OfficerView>[] = [
    { id: "queue", label: t.officer.tabQueue },
    { id: "map", label: t.officer.tabMap },
    { id: "accountability", label: t.officer.tabAccountability },
    { id: "privacy", label: t.officer.tabPrivacy },
    { id: "assistant", label: t.officer.tabAssistant },
  ];
  // The selected issue stays open when moving between the queue and the map.
  const keep = { issue: selectedId && (view === "queue" || view === "map") ? String(selectedId) : undefined };

  return (
    <>
      <PageHead title={t.officer.title} intro={t.officer.subtitle} />
      <PhaseDeadlineRefresh/>
      <SectionTabs tabs={tabs} current={view} base="/officer" keep={keep} label={t.officer.sections} />
      {(view === "queue" || view === "map") && (
        <Suspense fallback={<AsymmetricSkeleton />}>
          <QueueView view={view} selectedId={selectedId} lang={lang} />
        </Suspense>
      )}
      {view === "privacy" && (
        <HandoffSuspense fallback={<CardSkeleton height={240} />}>
          <PrivacyReviewSection lang={lang} />
        </HandoffSuspense>
      )}
      {view === "accountability" && (
        <HandoffSuspense fallback={<CardSkeleton height={320} />}>
          <AccountabilitySection lang={lang} />
        </HandoffSuspense>
      )}
      {view === "assistant" && <AssistantPanel t={t.assistant} />}
    </>
  );
}

async function QueueView({ view, selectedId, lang }: { view: "queue" | "map"; selectedId: number | null; lang: Lang }) {
  const t = dict(lang);
  const [all, flagEntries, hotspots] = await Promise.all([
    cachedOfficerQueueSummary(),
    cachedOrderFlagEntries(),
    view === "map" ? cachedHotspots() : [],
  ]);
  return (
    <OfficerQueue all={all} flagEntries={flagEntries} hotspots={hotspots} panelIssueId={selectedId} view={view} lang={lang}
      t={{ officer: t.officer, issueType: t.issueType, visualClass: t.visualClass, common: t.common, status: t.status }}>
      {selectedId && (
        <HandoffSuspense key={selectedId} fallback={<DetailPanelSkeleton />}>
          <IssuePanel issueId={selectedId} lang={lang} />
        </HandoffSuspense>
      )}
    </OfficerQueue>
  );
}

async function AccountabilitySection({ lang }: { lang: Lang }) {
  const [data, nowMs] = await Promise.all([cachedAccountabilityData(), requestTime()]);
  return <AccountabilityView data={data} nowMs={nowMs} lang={lang} t={dict(lang)} />;
}

async function PrivacyReviewSection({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const privacyItems = await cachedPrivacyReviewQueue(20).catch(() => []);
  return <PrivacyReviewPanel items={privacyItems} lang={lang} issueTypeLabels={t.issueType} />;
}

async function IssuePanel({ issueId, lang }: { issueId: number; lang: Lang }) {
  const t = dict(lang);
  const [issue, orders, assignees, history, offers] = await Promise.all([
    getIssue(issueId, { includeOriginal: true }),
    listIssueWorkOrders(issueId),
    cachedAssignees(),
    listIssueHistory(issueId),
    listOffers(issueId),
  ]);
  if (!issue) return <p className="body-medium">{t.issue.notFound}</p>;

  const stored = issue.severity_components;
  const active = orders.find((o) => ["open", "in_progress", "submitted", "approved"].includes(o.status));
  const closedIssue = ["fixed", "confirmed", "rejected"].includes(issue.status);
  const canAssign = !closedIssue && !orders.some((o) => ["open", "in_progress", "submitted"].includes(o.status));
  const unfinished=orders.find(o=>o.phasePlan?.state==='stopped');
  const reason = lang === "bn" ? (issue.ai_reason_bn ?? issue.ai_reason_en) : issue.ai_reason_en;
  const formT = { officer: t.officer, issueType: t.issueType, visualClass: t.visualClass, common: t.common };

  return (
    <div className="stack">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="eyebrow">#CT-{issue.id} · {t.officer.aiEvidence}</div>
          <h2 className="headline-small" style={{ marginTop: 4 }}>
            {t.issueType[issue.issue_type]} · {t.visualClass[issue.visual_class]}
          </h2>
          <p className="label-small">
            {[issue.road_name ?? t.common.noRoad, lang === "bn" ? (issue.area_bn ?? issue.area_en) : issue.area_en, dateTime(issue.created_at, lang)]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <a href={googleMapsUrl(issue.lat, issue.lng)} target="_blank" rel="noopener noreferrer" className="text-link" style={{ fontSize: "0.9375rem" }}>
            {t.common.openInMaps} ↗
          </a>
          {stored.officer_score !== undefined && (
            <span className="tag primary" style={{ marginTop: 4 }}>
              {t.officer.overridden}
            </span>
          )}
        </div>
        <SeverityBadge score={issue.severity} lang={lang} />
      </div>

      {issue.photoUrl && (
        <DamageBoxPhoto src={issue.photoUrl} boxes={issue.roadDamageBoxes} mode={issue.roadDamageMode} maxHeight={240} />
      )}

      {reason && (
        <div className="panel">
          <div className="eyebrow" style={{ marginBottom: 4 }}>
            {t.issue.reason}
          </div>
          <p style={{ fontSize: "0.9375rem" }}>{reason}</p>
          <p className="label-small" style={{ marginTop: 6 }}>
            {t.officer.confidence}: {num(Math.round((issue.ai_confidence ?? 0) * 100), lang)}%
          </p>
        </div>
      )}

      <SeverityBreakdown severity={stored} lang={lang} t={t.issue} collapsible />
      {orders.filter(o=>o.phasePlan).map(o=><PhaseProgress key={o.id} plan={o.phasePlan!} lang={lang} officer/>)}

      <section className="panel">
        <div className="eyebrow" style={{ marginBottom: 8 }}>
          {t.officer.workOrders}
        </div>
        {orders.length === 0 && <p className="body-medium">{t.officer.noWorkOrders}</p>}
        {active && (
          <div className="stack" style={{ gap: 12 }}>
            <WorkOrderStepper order={active} citizenConfirmed={issue.status === "confirmed"} lang={lang} />
            <WorkOrderSummary order={active} lang={lang} />
            {active.status === "submitted" && active.proofs[0] && (
              <div className="stack" style={{ gap: 10 }}>
                <div className="title-medium">{t.officer.reviewTitle}</div>
                <p className="body-medium" style={{ fontSize: "0.9375rem" }}>
                  {t.officer.reviewHelp}
                </p>
                <div className="photo-pair">
                  {issue.photoUrl && (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed URL */}
                      <img src={issue.photoUrl} alt="" loading="lazy" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
                      <figcaption className="label-small">{t.common.before}</figcaption>
                    </figure>
                  )}
                  {active.proofs[0].photoUrl && (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed URL */}
                      <img src={active.proofs[0].photoUrl} alt="" loading="lazy" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
                      <figcaption className="label-small">{t.common.after}</figcaption>
                    </figure>
                  )}
                </div>
                <ReviewForm workOrderId={active.id} t={formT} />
              </div>
            )}
            <PaymentLine order={active} lang={lang} />
            {active.status === "approved" && active.payment_status === "eligible" && issue.status !== "disputed" && (
              <div>
                <p className="label-small" style={{ marginBottom: 8 }}>
                  {t.officer.releaseHelp}
                </p>
                <ReleaseButton workOrderId={active.id} labels={{ hold: t.officer.releaseHold, hint: t.officer.releaseHoldHint, again: t.officer.releaseAgain }} />
              </div>
            )}
          </div>
        )}
        {!active && orders[0] && <WorkOrderSummary order={orders[0]} lang={lang} />}
      </section>

      {canAssign && offers.length > 0 && (
        <section className="panel">
          <div className="title-medium">{t.officer.offersTitle}</div>
          <p className="body-medium" style={{ fontSize: "0.9375rem", margin: "4px 0 8px" }}>
            {t.officer.offersHelp}
          </p>
          <ul className="factor-list">
            {offers.map((o) => (
              <li key={o.id}>
                <span>
                  <span style={{ fontWeight: 500 }}>{o.ngoName}</span>
                  {o.note && (
                    <span className="label-small" style={{ display: "block" }}>
                      {o.note}
                    </span>
                  )}
                </span>
                <span className="label-small">{dateTime(o.createdAt, lang)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canAssign && (
        <section className="panel">
          <div className="title-medium">{t.officer.assignTitle}</div>
          <p className="body-medium" style={{ fontSize: "0.9375rem", margin: "4px 0 12px" }}>
            {t.officer.assignHelp}
          </p>
          <AssignForm issueId={issue.id} contractors={assignees.contractors} ngos={assignees.ngos} t={formT} lang={lang}
            unfinished={!active&&unfinished?{baseline:unfinished.phasePlan!.completed_percent,remainingCost:(unfinished.agreed_cost??0)-unfinished.phasePlan!.partial_amount}:undefined}/>
        </section>
      )}

      {!closedIssue ? (
        <details className="panel">
          <summary className="title-medium" style={{ cursor: "pointer" }}>
            {t.officer.overrideTitle}
          </summary>
          <p className="body-medium" style={{ fontSize: "0.9375rem", margin: "6px 0 12px" }}>
            {t.officer.overrideHelp}
          </p>
          <OverrideForm
            issueId={issue.id}
            current={{ issueType: issue.issue_type, visualClass: issue.visual_class, severity: issue.severity }}
            t={formT}
          />
        </details>
      ) : (
        !active && <p className="label-small">{t.officer.closed}</p>
      )}

      <IssueHistory entries={history} t={t} lang={lang} />
    </div>
  );
}

type HistoryEntry = Awaited<ReturnType<typeof listIssueHistory>>[number];

/** Short detail for the entries where the payload says something an officer needs. */
function historyDetail(e: HistoryEntry, t: Dict): string | null {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  switch (e.action) {
    case "ai_override":
      return typeof p.reason === "string" ? p.reason : null;
    case "repair_proof_submitted":
      return typeof p.verdict === "string" ? (t.verdict[p.verdict as keyof Dict["verdict"]] ?? p.verdict) : null;
    case "repair_reviewed":
      return [p.decision, p.reason].filter((v) => typeof v === "string").join(": ") || null;
    case "repair_disputed":
    case "ngo_offer":
      return typeof p.comment === "string" ? p.comment : typeof p.note === "string" ? p.note : null;
    default:
      return null;
  }
}

/** Every recorded step for this issue, oldest first (the original AI result and each correction). */
function IssueHistory({ entries, t, lang }: { entries: HistoryEntry[]; t: Dict; lang: Lang }) {
  return (
    <details className="panel">
      <summary className="title-medium" style={{ cursor: "pointer" }}>
        {t.officer.historyTitle} ({num(entries.length, lang)})
      </summary>
      {entries.length === 0 ? (
        <p className="body-medium" style={{ marginTop: 8 }}>
          {t.officer.historyEmpty}
        </p>
      ) : (
        <ul className="factor-list" style={{ marginTop: 8 }}>
          {entries.map((e) => {
            const detail = historyDetail(e, t);
            return (
              <li key={e.id} style={{ alignItems: "flex-start" }}>
                <span>
                  <span style={{ fontWeight: 500 }} title={e.action}>
                    {t.auditActions[e.action] ?? e.action}
                  </span>
                  <span className="label-small" style={{ display: "block" }}>
                    {e.actor_name}
                    {detail ? ` · ${detail}` : ""}
                  </span>
                </span>
                <span className="label-small" style={{ whiteSpace: "nowrap" }}>
                  {dateTime(e.created_at, lang)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}
