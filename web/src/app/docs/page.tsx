import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SystemDataFlow } from "@/components/system-data-flow";
import { RepairWorkflow } from "@/components/repair-workflow";
import { PrintButton } from "@/components/print-button";
import { ProjectDocNav } from "@/components/project-doc-nav";
import { PageHead, pickView, SectionTabs, type SectionTab } from "@/components/section-tabs";
import { CardSkeleton, PageSkeleton } from "@/components/skeletons";
import { cachedKpis } from "@/lib/cached-reads";
import { currentDocsAccess, type DocsAccess } from "@/lib/docs-access";
import { envStatus, geminiKeys, groqKeys, modelNames } from "@/lib/env";
import { dateOnly } from "@/lib/format";
import { MAX_PHOTO_AGE_MINUTES, REPAIR_MAX_DISTANCE_M } from "@/lib/geo";
import { num, type Lang } from "@/lib/i18n";
import type { Kpis } from "@/lib/kpi";
import { KPI_MIN_SAMPLE, sampleStatus } from "@/lib/kpi-math";
import { getLang } from "@/lib/session";
import changelog from "../../../data/docs/changelog.json";
import roadTest from "../../../data/docs/yolox-v2/test.json";
import roadEvidenceV1 from "../../../data/docs/yolox-v4/evidence.json";

// One page for judges and partners: the pitch, the technical documentation and live system figures.
// Numbers come from the database and the deployment's settings when the page opens; claims that
// need a pilot are labelled as plans. Visibility is set by DOCS_ENABLED / DOCS_FROM / DOCS_UNTIL.

export default function DocsPage({ searchParams }: PageProps<"/docs">) {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <Docs searchParams={searchParams} />
    </Suspense>
  );
}

const VIEWS = ["pitch", "technical", "results"] as const;
type View = (typeof VIEWS)[number];

type Tr = (en: string, bn: string) => string;

const SOURCES = {
  population: "https://www.dhakatribune.com/bangladesh/bangladesh-environment/397420/dhaka-emerges-2nd-most-populous-city-in-the-world",
  tib: "https://ti-bangladesh.org/en/articles/press-release/7098",
  cpi: "https://ti-bangladesh.org/en/articles/commentary/7199",
};

