import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { type ImpactChartsProps } from "@/components/impact/impact-charts";
import { ImpactChartsLazy } from "@/components/impact/impact-charts-lazy";
import { PageHead, pickView, SectionTabs, ViewIntro, viewHref, type SectionTab } from "@/components/section-tabs";
import { ProjectDocNav } from "@/components/project-doc-nav";
import { PageSkeleton } from "@/components/skeletons";
import { cachedKpis } from "@/lib/cached-reads";
import type { Kpis } from "@/lib/kpi";
import { KPI_MIN_SAMPLE, parseSince, sampleStatus } from "@/lib/kpi-math";
import { modelNames } from "@/lib/env";
import { dateOnly } from "@/lib/format";
import { DUPLICATE_RADIUS_M } from "@/lib/geo";
import { num, type Lang } from "@/lib/i18n";
import { getLang } from "@/lib/session";

// Expected outcomes next to what the live system has actually measured. Every figure is computed
// from the database (same code as `pnpm kpi`) and cached briefly with tag invalidation on writes.
// Window: ?since=YYYY-MM-DD, else KPI_SINCE from the environment, else all records.

export default function ImpactPage({ searchParams }: PageProps<"/impact">) {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <Impact searchParams={searchParams} />
    </Suspense>
  );
}

type Tr = (en: string, bn: string) => string;

async function Impact({ searchParams }: Pick<PageProps<"/impact">, "searchParams">) {
  const [lang, query] = await Promise.all([getLang(), searchParams]);
  const tr: Tr = (en, bn) => (lang === "en" ? en : bn);
  const sinceParam = typeof query.since === "string" ? query.since : undefined;
  const since = sinceParam === "all" ? null : parseSince(sinceParam) ?? parseSince(process.env.KPI_SINCE);
  const k = await cachedKpis(since);

  const view = pickView(query.view, VIEWS);
  const tabs: SectionTab<View>[] = [
    { id: "charts", label: tr("Charts", "চার্ট") },
    { id: "outcomes", label: tr("Expected outcomes", "প্রত্যাশিত ফল") },
    { id: "reliability", label: tr("AI reliability", "এআই-এর নির্ভরযোগ্যতা") },
    { id: "audit", label: tr("Audit records", "অডিট রেকর্ড") },
  ];

  return (
    <>
      <ProjectDocNav current="/impact" lang={lang} />
      <PageHead
        title={tr("Impact and prototype results", "প্রভাব ও প্রোটোটাইপের ফল")}
        intro={tr(
          `Figures come from the prototype database and may include team testing. Samples below ${KPI_MIN_SAMPLE} records are marked as early data.`,
          `পরিসংখ্যান প্রোটোটাইপের ডেটাবেস থেকে আসে এবং তাতে দলের পরীক্ষার রেকর্ডও থাকতে পারে। ${num(KPI_MIN_SAMPLE, lang)}টির কম রেকর্ডের নমুনাকে প্রাথমিক ডেটা হিসেবে দেখানো হয়।`,
        )}
      >
        <p className="label-small" style={{ marginTop: 8 }}>
          {since
            ? tr(`Records from ${dateOnly(`${since}T00:00:00+06:00`, lang)} onwards.`, `${dateOnly(`${since}T00:00:00+06:00`, lang)} থেকে পরের রেকর্ড।`)
            : tr("All records so far.", "এ পর্যন্ত সব রেকর্ড।")}
        </p>
      </PageHead>

      <form action="/impact" method="get" className="impact-period">
        {view !== VIEWS[0] && <input type="hidden" name="view" value={view} />}
        <div>
          <label htmlFor="impact-since">{tr("Include records from", "যে তারিখ থেকে রেকর্ড দেখাবেন")}</label>
          <input id="impact-since" className="input-filled" type="date" name="since" defaultValue={since ?? ""} required />
        </div>
        <button className="btn btn-tonal" type="submit">{tr("Apply", "প্রয়োগ করুন")}</button>
        {since && <Link className="text-link" href={viewHref("/impact", view, VIEWS[0], { since: "all" })}>{tr("Show all records", "সব রেকর্ড দেখুন")}</Link>}
      </form>

      <div className="figure-strip">
        {[
          { label: tr("Issues", "সমস্যা"), value: k.counts.issues },
          { label: tr("Reports", "রিপোর্ট"), value: k.counts.reports },
          { label: tr("Work orders", "কাজের আদেশ"), value: k.counts.workOrders },
          { label: tr("Repair photos", "মেরামতের ছবি"), value: k.counts.repairProofs },
        ].map((f) => (
          <div key={f.label}>
            <div className="figure-label">{f.label}</div>
            <div className="figure-value">{num(f.value, lang)}</div>
          </div>
        ))}
      </div>

      <SectionTabs tabs={tabs} current={view} base="/impact" keep={{ since: sinceParam }} label={tr("Impact sections", "প্রভাবের অংশ")} />

      {view === "charts" && <ImpactChartsLazy {...chartProps(k, lang, tr)} />}
      {view === "outcomes" && (
        <div className="stack" style={{ gap: 28 }}>
          <Outcomes k={k} lang={lang} tr={tr} />
          <section className="card card-low prose-doc">
            <h2>{tr("Measurements for the city pilot", "শহরের পাইলটে যা মাপা হবে")}</h2>
            <ul>
              <li>
                {tr(
                  "Photo-classification and repair-check accuracy: these need photos labelled by people, scored with the evaluation script (pnpm eval:photos).",
                  "ছবি শনাক্তকরণ আর মেরামত যাচাইয়ের নির্ভুলতা: এর জন্য মানুষের লেবেল দেওয়া ছবি লাগে, যা মূল্যায়ন স্ক্রিপ্ট দিয়ে মাপা হয় (pnpm eval:photos)।",
                )}
              </li>
              <li>
                {tr(
                  "Real fix times, citizen confirmation rates and how well people understand the public tracker: these need a pilot with the city.",
                  "আসল মেরামতের সময়, নাগরিকদের নিশ্চিত করার হার, আর সমস্যার অগ্রগতি পাতা মানুষ কতটা বোঝে: এর জন্য সিটি কর্পোরেশনের সঙ্গে পাইলট লাগবে।",
                )}
              </li>
            </ul>
          </section>
        </div>
      )}
      {view === "reliability" && <Reliability k={k} lang={lang} tr={tr} />}
      {view === "audit" && <AuditDetail k={k} lang={lang} tr={tr} />}
    </>
  );
}

