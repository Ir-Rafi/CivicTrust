import Image from "next/image";
import { Suspense } from "react";
import { ExampleChip, ExampleDay, examplePlace, PhotoCredit } from "@/components/examples/example-parts";
import { WorkflowExamples } from "@/components/workflow-examples";
import type { BayesianRatingResult } from "@/lib/rating-math";
import { HandoffSuspense } from "@/components/motion/handoff-suspense";
import { PageHead, pickView, SectionTabs, ViewIntro, type SectionTab } from "@/components/section-tabs";
import { CardSkeleton, MetricStripSkeleton, PageSkeleton } from "@/components/skeletons";
import {
  cachedContractorScorecards,
  cachedFlagCounts,
  cachedIssueTotals,
  cachedPaymentSummary,
  cachedPublicIssues,
  cachedPublicLog,
  cachedPublicRepairGallery,
  cachedWardStats,
} from "@/lib/cached-reads";
import { dateOnly, dateTime, statusTone, taka } from "@/lib/format";
import { dict, fill, num, type Dict, type Lang } from "@/lib/i18n";
import type { PublicEvent, PublicPlace } from "@/lib/public-log";
import { getLang } from "@/lib/session";
import { EXAMPLE_TARGETS, exampleScorecards, examplesToShow, galleryExamples, interleaveByType } from "@/lib/workflow-example-rules";
import { workflowExamplesOrNone } from "@/lib/workflow-examples";

type WardRow = { ward_id: number; ward_name_en: string | null; ward_name_bn: string | null; open_count: number; fixed_count: number; avg_fix_hours: number | null };
type Scorecard = {
  completion_score: number | null;
  completion_jobs: number;
  contractor_id: number;
  contractor_name: string;
  company: string | null;
  assigned_count: number;
  approved_count: number;
  rejected_count: number;
  disputed_count: number;
  on_time_rate: number | string | null;
  rating?: BayesianRatingResult;
};

const VIEWS = ["problems", "updates", "gallery", "contractors", "areas", "examples"] as const;
type View = (typeof VIEWS)[number];

export default function PublicPage({ searchParams }: PageProps<"/public">) {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <PublicView searchParams={searchParams} />
    </Suspense>
  );
}

async function PublicView({ searchParams }: Pick<PageProps<"/public">, "searchParams">) {
  const [lang, query] = await Promise.all([getLang(), searchParams]);
  const t = dict(lang);
  const view = pickView(query.view, VIEWS);
  const p = t.publicPortal;
  const tabs: SectionTab<View>[] = [
    { id: "problems", label: p.tabProblems },
    { id: "updates", label: p.tabUpdates },
    { id: "gallery", label: p.tabGallery },
    { id: "contractors", label: p.tabContractors },
    { id: "areas", label: p.tabAreas },
    { id: "examples", label: t.examples.tab },
  ];
  return (
    <>
      <PageHead title={p.title} intro={p.subtitle} />
      <HandoffSuspense fallback={<MetricStripSkeleton />}>
        <Headline lang={lang} />
      </HandoffSuspense>
      <SectionTabs tabs={tabs} current={view} base="/public" label={p.sections} />
      <HandoffSuspense key={view} fallback={<CardSkeleton height={320} />}>
        {view === "problems" && <Tracker lang={lang} />}
        {view === "updates" && <UpdateLog lang={lang} />}
        {view === "gallery" && <RepairGallery lang={lang} />}
        {view === "contractors" && <Scorecards lang={lang} />}
        {view === "areas" && <ByArea lang={lang} />}
        {view === "examples" && <WorkflowExamples lang={lang} />}
      </HandoffSuspense>
    </>
  );
}