async function Docs({ searchParams }: Pick<PageProps<"/docs">, "searchParams">) {
  await connection();
  const [lang, query] = await Promise.all([getLang(), searchParams]);
  const view = pickView(query.view, VIEWS);
  const tr: Tr = (en, bn) => (lang === "en" ? en : bn);
  const access = currentDocsAccess();
  if (!access.open) return <NotAvailable access={access} lang={lang} tr={tr} />;
  const live = liveSystem();

  const pitch = [
    { id: "problem", title: tr("Problem", "সমস্যা"), body: <Problem tr={tr} /> },
    { id: "solution", title: tr("Solution", "সমাধান"), body: <RepairWorkflow lang={lang} /> },
    { id: "why-now", title: tr("Why now", "কেন এখন"), body: <WhyNow tr={tr} /> },
    { id: "demo", title: tr("Product demo", "প্রোডাক্ট ডেমো"), body: <Demo tr={tr} /> },
    { id: "advantage", title: tr("What makes it different", "কোথায় আলাদা"), body: <Advantage lang={lang} tr={tr} /> },
    { id: "business", title: tr("Business model and go-to-market (plan)", "ব্যবসায়িক মডেল ও বাজারে যাওয়া (পরিকল্পনা)"), body: <Business tr={tr} /> },
    { id: "traction", title: tr("Traction (live)", "অগ্রগতি (লাইভ)"), body: <Suspense fallback={<CardSkeleton height={160} />}><Traction live={live} lang={lang} tr={tr} /></Suspense> },
    { id: "vision", title: tr("Vision", "লক্ষ্য"), body: <Vision tr={tr} /> },
  ];
  const technical = [
    { id: "architecture", title: tr("Architecture and data flow", "সিস্টেমের কাঠামো ও তথ্যের প্রবাহ"), body: <Architecture lang={lang} tr={tr} /> },
    { id: "stack", title: tr("Technology stack", "প্রযুক্তি"), body: <Stack tr={tr} /> },
    { id: "ai", title: tr("AI layer (live settings)", "এআই স্তর (লাইভ সেটিং)"), body: <AiLayer live={liveSettings()} lang={lang} tr={tr} /> },
    { id: "data", title: tr("Data layer", "ডেটা স্তর"), body: <DataLayer tr={tr} /> },
    { id: "apis", title: tr("APIs", "API"), body: <Apis tr={tr} /> },
    { id: "security", title: tr("Security and privacy", "নিরাপত্তা ও গোপনীয়তা"), body: <Security tr={tr} /> },
  ];
  const roadTestV1 = roadEvidenceV1.test;
  const results = [
    { id: "analytics", title: tr("Analytics (live KPIs)", "বিশ্লেষণ (লাইভ KPI)"), body: <Suspense fallback={<CardSkeleton height={220} />}><Analytics live={live} lang={lang} tr={tr} /></Suspense> },
    {
      id: "yolox",
      title: tr("Road damage test", "রাস্তার ক্ষতি শনাক্তের পরীক্ষা"),
      body: (
        <p>
          {tr(
            `YOLOX-S v2 scored ${num(roadTest.map50 * 100, lang, 2)}% mAP@0.5 on ${num(roadTest.images_evaluated, lang)} held-out RDD2022 images, up from ${num(roadTestV1.map50 * 100, lang, 2)}% for YOLOX-Nano v1. It runs in shadow mode and decides nothing. We still need to measure performance in Dhaka.`,
            `RDD2022-এর আলাদা রাখা ${num(roadTest.images_evaluated, lang)}টি ছবিতে YOLOX-S v2 মডেলের গড় স্কোর (mAP@0.5) ছিল ${num(roadTest.map50 * 100, lang, 2)}%। আগের YOLOX-Nano v1 পেয়েছিল ${num(roadTestV1.map50 * 100, lang, 2)}%। মডেলটি শ্যাডো মোডে চলছে, কোনো সিদ্ধান্ত নেয় না। ঢাকার ছবিতে পরীক্ষা এখনও বাকি।`,
          )}{" "}
          <a className="text-link" href="/evidence/yolox-v4/training_and_evaluation.png">{tr("View v1 chart", "v1-এর চার্ট দেখুন")}</a>
          {" · "}
          <Link className="text-link" href="/model-card#repair">{tr("Training and verification", "প্রশিক্ষণ ও যাচাই")}</Link>
        </p>
      ),
    },
    { id: "roadmap", title: tr("Roadmap", "পরিকল্পনা"), body: <Roadmap tr={tr} /> },
    { id: "changelog", title: tr("Changelog", "পরিবর্তনের ইতিহাস"), body: <Changelog lang={lang} /> },
  ];
  const tabs: SectionTab<View>[] = [
    { id: "pitch", label: tr("Pitch", "পিচ"), count: num(pitch.length, lang) },
    { id: "technical", label: tr("How it works", "কীভাবে কাজ করে"), count: num(technical.length, lang) },
    { id: "results", label: tr("Results and plans", "ফল ও পরিকল্পনা"), count: num(results.length, lang) },
  ];
  const items = view === "pitch" ? pitch : view === "technical" ? technical : results;

  return (
    <>
      <ProjectDocNav current="/docs" lang={lang} />
      <PageHead
        title={tr("CivicTrust: no proof, no payment", "সিভিকট্রাস্ট: প্রমাণ ছাড়া পরিশোধ নয়")}
        intro={tr(
          "Citizens report issues with photos, CivicTrust ranks them, and officers assign the work. The app checks repair evidence before marking payment eligible. Live figures describe prototype activity and include team testing.",
          "নাগরিকেরা ছবি দিয়ে সমস্যা জানান, সিভিকট্রাস্ট অগ্রাধিকার ঠিক করে এবং কর্মকর্তারা কাজের দায়িত্ব দেন। পরিশোধের যোগ্যতা নির্ধারণের আগে অ্যাপ মেরামতের প্রমাণ যাচাই করে। লাইভ পরিসংখ্যানে প্রোটোটাইপের কাজ ও দলের পরীক্ষা অন্তর্ভুক্ত।",
        )}
        actions={
          <>
            <Link href="/" className="btn btn-filled btn-sm">
              {tr("Open the live demo", "লাইভ ডেমো খুলুন")}
            </Link>
            <PrintButton label={tr("Print or save as PDF", "প্রিন্ট বা PDF হিসেবে রাখুন")} />
          </>
        }
      >
        {access.until && (
          <p className="label-small" style={{ marginTop: 8 }}>
            {tr(`Available until ${dateOnly(access.until.toISOString(), lang)}.`, `${dateOnly(access.until.toISOString(), lang)} পর্যন্ত দেখা যাবে।`)}
          </p>
        )}
      </PageHead>

      <Suspense fallback={<LiveStripSkeleton />}>
        <LiveStrip live={live} lang={lang} tr={tr} />
      </Suspense>

      <SectionTabs tabs={tabs} current={view} base="/docs" label={tr("Sections", "অংশ")} />

      <div className="doc-rows">
        {items.map((s) => (
          <section key={s.id} id={s.id} className={(s.id === "solution" || s.id === "architecture") ? "card doc-row doc-row-wide prose-doc" : "card doc-row prose-doc"}>
            <h2>{s.title}</h2>
            <div>{s.body}</div>
          </section>
        ))}
      </div>
    </>
  );
}

type Live = ReturnType<typeof liveSystem>;

/** What the deployment is running right now; never key values, only counts and model names. */
function liveSettings() {
  const configured = envStatus();
  return {
    configured,
    models: modelNames(),
    geminiKeys: configured.gemini ? geminiKeys().length : 0,
    groqKeys: configured.groq ? groqKeys().length : 0,
  };
}

async function liveSystem() {
  const settings = liveSettings();
  let kpis: Kpis | null = null;
  if (settings.configured.supabase) {
    try {
      kpis = await cachedKpis(null);
    } catch {
      kpis = null;
    }
  }
  return { ...settings, kpis };
}