const VIEWS = ["charts", "outcomes", "reliability", "audit"] as const;
type View = (typeof VIEWS)[number];

/** The same figures as the tables in the other tabs, shaped for the interactive charts. */
function chartProps(k: Kpis, lang: Lang, tr: Tr): ImpactChartsProps {
  const rate = (key: string, label: string, part: number, whole: number, pctValue: number | null, hint?: string) => ({
    key,
    label,
    hint,
    part,
    whole,
    pct: pctValue,
    status: sampleStatus(whole),
  });
  const e = k.explanations;
  const failedLabel = tr("Failed", "ব্যর্থ");
  return {
    lang,
    copy: {
      outcomesTitle: tr("Outcome KPIs", "ফলের মাপকাঠি"),
      outcomesNote: tr("Live rate for each expected outcome. Hover a bar for counts and sample size.", "প্রতিটি প্রত্যাশিত ফলের সরাসরি হার। সংখ্যা আর নমুনার আকার দেখতে বারের ওপর রাখুন।"),
      reliabilityTitle: tr("AI reliability by step", "ধাপ অনুযায়ী এআই-এর নির্ভরযোগ্যতা"),
      reliabilityNote: tr(
        `The current first choice for explanations is ${modelNames().textProvider}. Earlier runs reflect the provider used at the time.`,
        `ব্যাখ্যার জন্য এখন প্রথমে ${modelNames().textProvider} ব্যবহার করা হয়। আগের ফলাফলে তখনকার ব্যবহৃত মডেল দেখানো হয়েছে।`,
      ),
      triageTitle: tr("Photo to ranked issue", "ছবি থেকে ক্রম পাওয়া সমস্যা"),
      triageNote: tr("How long each report took from upload to a scored, ranked issue.", "আপলোড থেকে স্কোরসহ ক্রমে ওঠা পর্যন্ত প্রতিটি রিপোর্টে কত সময় লেগেছে।"),
      auditTitle: tr("Audit coverage", "অডিটে রেকর্ড অন্তর্ভুক্তির হার"),
      auditNote: tr("Stored records with their entry in the tamper-evident log, by type.", "ধরন অনুযায়ী, যেসব রেকর্ডের এন্ট্রি পরিবর্তন-ধরা-পড়া লগে আছে।"),
      legendPrimary: tr("Main AI", "মূল এআই"),
      legendBackup: tr("Backup or person", "বিকল্প বা মানুষ"),
      legendFailed: failedLabel,
      legendLogged: tr("Logged", "লগ হয়েছে"),
      legendMissing: tr("Missing", "নেই"),
      noData: tr("No data yet", "এখনো ডেটা নেই"),
      early: tr("Early data", "প্রাথমিক ডেটা"),
      measured: tr("Measured", "মাপা হয়েছে"),
      reports: tr("Reports", "রিপোর্ট"),
      seconds: tr("s", "সে."),
      median: tr("Median", "মধ্যমা"),
      p90: "p90",
      ofTotal: tr("of", "/"),
      notYetRecorded: tr("Nothing recorded yet", "এখনো কিছু রেকর্ড হয়নি"),
      tableHint: tr("The same figures are listed as tables in the other tabs.", "একই সংখ্যাগুলো অন্য ট্যাবগুলোতে টেবিল হিসেবে দেওয়া আছে।"),
    },
    rates: [
      rate("merge", tr("Reports merged", "যুক্ত হওয়া রিপোর্ট"), k.duplicateMerge.merged, k.duplicateMerge.of, k.duplicateMerge.pct),
      rate("closure", tr("False repair closures", "ভুল মেরামত বন্ধ"), k.falseClosure.overturned, k.falseClosure.of, k.falseClosure.pct, tr("lower is better", "যত কম তত ভালো")),
      rate("payments", tr("Payments with approved repair", "অনুমোদিত মেরামতসহ টাকা ছাড়"), k.paymentsBacked.backed, k.paymentsBacked.of, k.paymentsBacked.pct),
      rate("audit", tr("Records with audit entry", "অডিট এন্ট্রিসহ রেকর্ড"), k.auditCompletion.recorded, k.auditCompletion.of, k.auditCompletion.pct),
      rate("corrections", tr("Issues corrected by officer", "কর্মকর্তার সংশোধিত সমস্যা"), k.officerCorrections.corrected, k.officerCorrections.of, k.officerCorrections.pct),
    ],
    reliability: [
      {
        key: "photo",
        label: tr("Photo analysis", "ছবি বিশ্লেষণ"),
        primary: k.photoAnalysis.ok,
        backup: 0,
        failed: k.photoAnalysis.failed,
        names: { primary: tr("Answered by Gemini", "Gemini উত্তর দিয়েছে"), backup: null, failed: failedLabel },
        status: sampleStatus(k.photoAnalysis.of),
      },
      {
        key: "explain",
        label: tr("Bangla/English reason", "বাংলা/ইংরেজি কারণ"),
        primary: e.primary,
        backup: e.backup,
        failed: e.none,
        names: { primary: tr("First choice (OpenAI or Groq)", "প্রথম পছন্দ (OpenAI বা Groq)"), backup: tr("Groq, GLM or Ollama (backup)", "বিকল্প হিসেবে Groq, GLM বা Ollama"), failed: tr("None answered", "কেউ উত্তর দেয়নি") },
        status: sampleStatus(e.of),
      },
      {
        key: "duplicate",
        label: tr("Duplicate comparison", "ডুপ্লিকেট তুলনা"),
        primary: k.duplicateCompare.of - k.duplicateCompare.failures,
        backup: 0,
        failed: k.duplicateCompare.failures,
        names: { primary: tr("Compared", "তুলনা হয়েছে"), backup: null, failed: failedLabel },
        status: sampleStatus(k.duplicateCompare.of),
      },
      {
        key: "repair",
        label: tr("Repair check", "মেরামত যাচাই"),
        primary: k.repairAi.of - k.repairAi.failed,
        backup: 0,
        failed: k.repairAi.failed,
        names: { primary: tr("Checked by Gemini", "Gemini যাচাই করেছে"), backup: null, failed: tr("Failed, sent to an officer", "ব্যর্থ, কর্মকর্তার কাছে") },
        status: sampleStatus(k.repairAi.of),
      },
      {
        key: "override",
        label: tr("AI result kept", "এআই-এর ফল বহাল"),
        primary: k.officerCorrections.of - k.officerCorrections.corrected,
        backup: k.officerCorrections.corrected,
        failed: 0,
        names: { primary: tr("Kept as the AI judged", "এআই যেমন বলেছে"), backup: tr("Corrected by an officer", "কর্মকর্তা সংশোধন করেছেন"), failed: failedLabel },
        status: sampleStatus(k.officerCorrections.of),
      },
    ],
    triage: { samplesMs: k.triageMs.samples, medianMs: k.triageMs.median, p90Ms: k.triageMs.p90 },
    audit: k.auditCompletion.detail.map((d) => {
      const label = AUDIT_LABELS[d.record];
      return { label: label ? tr(label[0], label[1]) : d.record, recorded: d.recorded, expected: d.expected };
    }),
  };
}