async function Headline({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const [totals, money] = await Promise.all([cachedIssueTotals(), cachedPaymentSummary()]);
  const rate = totals.total ? Math.round((totals.fixed / totals.total) * 1000) / 10 : 0;
  const figures: { label: string; value: string; note?: string; color?: string }[] = [
    { label: t.publicPortal.total, value: num(totals.total, lang), note: t.publicPortal.pilotZone, color: "var(--md-primary)" },
    { label: t.publicPortal.fixed, value: num(totals.fixed, lang), note: fill(t.publicPortal.fixedRate, { n: num(rate, lang, 1) }), color: "var(--md-success)" },
    {
      label: t.publicPortal.released,
      value: taka(money.released, lang),
      note:
        totals.avgFixHours === null
          ? undefined
          : `${t.publicPortal.avgFix}: ${fill(t.publicPortal.hours, { n: num(totals.avgFixHours, lang, 1) })}`,
    },
    { label: t.publicPortal.withheld, value: taka(money.withheld, lang), color: "var(--md-error)" },
  ];
  return (
    <div className="figure-strip">
      {figures.map((f) => (
        <div key={f.label}>
          <div className="figure-label">{f.label}</div>
          <div className="figure-value" style={f.color ? { color: f.color } : undefined}>
            {f.value}
          </div>
          {f.note && <div className="figure-note">{f.note}</div>}
        </div>
      ))}
    </div>
  );
}

async function Scorecards({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const [rows, flagCounts, examples] = (await Promise.all([cachedContractorScorecards(), cachedFlagCounts(), workflowExamplesOrNone()])) as [
    Scorecard[],
    Record<string, number>,
    Awaited<ReturnType<typeof workflowExamplesOrNone>>,
  ];
  const exampleCards = exampleScorecards(examples).slice(0, examplesToShow(rows.length, EXAMPLE_TARGETS.scorecards));
  return (
    <section>
      <ViewIntro title={t.publicPortal.scorecards} note={t.publicPortal.scorecardsNote} />
      {exampleCards.length > 0 && <p className="label-small" style={{ marginBottom: 12 }}>{t.examples.inline}</p>}
      {rows.length === 0 && exampleCards.length === 0 ? (
        <p className="body-medium">{t.publicPortal.noScorecards}</p>
      ) : (
        <div className="table-wrap">
          <table className="md-table">
            <thead>
              <tr>
                <th>{t.publicPortal.colContractor}</th>
                <th className="num">{t.publicPortal.colJobs}</th>
                <th className="num">{t.publicPortal.colApproved}</th>
                <th className="num">{t.publicPortal.colRejected}</th>
                <th className="num">{t.publicPortal.colDisputed}</th>
                <th className="num">{t.publicPortal.colOnTime}</th>
                <th className="num">{t.rating.colRating}</th>
                <th className="num">{lang==='bn'?'কাজ সম্পাদন / ১০০':'Completion / 100'}</th>
                <th className="num">{t.accountability.publicFlags}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const onTime = r.on_time_rate === null ? null : Number(r.on_time_rate);
                return (
                  <tr key={r.contractor_id}>
                    <td>
                      <strong style={{ fontWeight: 500 }}>{r.contractor_name}</strong>
                      {r.company && (
                        <span className="label-small" style={{ display: "block" }}>
                          {r.company}
                        </span>
                      )}
                    </td>
                    <td className="num">{num(r.assigned_count, lang)}</td>
                    <td className="num" style={{ color: "var(--md-success)", fontWeight: 600 }}>
                      {num(r.approved_count, lang)}
                    </td>
                    <td className="num" style={{ color: r.rejected_count ? "var(--md-error)" : undefined, fontWeight: r.rejected_count ? 600 : undefined }}>
                      {num(r.rejected_count, lang)}
                    </td>
                    <td className="num" style={{ color: r.disputed_count ? "var(--md-error)" : undefined }}>
                      {num(r.disputed_count, lang)}
                    </td>
                    <td className="num">{onTime === null ? <span className="label-small">{t.publicPortal.notDue}</span> : `${num(onTime, lang, 1)}%`}</td>
                    <td className="num">
                      {r.rating?.score == null ? (
                        <span className="label-small">{t.rating.notRated}</span>
                      ) : (
                        <>
                          ★ {num(r.rating.score, lang, 1)}
                          <span className="label-small" style={{ display: "block" }}>
                            {lang === "bn" ? r.rating.labelBn : r.rating.labelEn}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="num" style={{ color: flagCounts[`contractor:${r.contractor_id}`] ? "var(--md-error)" : undefined }}>
                      {r.completion_score===null?'—':num(r.completion_score,lang,1)}
                      <span className="label-small" style={{display:'block'}}>{num(r.completion_jobs,lang)} {lang==='bn'?'টি ধাপভিত্তিক কাজ':'phased jobs'}</span>
                    </td>
                    <td className="num" style={{ color: flagCounts[`contractor:${r.contractor_id}`] ? "var(--md-error)" : undefined }}>
                      {num(flagCounts[`contractor:${r.contractor_id}`] ?? 0, lang)}
                    </td>
                  </tr>
                );
              })}
              {exampleCards.map((c) => (
                <tr key={`example-${c.crew}`} className="example-row">
                  <td>
                    <strong style={{ fontWeight: 500 }}>{t.examples.crews[c.crew]}</strong> <ExampleChip lang={lang} />
                  </td>
                  <td className="num">{num(c.jobs, lang)}</td>
                  <td className="num" style={{ color: "var(--md-success)", fontWeight: 600 }}>{num(c.approved, lang)}</td>
                  <td className="num">—</td>
                  <td className="num" style={{ color: c.disputed ? "var(--md-error)" : undefined }}>{num(c.disputed, lang)}</td>
                  <td className="num">{c.onTimeRate === null ? <span className="label-small">{t.publicPortal.notDue}</span> : `${num(c.onTimeRate, lang, 1)}%`}</td>
                  <td className="num">
                    {c.rating.score == null ? (
                      <span className="label-small">{t.rating.notRated}</span>
                    ) : (
                      <>
                        ★ {num(c.rating.score, lang, 1)}
                        <span className="label-small" style={{ display: "block" }}>{t.examples.sampleRating}</span>
                      </>
                    )}
                  </td>
                  <td className="num">—</td>
                  <td className="num">—</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

async function ByArea({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const wards = (await cachedWardStats()) as WardRow[];
  const totals = wards.length === 0 ? await cachedIssueTotals() : null;
  // Negative ids: OpenStreetMap areas, used until official ward boundaries are loaded.
  const osmAreas = wards.some((w) => w.ward_id < 0);
  const rows = totals
    ? [{ key: "pilot", name: t.publicPortal.pilotZone, open: totals.open, fixed: totals.fixed, avg: totals.avgFixHours }]
    : wards.map((w) => ({
        key: String(w.ward_id),
        name: (lang === "bn" ? w.ward_name_bn : null) ?? w.ward_name_en ?? t.publicPortal.otherAreas,
        open: Number(w.open_count),
        fixed: Number(w.fixed_count),
        avg: w.avg_fix_hours,
      }));
  return (
    <section>
      <ViewIntro title={t.publicPortal.byArea} />
      <div className="table-wrap">
        <table className="md-table">
          <thead>
            <tr>
              <th>{t.publicPortal.area}</th>
              <th className="num">{t.publicPortal.open}</th>
              <th className="num">{t.publicPortal.fixedCol}</th>
              <th className="num">{t.publicPortal.avgCol}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.name}</td>
                <td className="num">{num(r.open, lang)}</td>
                <td className="num">{num(r.fixed, lang)}</td>
                <td className="num">{r.avg === null ? "—" : fill(t.publicPortal.hours, { n: num(r.avg, lang, 1) })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(totals || osmAreas) && (
        <p className="label-small" style={{ marginTop: 12 }}>
          {totals ? t.publicPortal.noWards : t.publicPortal.areasFromOsm}
        </p>
      )}
    </section>
  );
}

function placeText(place: PublicPlace, t: Dict, lang: Lang): string {
  const area = place.area ? (lang === "bn" ? (place.area.bn ?? place.area.en) : (place.area.en ?? place.area.bn)) : null;
  const near = place.landmark ? fill(t.publicPortal.near, { name: place.landmark.name }) : null;
  return [place.road ?? t.common.noRoad, area, near].filter(Boolean).join(" · ");
}

function StepDate({ at, lang }: { at: string | null; lang: Lang }) {
  if (!at) return <span className="label-small">—</span>;
  return (
    <span className="tag verified" title={dateTime(at, lang)}>
      {dateOnly(at, lang)}
    </span>
  );
}

/** Where each problem is and whether it is assigned or fixed. */
async function Tracker({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const [issues, examples] = await Promise.all([cachedPublicIssues(), workflowExamplesOrNone()]);
  const exampleRows = interleaveByType(examples).slice(0, examplesToShow(issues.length, EXAMPLE_TARGETS.problems));
  return (
    <section>
      <ViewIntro title={t.publicPortal.tracker} note={t.publicPortal.trackerNote} />
      {exampleRows.length > 0 && <p className="label-small" style={{ marginBottom: 12 }}>{t.examples.inline}</p>}
      {issues.length === 0 && exampleRows.length === 0 ? (
        <p className="body-medium">{t.publicPortal.trackerEmpty}</p>
      ) : (
        <div className="table-wrap">
          <table className="md-table">
            <thead>
              <tr>
                <th>{t.publicPortal.colProblem}</th>
                <th>{t.publicPortal.stepReported}</th>
                <th>{t.publicPortal.stepAssigned}</th>
                <th>{t.publicPortal.stepFixed}</th>
                <th>{t.publicPortal.colCitizen}</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((i) => (
                <tr key={i.id}>
                  <td style={{ minWidth: 260 }}>
                    <strong style={{ fontWeight: 600 }}>{t.issueType[i.issue_type]}</strong>
                    <span className="label-small" style={{ display: "block" }}>
                      {placeText(i.place, t, lang)}
                      {i.report_count > 1 && ` · ${fill(t.publicPortal.reportsBy, { n: num(i.report_count, lang) })}`}
                    </span>
                  </td>
                  <td>
                    <StepDate at={i.reported_at} lang={lang} />
                  </td>
                  <td>
                    <StepDate at={i.assigned_at} lang={lang} />
                  </td>
                  <td>
                    <StepDate at={i.fixed_at} lang={lang} />
                  </td>
                  <td>
                    {i.stage === "confirmed" || i.stage === "disputed" ? (
                      <span className={`tag ${statusTone(i.stage)}`}>{t.status[i.stage]}</span>
                    ) : (
                      <span className="label-small">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {exampleRows.map((e) => (
                <tr key={`example-${e.id}`} className="example-row">
                  <td style={{ minWidth: 260 }}>
                    <strong style={{ fontWeight: 600 }}>{t.issueType[e.issueType]}</strong> <ExampleChip lang={lang} />
                    <span className="label-small" style={{ display: "block" }}>{examplePlace(e, lang)}</span>
                  </td>
                  <td>
                    <ExampleDay days={0} lang={lang} />
                  </td>
                  <td>
                    <ExampleDay days={e.daysToAssign} lang={lang} />
                  </td>
                  <td>
                    <ExampleDay days={e.daysToFix} lang={lang} />
                  </td>
                  <td>
                    {e.stage === "confirmed" || e.stage === "disputed" ? (
                      <span className={`tag ${statusTone(e.stage)}`}>{t.status[e.stage]}</span>
                    ) : (
                      <span className="label-small">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function eventLabel(e: PublicEvent, t: Dict): string {
  switch (e.kind) {
    case "reported":
      return t.publicPortal.evReported;
    case "assigned":
      return t.publicPortal.evAssigned;
    case "started":
      return t.publicPortal.evStarted;
    case "fixed":
      return e.verified_by === "officer" ? t.publicPortal.evFixedOfficer : t.publicPortal.evFixedAi;
    case "not_accepted":
      return t.publicPortal.evNotAccepted;
    case "overdue":
      return t.publicPortal.evOverdue;
    case "disputed":
      return t.publicPortal.evDisputed;
    case "confirmed":
      return t.publicPortal.evConfirmed;
  }
}

const EVENT_TONE: Record<PublicEvent["kind"], string> = {
  reported: "moderate",
  assigned: "primary",
  started: "primary",
  fixed: "verified",
  not_accepted: "critical",
  overdue: "critical",
  disputed: "critical",
  confirmed: "verified",
};

/** Plain-language log, newest first; each line links back to its hash-chained audit record. */
async function UpdateLog({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const events = await cachedPublicLog();
  return (
    <section>
      <ViewIntro title={t.publicPortal.log} note={t.publicPortal.logNote} />
      {events.length === 0 ? (
        <p className="body-medium">{t.publicPortal.logEmpty}</p>
      ) : (
        <div className="table-wrap">
          <table className="md-table">
            <thead>
              <tr>
                <th>{t.publicPortal.colWhat}</th>
                <th>{t.publicPortal.colProblem}</th>
                <th>{t.publicPortal.colWhen}</th>
                <th className="num">{t.publicPortal.auditRecord}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td style={{ minWidth: 220 }}>
                    <span className={`tag ${EVENT_TONE[e.kind]}`} style={{ whiteSpace: "normal" }}>
                      {eventLabel(e, t)}
                    </span>
                  </td>
                  <td style={{ minWidth: 240 }}>
                    <strong style={{ fontWeight: 600 }}>{t.issueType[e.issue.issue_type]}</strong>
                    <span className="label-small" style={{ display: "block" }}>
                      {placeText(e.issue.place, t, lang)}
                    </span>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>{dateTime(e.at, lang)}</td>
                  <td className="num">#{num(e.id, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Before/after gallery of checked repairs: strictly blurred, officer-approved display copies only. */
async function RepairGallery({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const [pairs, examples] = await Promise.all([cachedPublicRepairGallery(12).catch(() => []), workflowExamplesOrNone()]);
  const examplePairs = galleryExamples(examples).slice(0, examplesToShow(pairs.length, EXAMPLE_TARGETS.gallery));
  return (
    <section>
      <ViewIntro title={t.publicPortal.galleryTitle} note={t.publicPortal.galleryNote} />
      {pairs.length === 0 && <p className="card card-low body-medium" style={{ marginBottom: 16 }}>{t.publicPortal.galleryEmpty}</p>}
      {examplePairs.length > 0 && <p className="label-small" style={{ marginBottom: 12 }}>{t.examples.inline}</p>}
      {pairs.length === 0 && examplePairs.length === 0 ? null : (
        <div className="grid gap-6" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 360px), 1fr))" }}>
          {pairs.map((pair) => (
            <article key={pair.issueId} className="panel stack lazy-card" style={{ gap: 10 }}>
              <div className="flex items-center justify-between gap-2">
                <strong className="title-medium">{t.issueType[pair.issueType]}</strong>
                <span className="label-small">{dateOnly(pair.fixedAt, lang)}</span>
              </div>
              <p className="label-small">{placeText(pair.place, t, lang)}</p>
              <div className="photo-pair">
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element -- approved blurred display URL */}
                  <img src={pair.beforeUrl} alt="" loading="lazy" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
                  <figcaption className="label-small">{t.common.before}</figcaption>
                </figure>
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element -- approved blurred display URL */}
                  <img src={pair.afterUrl} alt="" loading="lazy" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
                  <figcaption className="label-small">{t.common.after}</figcaption>
                </figure>
              </div>
            </article>
          ))}
          {examplePairs.map((e) => (
            <article key={`example-${e.id}`} className="panel stack" style={{ gap: 10 }}>
              <strong className="title-medium">
                {t.issueType[e.issueType]} <ExampleChip lang={lang} />
              </strong>
              <p className="label-small">{e.title[lang]} · {examplePlace(e, lang)}</p>
              {e.after ? (
                <div className="photo-pair">
                  {[e.photo, e.after].map((photo, index) => (
                    <figure key={photo.id}>
                      <Image src={photo.src} width={photo.width} height={photo.height} sizes="(max-width: 760px) 46vw, 220px" alt=""
                        className="photo" style={{ width: "100%", height: "auto", aspectRatio: "4 / 3", objectFit: "cover" }} />
                      <figcaption className="label-small">{index === 0 ? t.examples.before : t.examples.after}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : (
                <figure>
                  <Image src={e.photo.src} width={e.photo.width} height={e.photo.height} sizes="(max-width: 760px) 92vw, 440px" alt=""
                    style={{ width: "100%", height: "auto", borderRadius: 10 }} />
                  <figcaption className="label-small">{t.examples.beforeAfter}</figcaption>
                </figure>
              )}
              <PhotoCredit photos={e.after ? [e.photo, e.after] : [e.photo]} lang={lang} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