function NotAvailable({ access, lang, tr }: { access: Exclude<DocsAccess, { open: true }>; lang: Lang; tr: Tr }) {
  const when = (d: Date) => dateOnly(d.toISOString(), lang);
  const detail =
    access.reason === "not_yet" && access.from
      ? tr(`It opens on ${when(access.from)}.`, `এটি ${when(access.from)} থেকে খুলবে।`)
      : access.reason === "ended" && access.until
        ? tr(`It was available until ${when(access.until)}.`, `এটি ${when(access.until)} পর্যন্ত খোলা ছিল।`)
        : tr("The team has switched it off for now.", "টিম আপাতত এটি বন্ধ রেখেছে।");
  return (
    <>
      <ProjectDocNav current="/docs" lang={lang} />
      <section className="card prose-doc" style={{ marginTop: 8 }}>
        <h1 className="headline-small">{tr("Docs are not available right now", "প্রকল্পের নথি এখন দেখা যাচ্ছে না")}</h1>
        <p>{detail}</p>
        <p>
          <Link href="/" className="text-link">
            {tr("Go to the live demo", "লাইভ ডেমোতে যান")}
          </Link>
        </p>
      </section>
    </>
  );
}

const percent = (v: number | null, lang: Lang) => (v === null ? "—" : `${num(v, lang, 1)}%`);

function statusLabel(n: number, tr: Tr) {
  const s = sampleStatus(n);
  return s === "none" ? tr("no data yet", "এখনো ডেটা নেই") : s === "early" ? tr(`early data, n=${n}`, `প্রাথমিক ডেটা, n=${n}`) : `n=${n}`;
}

function LiveStripSkeleton() {
  return (
    <section aria-busy="true">
      <div className="figure-strip" style={{ "--cols": 6 } as React.CSSProperties}>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i}><div className="skeleton" style={{ height: 57 }} /></div>
        ))}
      </div>
      <p className="label-small" style={{ marginBottom: 12 }} aria-hidden="true">&nbsp;</p>
    </section>
  );
}

async function LiveStrip({ live, lang, tr }: { live: Live; lang: Lang; tr: Tr }) {
  const { kpis: k, models } = await live;
  const figures = [
    { label: tr("Database", "ডেটাবেস"), value: k ? tr("Online", "চালু") : tr("Unavailable", "পাওয়া যাচ্ছে না") },
    { label: tr("Issues", "সমস্যা"), value: k ? num(k.counts.issues, lang) : "—" },
    { label: tr("Reports", "রিপোর্ট"), value: k ? num(k.counts.reports, lang) : "—" },
    { label: tr("Work orders", "কাজের আদেশ"), value: k ? num(k.counts.workOrders, lang) : "—" },
    { label: tr("Repair photos", "মেরামতের ছবি"), value: k ? num(k.counts.repairProofs, lang) : "—" },
    { label: tr("Vision models", "ছবি বিশ্লেষণকারী মডেল"), value: num(models.visionChain.length, lang) },
  ];
  return (
    <section aria-label={tr("Live system, read when this page opened", "লাইভ সিস্টেম, পাতা খোলার সময়ের তথ্য")}>
      <div className="figure-strip" style={{ ["--cols" as string]: figures.length }}>
        {figures.map((f) => (
          <div key={f.label}>
            <div className="figure-label">{f.label}</div>
            <div className="figure-value" style={{ fontSize: "1.625rem" }}>
              {f.value}
            </div>
          </div>
        ))}
      </div>
      <p className="label-small" style={{ marginBottom: 12 }}>
        {tr("Live system, read when this page opened.", "লাইভ সিস্টেম, পাতা খোলার সময়ের তথ্য।")}
      </p>
    </section>
  );
}

function Problem({ tr }: { tr: Tr }) {
  return (
    <>
      <ul>
        <li>
          {tr("Dhaka is the world's second-largest city, with 36.6 million people", "ঢাকা বিশ্বের দ্বিতীয় বৃহত্তম শহর, জনসংখ্যা ৩ কোটি ৬৬ লাখ")} (
          <a href={SOURCES.population} className="text-link" target="_blank" rel="noreferrer">
            {tr("UN World Urbanization Prospects 2025", "জাতিসংঘ, World Urbanization Prospects 2025")}
          </a>
          ).
        </li>
        <li>
          {tr(
            "Transparency International Bangladesh estimates that 23–40% of spending on national road and bridge projects is lost to corruption",
            "টিআইবির হিসাবে জাতীয় সড়ক ও সেতু প্রকল্পের ব্যয়ের ২৩–৪০% দুর্নীতিতে হারিয়ে যায়",
          )}{" "}
          (
          <a href={SOURCES.tib} className="text-link" target="_blank" rel="noreferrer">
            {tr("TIB, October 2024", "টিআইবি, অক্টোবর ২০২৪")}
          </a>
          ).
        </li>
        <li>
          {tr("Bangladesh ranks 151st of 180 countries in the Corruption Perceptions Index 2024 (score 23)", "দুর্নীতির ধারণা সূচক ২০২৪-এ বাংলাদেশ ১৮০ দেশের মধ্যে ১৫১তম (স্কোর ২৩)")} (
          <a href={SOURCES.cpi} className="text-link" target="_blank" rel="noreferrer">
            TIB
          </a>
          ).
        </li>
      </ul>
      <p>
        {tr(
          "A complaint about a pothole or a garbage pile often ends at \"received\". There is no public record of what happens next, and nobody independently checks a repair before the contractor is paid. Officers need a fair, explainable way to decide what to fix first; citizens and the public need proof that money paid for real work.",
          "গর্ত বা ময়লার অভিযোগ প্রায়ই \"গ্রহণ করা হয়েছে\" পর্যন্তই থেমে যায়। এরপর কী হলো তার কোনো প্রকাশ্য রেকর্ড থাকে না, আর ঠিকাদারকে টাকা দেওয়ার আগে কেউ আলাদাভাবে মেরামত যাচাই করে না। কোনটা আগে ঠিক করা দরকার, তা ঠিক করতে কর্মকর্তাদের ন্যায্য ও ব্যাখ্যাযোগ্য উপায় দরকার; নাগরিক আর জনগণের দরকার প্রমাণ যে টাকা আসল কাজের জন্যই দেওয়া হয়েছে।",
        )}
      </p>
    </>
  );
}