function Status({ n, lang, tr }: { n: number; lang: Lang; tr: Tr }) {
  const s = sampleStatus(n);
  if (s === "none") return <span className="tag">{tr("No data yet", "এখনো ডেটা নেই")}</span>;
  if (s === "early") return <span className="tag warning">{tr(`Early data (n=${n})`, `প্রাথমিক ডেটা (n=${num(n, lang)})`)}</span>;
  return <span className="tag verified">{tr(`Measured (n=${n})`, `মাপা হয়েছে (n=${num(n, lang)})`)}</span>;
}

const percent = (v: number | null, lang: Lang) => (v === null ? "—" : `${num(v, lang, 1)}%`);
const seconds = (ms: number | null, lang: Lang) => (ms === null ? "—" : `${num(ms / 1000, lang, 1)} s`);

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section>
      <ViewIntro title={title} note={note} />
      <div className="table-wrap">{children}</div>
    </section>
  );
}

function Outcomes({ k, lang, tr }: { k: Kpis; lang: Lang; tr: Tr }) {
  const rows: { outcome: string; how: string; kpi: string; result: string; n: number | null }[] = [
    {
      outcome: tr("Faster triage", "দ্রুত অগ্রাধিকার ঠিক করা"),
      how: tr("AI reads the photo; a fixed formula ranks it", "এআই ছবি পড়ে; নির্দিষ্ট সূত্রে ক্রম ঠিক হয়"),
      kpi: tr("Photo to ranked issue (median, p90)", "ছবি থেকে ক্রম পাওয়া সমস্যা (মধ্যমা, p90)"),
      result: k.triageMs.n ? `${seconds(k.triageMs.median, lang)} · p90 ${seconds(k.triageMs.p90, lang)}` : "—",
      n: k.triageMs.n,
    },
    {
      outcome: tr("Less duplicate work", "একই কাজ বারবার কম"),
      how: tr(`Reports within ${DUPLICATE_RADIUS_M} m are compared and merged`, `${num(DUPLICATE_RADIUS_M, lang)} মিটারের মধ্যের রিপোর্ট মিলিয়ে একসাথে করা হয়`),
      kpi: tr("Share of reports merged into an existing issue", "পুরোনো সমস্যায় যুক্ত হওয়া রিপোর্টের হার"),
      result: k.duplicateMerge.of ? `${percent(k.duplicateMerge.pct, lang)} (${num(k.duplicateMerge.merged, lang)}/${num(k.duplicateMerge.of, lang)})` : "—",
      n: k.duplicateMerge.of,
    },
    {
      outcome: tr("Fewer false repair closures", "ভুলভাবে বন্ধ হওয়া মেরামত কম"),
      how: tr("Location, freshness and before/after checks; unsure goes to an officer", "অবস্থান, সময় আর আগে-পরের ছবি যাচাই; অনিশ্চিত হলে কর্মকর্তার কাছে"),
      kpi: tr("AI-approved repairs later overturned", "এআই-অনুমোদিত মেরামত পরে বাতিল"),
      result: k.falseClosure.of ? `${percent(k.falseClosure.pct, lang)} (${num(k.falseClosure.overturned, lang)}/${num(k.falseClosure.of, lang)})` : "—",
      n: k.falseClosure.of,
    },
    {
      outcome: tr("Accountable spending", "জবাবদিহিমূলক খরচ"),
      how: tr("Payment stays withheld until the repair is approved", "মেরামত অনুমোদন না হওয়া পর্যন্ত টাকা আটকে থাকে"),
      kpi: tr("Payments released with an approved repair", "অনুমোদিত মেরামতসহ ছাড় হওয়া টাকা"),
      result: k.paymentsBacked.of ? `${percent(k.paymentsBacked.pct, lang)} (${num(k.paymentsBacked.backed, lang)}/${num(k.paymentsBacked.of, lang)})` : "—",
      n: k.paymentsBacked.of,
    },
    {
      outcome: tr("Traceable decisions", "প্রতিটি সিদ্ধান্তের হিসাব"),
      how: tr("Every step is written to a tamper-evident log", "প্রতিটি ধাপ পরিবর্তন-ধরা-পড়া লগে লেখা হয়"),
      kpi: tr("Records with their audit entry", "অডিট এন্ট্রিসহ রেকর্ড"),
      result: k.auditCompletion.of ? `${percent(k.auditCompletion.pct, lang)} (${num(k.auditCompletion.recorded, lang)}/${num(k.auditCompletion.of, lang)})` : "—",
      n: k.auditCompletion.of,
    },
    {
      outcome: tr("Visible progress for citizens", "নাগরিকের চোখে অগ্রগতি"),
      how: tr("Public tracker, update log and per-area figures", "সমস্যার অগ্রগতি পাতা, আপডেট লগ আর এলাকাভিত্তিক হিসাব"),
      kpi: tr("Citizens who can find their issue's status (user study)", "যারা নিজের সমস্যার অবস্থা খুঁজে পান (ব্যবহারকারী জরিপ)"),
      result: tr("Not measured (needs a pilot)", "মাপা হয়নি (পাইলট লাগবে)"),
      n: null,
    },
  ];

  return (
    <Card
      title={tr("Expected outcomes and their KPIs", "প্রত্যাশিত ফল আর তার মাপকাঠি")}
      note={tr("Expected changes and the prototype records available to assess them.", "প্রত্যাশিত পরিবর্তন ও তা মূল্যায়নের জন্য প্রোটোটাইপের রেকর্ড।")}
    >
      <table className="md-table">
        <thead>
          <tr>
            <th>{tr("Expected outcome", "প্রত্যাশিত ফল")}</th>
            <th>{tr("How CivicTrust does it", "CivicTrust কীভাবে করে")}</th>
            <th>{tr("KPI", "মাপকাঠি")}</th>
            <th className="num">{tr("Live result", "সরাসরি ফল")}</th>
            <th>{tr("Status", "অবস্থা")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.outcome}>
              <td>
                <strong style={{ fontWeight: 500 }}>{r.outcome}</strong>
              </td>
              <td>{r.how}</td>
              <td>{r.kpi}</td>
              <td className="num">{r.result}</td>
              <td>{r.n === null ? <span className="tag">{tr("Pilot", "পাইলট")}</span> : <Status n={r.n} lang={lang} tr={tr} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Reliability({ k, lang, tr }: { k: Kpis; lang: Lang; tr: Tr }) {
  const e = k.explanations;
  const rows: { what: string; result: string; n: number }[] = [
    {
      what: tr("Photo analysis answered (Gemini)", "ছবি বিশ্লেষণে উত্তর এসেছে (Gemini)"),
      result: `${percent(k.photoAnalysis.pct, lang)} (${tr(`${k.photoAnalysis.failed} failed`, `${num(k.photoAnalysis.failed, lang)}টি ব্যর্থ`)})`,
      n: k.photoAnalysis.of,
    },
    {
      what: tr(
        "Explanations by OpenAI / Groq / GLM / Ollama / no response",
        "ব্যাখ্যা দিয়েছে OpenAI / Groq / GLM / Ollama / উত্তর আসেনি",
      ),
      result: `${num(e.openai, lang)} / ${num(e.groq, lang)} / ${num(e.glm, lang)} / ${num(e.ollama, lang)} / ${num(e.none, lang)}`,
      n: e.of,
    },
    {
      what: tr("Duplicate comparisons that failed", "ব্যর্থ ডুপ্লিকেট তুলনা"),
      result: `${percent(k.duplicateCompare.pct, lang)} (${num(k.duplicateCompare.failures, lang)}/${num(k.duplicateCompare.of, lang)})`,
      n: k.duplicateCompare.of,
    },
    {
      what: tr("Repair checks where the AI failed (sent to an officer)", "যে মেরামত যাচাইয়ে এআই ব্যর্থ (কর্মকর্তার কাছে গেছে)"),
      result: `${percent(k.repairAi.pct, lang)} (${num(k.repairAi.failed, lang)}/${num(k.repairAi.of, lang)})`,
      n: k.repairAi.of,
    },
    {
      what: tr("Issues where an officer corrected the AI", "যেসব সমস্যায় কর্মকর্তা এআই সংশোধন করেছেন"),
      result: `${percent(k.officerCorrections.pct, lang)} (${num(k.officerCorrections.corrected, lang)}/${num(k.officerCorrections.of, lang)})`,
      n: k.officerCorrections.of,
    },
  ];

  return (
    <Card
      title={tr("AI reliability", "এআই-এর নির্ভরযোগ্যতা")}
      note={tr(
        `Explanations currently try ${modelNames().textProvider} first. Records without provider data are excluded from the explanation count (${e.notRecorded} excluded).`,
        `ব্যাখ্যার জন্য এখন প্রথমে ${modelNames().textProvider} ব্যবহার করা হয়। মডেলের তথ্য না থাকায় ${num(e.notRecorded, lang)}টি রেকর্ড ব্যাখ্যার হিসাব থেকে বাদ দেওয়া হয়েছে।`,
      )}
    >
      <table className="md-table">
        <thead>
          <tr>
            <th>{tr("Measure", "মাপ")}</th>
            <th className="num">{tr("Live result", "সরাসরি ফল")}</th>
            <th>{tr("Status", "অবস্থা")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.what}>
              <td>{r.what}</td>
              <td className="num">{r.n ? r.result : "—"}</td>
              <td>
                <Status n={r.n} lang={lang} tr={tr} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

const AUDIT_LABELS: Record<string, [string, string]> = {
  "report submitted": ["Report submitted", "রিপোর্ট জমা"],
  "AI assessment": ["AI assessment", "এআই মূল্যায়ন"],
  "duplicate merged": ["Duplicate merged", "ডুপ্লিকেট যুক্ত"],
  "officer correction": ["Officer correction", "কর্মকর্তার সংশোধন"],
  "work order created": ["Work order created", "কাজের আদেশ তৈরি"],
  "repair evidence": ["Repair evidence", "মেরামতের প্রমাণ"],
  "officer repair review": ["Officer repair review", "কর্মকর্তার মেরামত পর্যালোচনা"],
  "citizen feedback": ["Citizen feedback", "নাগরিকের মতামত"],
  "payment released": ["Payment released", "টাকা ছাড়"],
  "NGO offer": ["NGO offer", "এনজিও প্রস্তাব"],
};

function AuditDetail({ k, lang, tr }: { k: Kpis; lang: Lang; tr: Tr }) {
  return (
    <Card
      title={tr("Audit records by type", "ধরন অনুযায়ী অডিট রেকর্ড")}
      note={tr("Each stored record should have its entry in the audit log.", "সংরক্ষিত প্রতিটি রেকর্ডের অডিট লগে এন্ট্রি থাকার কথা।")}
    >
      <table className="md-table">
        <thead>
          <tr>
            <th>{tr("Record", "রেকর্ড")}</th>
            <th className="num">{tr("Logged / stored", "লগ হয়েছে / সংরক্ষিত")}</th>
          </tr>
        </thead>
        <tbody>
          {k.auditCompletion.detail.map((d) => {
            const label = AUDIT_LABELS[d.record];
            return (
              <tr key={d.record}>
                <td>{label ? tr(label[0], label[1]) : d.record}</td>
                <td className="num">
                  {num(d.recorded, lang)} / {num(d.expected, lang)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