function WhyNow({ tr }: { tr: Tr }) {
  return (
    <ul>
      <li>
        {tr(
          "Vision-language models can classify street photos and compare before-and-after repair images. A city pilot would measure the cost and accuracy of that workflow.",
          "ভিশন-ল্যাঙ্গুয়েজ মডেল রাস্তার ছবি শ্রেণিবদ্ধ করতে ও মেরামতের আগে-পরের ছবি তুলনা করতে পারে। শহরের পাইলটে এই কাজের খরচ ও নির্ভুলতা মাপা হবে।",
        )}
      </li>
      <li>
        {tr(
          "Street photos can include faces and number plates. CivicTrust keeps originals private and requires officer approval before showing a blurred copy publicly.",
          "রাস্তার ছবিতে মুখ ও নম্বর প্লেট থাকতে পারে। সিভিকট্রাস্ট মূল ছবি গোপন রাখে এবং ঝাপসা কপি প্রকাশের আগে কর্মকর্তার অনুমোদন নেয়।",
        )}
      </li>
    </ul>
  );
}

function Demo({ tr }: { tr: Tr }) {
  return (
    <>
      <p>{tr("Anyone can view the public tracker. Citizens sign in with Google to submit reports and confirm or dispute repairs. Staff sign in with their CivicTrust account to manage work.", "সবাই সমস্যার অগ্রগতি পাতা দেখতে পারেন। নাগরিকেরা রিপোর্ট দিতে এবং মেরামত নিশ্চিত করতে বা আপত্তি জানাতে Google দিয়ে সাইন ইন করেন। কর্মীরা কাজ পরিচালনার জন্য নিজেদের সিভিকট্রাস্ট অ্যাকাউন্টে সাইন ইন করেন।")}</p>
      <ol>
        <li>{tr("Citizen: report a photo and see the live AI assessment.", "নাগরিক: ছবি দিয়ে রিপোর্ট করুন, সঙ্গে সঙ্গে এআই মূল্যায়ন দেখুন।")}</li>
        <li>{tr("Ward officer: work the ranked queue, correct the AI if needed, assign the job.", "ওয়ার্ড কর্মকর্তা: অগ্রাধিকার তালিকা দেখুন, দরকার হলে এআই সংশোধন করুন, কাজ দিন।")}</li>
        <li>{tr("Contractor: upload the after-photo; the AI and the rules decide.", "ঠিকাদার: পরের ছবি দিন; এআই আর নিয়ম মিলে সিদ্ধান্ত নেয়।")}</li>
        <li>{tr("Public: see progress, the update log and contractor scorecards.", "জনসাধারণ: অগ্রগতি, আপডেট লগ আর ঠিকাদারদের কাজের হিসাব দেখুন।")}</li>
      </ol>
      <p>
        <Link href="/sign-in" className="text-link">
          {tr("Staff sign-in", "কর্মীদের সাইন-ইন")}
        </Link>{" "}
        ·{" "}
        <Link href="/public" className="text-link">
          {tr("Public portal", "জনসাধারণের পোর্টাল")}
        </Link>
      </p>
    </>
  );
}

function Advantage({ lang, tr }: { lang: Lang; tr: Tr }) {
  return (
    <ul>
      <li>
        <strong>{tr("It verifies the outcome, not just the complaint.", "শুধু অভিযোগ নয়, ফল যাচাই করে।")}</strong>{" "}
        {tr(
          `A repair is approved automatically only with an after-photo captured in the app at most ${num(MAX_PHOTO_AGE_MINUTES, lang)} minutes before upload, measured GPS within ${num(REPAIR_MAX_DISTANCE_M, lang)} m and a confident AI comparison.`,
          `মেরামত নিজে থেকে অনুমোদন পায় শুধু তখনই, যখন পরের ছবি আপলোডের সর্বোচ্চ ${num(MAX_PHOTO_AGE_MINUTES, lang)} মিনিট আগে অ্যাপেই তোলা, জিপিএস ${num(REPAIR_MAX_DISTANCE_M, lang)} মিটারের মধ্যে, আর এআই নিশ্চিতভাবে মিলিয়েছে।`,
        )}
      </li>
      <li>
        <strong>{tr("Payment is gated.", "পরিশোধে শর্ত আছে।")}</strong>{" "}
        {tr("Payment stays withheld until the repair is approved, and a citizen dispute reopens review.", "মেরামত অনুমোদন না হওয়া পর্যন্ত পরিশোধ আটকে থাকে, আর নাগরিকের আপত্তিতে আবার পর্যালোচনা হয়।")}
      </li>
      <li>
        <strong>{tr("Explainable ranking.", "ব্যাখ্যাযোগ্য অগ্রাধিকার।")}</strong>{" "}
        {tr("The urgency score is a formula with every factor shown; AI only describes the photo and explains the result.", "জরুরির মাত্রা একটি সূত্র, প্রতিটি উপাদান দেখানো হয়; এআই শুধু ছবির বর্ণনা দেয় আর ফল ব্যাখ্যা করে।")}
      </li>
      <li>
        <strong>{tr("Tamper-evident record.", "পরিবর্তন-প্রতিরোধী রেকর্ড।")}</strong>{" "}
        {tr("Every state change and AI override goes into a hash-chained audit log.", "প্রতিটি অবস্থা পরিবর্তন আর এআই সংশোধন হ্যাশ-শৃঙ্খলিত অডিট লগে যায়।")}
      </li>
    </ul>
  );
}

function Business({ tr }: { tr: Tr }) {
  return (
    <>
      <ul>
        <li>{tr("Customers: city corporations and municipalities, as a subscription priced per ward.", "গ্রাহক: সিটি কর্পোরেশন ও পৌরসভা, ওয়ার্ডপ্রতি সাবস্ক্রিপশন।")}</li>
        <li>{tr("Also: donor and development-bank urban programmes that need verified-outcome reporting.", "আরও: দাতা সংস্থা ও উন্নয়ন ব্যাংকের নগর কর্মসূচি, যাদের যাচাই করা ফলাফলের রিপোর্ট দরকার।")}</li>
        <li>{tr("Path: free pilot in 2–4 wards → paid city contract → national roll-out → other countries.", "পথ: ২–৪টি ওয়ার্ডে বিনামূল্যে পাইলট → সিটি কর্পোরেশনের সঙ্গে চুক্তি → সারা দেশে → অন্য দেশে।")}</li>
      </ul>
      <p className="label-small">
        {tr(
          "This is a plan and has not been validated with a customer. Prices and market sizes will be stated only with cited sources.",
          "এটি পরিকল্পনা, কোনো গ্রাহকের সঙ্গে যাচাই হয়নি। দাম আর বাজারের আকার শুধু উৎসসহ বলা হবে।",
        )}
      </p>
    </>
  );
}

async function Traction({ live, lang, tr }: { live: Live; lang: Lang; tr: Tr }) {
  const { kpis: k } = await live;
  return (
    <>
      {k ? (
        <ul>
          <li>{tr(`${num(k.counts.reports, lang)} reports and ${num(k.counts.issues, lang)} issues in the live database.`, `লাইভ ডেটাবেসে ${num(k.counts.reports, lang)}টি রিপোর্ট আর ${num(k.counts.issues, lang)}টি সমস্যা।`)}</li>
          <li>{tr(`${num(k.counts.workOrders, lang)} work orders and ${num(k.counts.repairProofs, lang)} repair photos checked.`, `${num(k.counts.workOrders, lang)}টি কাজের আদেশ আর ${num(k.counts.repairProofs, lang)}টি মেরামতের ছবি যাচাই।`)}</li>
        </ul>
      ) : (
        <p>{tr("Live figures are unavailable right now.", "লাইভ তথ্য এখন পাওয়া যাচ্ছে না।")}</p>
      )}
      <p className="label-small">
        {tr(
          "These records come from the team's own testing in the Dhanmondi pilot area. No city pilot has started yet.",
          "এই রেকর্ডগুলো ধানমন্ডি পাইলট এলাকায় টিমের নিজের পরীক্ষা থেকে। সিটি কর্পোরেশনের সঙ্গে পাইলট এখনো শুরু হয়নি।",
        )}
      </p>
    </>
  );
}

function Vision({ tr }: { tr: Tr }) {
  return (
    <ul>
      <li>{tr("The same problem exists in fast-growing cities across South Asia, Africa and Southeast Asia.", "দক্ষিণ এশিয়া, আফ্রিকা আর দক্ষিণ-পূর্ব এশিয়ার দ্রুত বাড়তে থাকা শহরগুলোতেও একই সমস্যা।")}</li>
      <li>{tr("The app explains results in Bangla and English. City systems can use the read-only Open311 API to follow reports and repairs.", "অ্যাপ বাংলা ও ইংরেজিতে ফল ব্যাখ্যা করে। শহরের সফটওয়্যার রিপোর্ট ও মেরামতের অগ্রগতি দেখতে শুধু-পড়ার Open311 API ব্যবহার করতে পারে।")}</li>
      <li>{tr("Goal: public money is paid only for repairs that really happened, and every citizen can see it.", "লক্ষ্য: জনগণের টাকা শুধু সত্যিকারের মেরামতেই খরচ হবে, আর প্রত্যেক নাগরিক তা দেখতে পাবেন।")}</li>
    </ul>
  );
}

function Architecture({ lang, tr }: { lang: Lang; tr: Tr }) {
  return (
    <>
      <SystemDataFlow lang={lang} />
      <p>
        {tr("The browser never talks to the database: all access goes through the server with a secret key.", "ব্রাউজার কখনো সরাসরি ডেটাবেসে যায় না: সব অ্যাক্সেস সার্ভারের গোপন কী দিয়ে।")}{" "}
        <Link href="/architecture" className="text-link">
          {tr("Full architecture", "পুরো সিস্টেমের কাঠামো")}
        </Link>
      </p>
    </>
  );
}

function Stack({ tr }: { tr: Tr }) {
  return (
    <ul>
      <li>
        <strong>{tr("Frontend", "ফ্রন্টএন্ড")}</strong> — Next.js 16, React 19, Tailwind CSS, Leaflet, Recharts
      </li>
      <li>
        <strong>{tr("Backend", "ব্যাকএন্ড")}</strong> — {tr("Next.js server actions, Zod validation, TypeScript", "Next.js সার্ভার অ্যাকশন, Zod যাচাই, TypeScript")}
      </li>
      <li>
        <strong>{tr("Database", "ডেটাবেস")}</strong> — {tr("Supabase Postgres with PostGIS and pgvector, private storage", "Supabase Postgres, PostGIS ও pgvector সহ, সুরক্ষিত সংরক্ষণাগার")}
      </li>
      <li>
        <strong>AI</strong> — Google Gemini, {tr("optional OpenAI gpt-6-luna", "ঐচ্ছিক OpenAI gpt-6-luna")}, Groq, Zhipu GLM
      </li>
      <li>
        <strong>{tr("Infrastructure", "অবকাঠামো")}</strong> — {tr("Vercel and Supabase in Singapore; GitHub Actions CI", "সিঙ্গাপুরে Vercel ও Supabase; GitHub Actions CI")}
      </li>
    </ul>
  );
}

function AiLayer({ live, lang, tr }: { live: ReturnType<typeof liveSettings>; lang: Lang; tr: Tr }) {
  const [main, ...backups] = live.models.visionChain;
  return (
    <>
      <div className="table-wrap">
        <table className="md-table">
          <thead>
            <tr>
              <th>{tr("Step", "ধাপ")}</th>
              <th>{tr("Model", "মডেল")}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{tr("Photo, duplicate and repair checks", "ছবি, ডুপ্লিকেট ও মেরামত যাচাই")}</td>
              <td className="mono">
                {main}
                {backups.length > 0 && (
                  <span className="label-small" style={{ display: "block" }}>
                    {tr("backups", "বিকল্প")}: {backups.join(", ")}
                  </span>
                )}
              </td>
            </tr>
            <tr>
              <td>{tr("Policy search (RAG)", "নীতিমালা খোঁজা (RAG)")}</td>
              <td className="mono">{live.models.embedding}</td>
            </tr>
            <tr>
              <td>{tr("Explanation (main)", "ব্যাখ্যা (মূল)")}</td>
              <td className="mono">{live.models.text}</td>
            </tr>
            <tr>
              <td>{tr("Explanation (backup)", "ব্যাখ্যা (বিকল্প)")}</td>
              <td className="mono">{live.models.textFallback}</td>
            </tr>
            <tr>
              <td>{tr("Explanation (local backup, Ollama)", "ব্যাখ্যা (লোকাল বিকল্প, Ollama)")}</td>
              <td className="mono">{live.models.textLocal ?? tr("not configured on this server", "এই সার্ভারে চালু নেই")}</td>
            </tr>
            <tr>
              <td>{tr("Officer assistant (Mastra agent, 8 read-only tools)", "কর্মকর্তার সহকারী (Mastra এজেন্ট, ৮টি শুধু-পড়ার টুল)")}</td>
              <td className="mono">{live.models.text}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        {tr(
          `Requests are spread across ${num(live.geminiKeys, lang)} Gemini and ${num(live.groqKeys, lang)} Groq API keys. The score is computed in code; text models may only use the computed facts. Uncertain results go to a person.`,
          `অনুরোধগুলো ${num(live.geminiKeys, lang)}টি জেমিনি আর ${num(live.groqKeys, lang)}টি Groq API কী-তে ভাগ করা হয়। স্কোর কোডে হিসাব হয়; টেক্সট মডেল শুধু হিসাব করা তথ্যই ব্যবহার করতে পারে। অনিশ্চিত ফল মানুষের কাছে যায়।`,
        )}{" "}
        <Link href="/model-card" className="text-link">
          {tr("Model card", "মডেল কার্ড")}
        </Link>
      </p>
    </>
  );
}

function DataLayer({ tr }: { tr: Tr }) {
  return (
    <>
      <ul>
        <li>{tr("Citizen and contractor photos with GPS; officer and citizen actions.", "জিপিএসসহ নাগরিক ও ঠিকাদারের ছবি; কর্মকর্তা ও নাগরিকের কাজ।")}</li>
        <li>{tr("OpenStreetMap roads, schools and hospitals for the pilot area (ODbL), and OSM place names.", "পাইলট এলাকার OpenStreetMap রাস্তা, স্কুল ও হাসপাতাল (ODbL), আর OSM-এর জায়গার নাম।")}</li>
        <li>{tr("The team's pilot service policy, embedded for retrieval.", "টিমের পাইলট সেবা নীতিমালা, খোঁজার জন্য এমবেড করা।")}</li>
        <li>{tr("Photos are stored privately; photos that are not civic problems are never stored.", "ছবি গোপনে রাখা হয়; নাগরিক সমস্যা নয় এমন ছবি কখনো রাখা হয় না।")}</li>
      </ul>
      <p>
        <Link href="/data" className="text-link">
          {tr("Sources, licences and schema", "উৎস, লাইসেন্স ও স্কিমা")}
        </Link>
      </p>
    </>
  );
}

function Apis({ tr }: { tr: Tr }) {
  return (
    <>
      <p>
        <strong>{tr("Used", "ব্যবহৃত")}</strong>: Google Gemini, OpenAI, Groq, Zhipu GLM, OpenStreetMap Overpass, OpenStreetMap Nominatim, Supabase,{" "}
        {tr("and optionally a local Ollama model.", "আর ঐচ্ছিকভাবে একটি লোকাল Ollama মডেল।")}
      </p>
      <p>
        <strong>{tr("Exposed", "প্রকাশিত")}</strong>:{" "}
        <a href="/api/health" className="text-link mono">
          GET /api/health
        </a>{" "}
        —{" "}
        {tr(
          "database status and AI configuration (counts and model names, never keys), for uptime checks. No sign-in is needed. There is no public write API: changes happen only through the app's server actions.",
          "ডেটাবেসের অবস্থা আর এআই সেটিংস (সংখ্যা ও মডেলের নাম, কী কখনো নয়), আপটাইম যাচাইয়ের জন্য। সাইন-ইন লাগে না। লেখার জন্য কোনো উন্মুক্ত API নেই: পরিবর্তন হয় শুধু অ্যাপের সার্ভার অ্যাকশন দিয়ে।",
        )}
      </p>
      <p>
        <span className="mono">POST /api/mcp</span> —{" "}
        {tr(
          "read-only MCP server (Streamable HTTP) for AI assistants, with six tools: list issues, issue timeline, repair-policy search, contractor scorecards, impact summary and audit-chain check. Needs a bearer token set by the operator; returns no coordinates, photos, names or comments, and cannot change data.",
          "এআই সহকারীর জন্য শুধু-পড়ার MCP সার্ভার (Streamable HTTP), ছয়টি টুলসহ: সমস্যার তালিকা, সমস্যার টাইমলাইন, মেরামত-নীতি খোঁজা, ঠিকাদারের স্কোরকার্ড, প্রভাবের সারাংশ আর অডিট-চেইন যাচাই। অপারেটরের দেওয়া বেয়ারার টোকেন লাগে; অবস্থান, ছবি, নাম বা মন্তব্য দেয় না, আর কোনো ডেটা বদলাতে পারে না।",
        )}
      </p>
      <p>
        <span className="mono">GET /api/automation/overdue</span> —{" "}
        {tr(
          "the daily overdue-repair check, called by Vercel Cron or an n8n workflow with a secret. It records each work order that missed its deadline once, for officers and the public update log.",
          "দৈনিক সময়সীমা যাচাই, Vercel Cron বা n8n ওয়ার্কফ্লো গোপন চাবি দিয়ে ডাকে। সময়সীমা পেরোনো প্রতিটি কাজের আদেশ একবার লেখা হয়, কর্মকর্তা আর পাবলিক আপডেট লগের জন্য।",
        )}
      </p>
      <p>
        <span className="mono">GET /api/open311/v2</span> —{" "}
        {tr(
          "Bearer-authenticated Open311 reads for city systems. Discovery, service definitions, and public requests are available in JSON and XML. Responses use coarse coordinates and include photo links only for officer-approved blurred copies. Citizens submit reports with a live photo in the app.",
          "শহরের সফটওয়্যারের জন্য বেয়ারার টোকেন-সুরক্ষিত Open311 API। ডিসকভারি, সেবার বিবরণ ও প্রকাশ্য রিপোর্ট JSON ও XML-এ পাওয়া যায়। উত্তরগুলোতে আনুমানিক অবস্থান এবং শুধু কর্মকর্তার অনুমোদিত ঝাপসা ছবির লিংক থাকে। নাগরিকেরা অ্যাপে সরাসরি ছবি তুলে রিপোর্ট দেন।",
        )}
      </p>
    </>
  );
}

function Security({ tr }: { tr: Tr }) {
  return (
    <>
      <ul>
        <li>{tr("Supabase Auth verifies accounts. The server checks staff roles and organisation before allowing protected actions.", "Supabase Auth অ্যাকাউন্ট যাচাই করে। সুরক্ষিত কাজের অনুমতি দেওয়ার আগে সার্ভার কর্মীর ভূমিকা ও প্রতিষ্ঠান যাচাই করে।")}</li>
        <li>{tr("Secret keys stay on the server; photos are shown only through short-lived signed links.", "গোপন কী সার্ভারেই থাকে; ছবি দেখানো হয় শুধু অল্প সময়ের সাইন করা লিংকে।")}</li>
        <li>{tr("Public pages use coarse locations and officer-approved blurred copies. Original photos and reporter identities stay private.", "সবার জন্য উন্মুক্ত পাতায় আনুমানিক অবস্থান ও কর্মকর্তার অনুমোদিত ঝাপসা কপি দেখানো হয়। মূল ছবি ও রিপোর্টকারীর পরিচয় গোপন থাকে।")}</li>
        <li>{tr("Every state change and AI override is written to an append-only, hash-chained audit log.", "প্রতিটি অবস্থা পরিবর্তন আর এআই সংশোধন শুধু-যোগযোগ্য, হ্যাশ-শৃঙ্খলিত অডিট লগে লেখা হয়।")}</li>
        <li>{tr("The prototype database is hosted in Singapore. A Bangladesh-hosted database is planned for a city rollout.", "প্রোটোটাইপের ডেটাবেস সিঙ্গাপুরে রয়েছে। শহরে চালুর জন্য বাংলাদেশে ডেটাবেস রাখার পরিকল্পনা আছে।")}</li>
      </ul>
      <p>
        <Link href="/security" className="text-link">
          {tr("Security details", "নিরাপত্তার বিস্তারিত")}
        </Link>{" "}
        ·{" "}
        <Link href="/audit" className="text-link">
          {tr("Audit log", "অডিট লগ")}
        </Link>
      </p>
    </>
  );
}

async function Analytics({ live, lang, tr }: { live: Live; lang: Lang; tr: Tr }) {
  const { kpis: k } = await live;
  if (!k) return <p>{tr("Live figures are unavailable right now.", "লাইভ তথ্য এখন পাওয়া যাচ্ছে না।")}</p>;
  const rows = [
    { what: tr("Photo analysis answered", "ছবি বিশ্লেষণে উত্তর এসেছে"), value: percent(k.photoAnalysis.pct, lang), n: k.photoAnalysis.of },
    { what: tr("Reports merged as duplicates", "ডুপ্লিকেট হিসেবে একসাথে করা রিপোর্ট"), value: percent(k.duplicateMerge.pct, lang), n: k.duplicateMerge.of },
    {
      what: tr("Photo to ranked issue (median)", "ছবি থেকে অগ্রাধিকার পর্যন্ত (মধ্যমা)"),
      value: k.triageMs.median === null ? "—" : `${num(k.triageMs.median / 1000, lang, 1)} ${tr("s", "সেকেন্ড")}`,
      n: k.triageMs.n,
    },
    { what: tr("Issues where an officer corrected the AI", "যেসব সমস্যায় কর্মকর্তা এআই সংশোধন করেছেন"), value: percent(k.officerCorrections.pct, lang), n: k.officerCorrections.of },
    { what: tr("Records with their audit entry", "অডিট এন্ট্রিসহ রেকর্ড"), value: percent(k.auditCompletion.pct, lang), n: k.auditCompletion.of },
  ];
  return (
    <>
      <div className="table-wrap">
        <table className="md-table">
          <thead>
            <tr>
              <th>{tr("Measure", "মাপকাঠি")}</th>
              <th>{tr("Live", "লাইভ")}</th>
              <th>{tr("Sample", "নমুনা")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.what}>
                <td>{r.what}</td>
                <td>{r.value}</td>
                <td className="label-small">{statusLabel(r.n, tr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {tr(
          `All records so far. Under ${num(KPI_MIN_SAMPLE, lang)} records a figure is early data, not a result.`,
          `এ পর্যন্ত সব রেকর্ড। ${num(KPI_MIN_SAMPLE, lang)}টির কম রেকর্ড থাকলে সংখ্যাটি প্রাথমিক ডেটা, ফল নয়।`,
        )}{" "}
        <Link href="/impact" className="text-link">
          {tr("All KPIs and charts", "সব KPI ও চার্ট")}
        </Link>
      </p>
    </>
  );
}

function Roadmap({ tr }: { tr: Tr }) {
  return (
    <>
      <p>
        <strong>{tr("Pilot and validation", "পাইলট ও যাচাই")}</strong>
      </p>
      <ul>
        <li>{tr("A field pilot with real reports and measured KPIs.", "আসল রিপোর্ট আর মাপা KPI নিয়ে মাঠ পর্যায়ের পাইলট।")}</li>
        <li>{tr("Evaluate YOLOX on labelled Dhaka road photos. Extend the separate blur review to night scenes.", "ঢাকার রাস্তার চিহ্নিত ছবিতে YOLOX কতটা সঠিকভাবে ক্ষতি শনাক্ত করে তা যাচাই করা। রাতের ছবিতেও মুখ ও নম্বর প্লেট ঠিকমতো ঝাপসা হচ্ছে কি না, তা আলাদাভাবে পরীক্ষা করা।")}</li>
        <li>{tr("Extend the \"Ask CivicTrust\" officer assistant: follow-up questions and a weekly area summary.", "\"Ask CivicTrust\" সহকারী আরও বাড়ানো: পরের প্রশ্ন মনে রাখা আর সাপ্তাহিক এলাকাভিত্তিক সারাংশ।")}</li>
        <li>{tr("Connect an authorised city system to the read-only Open311 API during a pilot.", "পাইলটে শহরের অনুমোদিত সফটওয়্যারকে শুধু-পড়ার Open311 API-এর সঙ্গে যুক্ত করা।")}</li>
      </ul>
      <p>
        <strong>{tr("Later", "পরে")}</strong>
      </p>
      <ul>
        <li>{tr("Phone sign-in, SMS and push updates, and opening the app while offline.", "ফোন দিয়ে সাইন-ইন, SMS ও পুশ আপডেট এবং অফলাইনে অ্যাপ খোলার সুবিধা।")}</li>
        <li>{tr("Bangladesh-hosted database and support for more cities.", "বাংলাদেশে ডেটাবেস আর আরও শহরের জন্য ব্যবস্থা।")}</li>
      </ul>
    </>
  );
}

function Changelog({ lang }: { lang: Lang }) {
  return (
    <ul style={{ listStyle: "none", paddingLeft: 0 }}>
      {changelog.map((c) => (
        <li key={`${c.date} ${c.en}`} style={{ marginBottom: 8 }}>
          <span className="label-small" style={{ display: "block", fontWeight: 600 }}>
            {dateOnly(`${c.date}T12:00:00+06:00`, lang)}
          </span>
          {lang === "en" ? c.en : c.bn}
        </li>
      ))}
    </ul>
  );
}
