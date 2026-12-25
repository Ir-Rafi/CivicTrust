import {
  ArrowRight,
  Banknote,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Construction,
  Droplets,
  GitMerge,
  MapPin,
  ScanEye,
  ShieldCheck,
  Trash2,
  UserCheck,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { Suspense } from "react";
import { DensityMapLazy } from "@/components/home/density-map-lazy";
import { HomeScrollReveal } from "@/components/home/scroll-reveal";
import { RoleLink } from "@/components/role-link";
import { Magnetic } from "@/components/motion/magnetic";
import { CardSkeleton, PageSkeleton } from "@/components/skeletons";
import type { IssueType } from "@/lib/ai/schemas";
import { cachedDensityCells, cachedIssueTotals, cachedLatestReport, cachedPaymentSummary } from "@/lib/cached-reads";
import { EXAMPLE_PHOTOS } from "@/lib/example-photos";
import { taka } from "@/lib/format";
import { dict, num, type Lang } from "@/lib/i18n";
import { signedPublicDisplayUrl } from "@/lib/privacy";
import { ROLES } from "@/lib/roles";
import { getLang } from "@/lib/session";

const ISSUE_ICON: Record<IssueType, LucideIcon> = {
  pothole: Construction,
  road_crack: Construction,
  garbage: Trash2,
  open_drain: Waves,
  waterlogging: Droplets,
  other: MapPin,
};

const STEP_ICONS: LucideIcon[] = [Camera, ClipboardList, ScanEye, UserCheck, Banknote];
const ANTI_FRAUD_ICONS: LucideIcon[] = [Clock, MapPin, GitMerge, ShieldCheck];
const HOME_EXAMPLE_TYPES: IssueType[] = ["pothole", "garbage", "open_drain"];

export default function Home() {
  return (
    <Suspense fallback={<PageSkeleton cards={6} />}>
      <HomeView />
    </Suspense>
  );
}

async function HomeView() {
  const lang = await getLang();
  const t = dict(lang);
  return (
    <div className="home">
      <HomeScrollReveal />

      {/* Slide 1 + Slide 4: Full-bleed Dhaka street hero with protective scrim + live payment gate */}
      <section className="home-hero">
        {/* eslint-disable-next-line @next/next/no-img-element -- credited hero photograph */}
        <img
          src="/homepage/dhaka-road-repair-2024-jpg.jpg"
          alt=""
          aria-hidden="true"
          width={1920}
          height={1440}
          fetchPriority="high"
          className="home-hero-bg"
        />
        <div className="home-hero-scrim" aria-hidden="true" />

        <div className="home-hero-copy">
          <h1 className="display-large rise rise-1">
            {t.home.heroA} <span className="home-accent">{t.home.heroB}</span>
          </h1>
          <p className="home-sub rise rise-2">{t.home.heroSub}</p>
          <div className="flex flex-wrap gap-3 rise rise-3">
            <Magnetic>
              <RoleLink role="citizen" className="btn btn-filled btn-hero-primary">
                <Camera size={19} aria-hidden /> {t.home.ctaReport}
              </RoleLink>
            </Magnetic>
            <RoleLink role="public" className="btn btn-tonal">
              {t.home.ctaTrack} <ArrowRight size={18} aria-hidden />
            </RoleLink>
          </div>
          <p className="home-hero-credit">
            Photo:{" "}
            <a
              href="https://commons.wikimedia.org/wiki/File:July_Dhaka_Road_2024_view_open.jpg"
              target="_blank"
              rel="noopener noreferrer"
            >
              July Dhaka Road 2024 view open
            </a>{" "}
            by Aashaa · CC BY-SA 4.0
          </p>
        </div>

        <Suspense fallback={<CardSkeleton height={240} />}>
          <LiveTiles lang={lang} />
        </Suspense>
      </section>

      {/* Slide 3: Every repair budget has two options — Pay, then check vs Check, then pay */}
      <section className="home-choice" aria-labelledby="choice-heading">
        <h2 id="choice-heading" className="headline-small" data-reveal="">
          {t.home.choiceTitle}
        </h2>
        <div className="home-choice-grid">
          <div className="home-choice-col home-choice-old" data-reveal="" data-reveal-delay="40">
            <div className="home-choice-letter display-font" aria-hidden="true">A</div>
            <div className="home-choice-tag home-choice-tag-muted">{t.home.choiceOldLabel}</div>
            <h3 className="headline-small home-choice-title">{t.home.choiceOldTitle}</h3>
            <p className="body-medium">{t.home.choiceOldNote}</p>
          </div>
          <div className="home-choice-col home-choice-new" data-reveal="" data-reveal-delay="110">
            <div className="home-choice-letter home-choice-letter-emerald display-font" aria-hidden="true">B</div>
            <div className="home-choice-tag home-choice-tag-emerald">{t.home.choiceNewLabel}</div>
            <h3 className="headline-small home-choice-title">{t.home.choiceNewTitle}</h3>
            <p className="body-medium">{t.home.choiceNewNote}</p>
          </div>
        </div>
      </section>

      {/* Live Pilot Map + Latest Report */}
      <div className="home-live-grid">
        <section className="home-map" data-ui="density-map" data-reveal="">
          <div className="home-map-head">
            <div>
              <h2 className="headline-small">{t.home.mapTitle}</h2>
              <p className="label-small" style={{ maxWidth: 560 }}>{t.home.mapNote}</p>
            </div>
            <div className="home-legend label-small" aria-label={t.home.mapLegend}>
              <span><i style={{ background: "#f25f4c" }} /> 8–10</span>
              <span><i style={{ background: "#f2a93b" }} /> 5–7</span>
              <span><i style={{ background: "#12A05C" }} /> 1–4</span>
            </div>
          </div>
          <div className="home-map-frame">
            <Suspense fallback={<div className="skeleton" style={{ height: "100%" }} />}>
              <MapCells lang={lang} reportsLabel={t.home.mapReports} />
            </Suspense>
          </div>
        </section>
        <Suspense fallback={<CardSkeleton height={420} />}>
          <LatestReportCard lang={lang} />
        </Suspense>
      </div>

      {/* Slide 5: From one photo to payment + Hard to fake anti-fraud strip */}
      <section className="home-steps" aria-labelledby="steps-heading">
        <h2 id="steps-heading" className="headline-small" data-reveal="">
          {t.home.stepsTitle}
        </h2>
        <ol className="home-step-list">
          {t.home.steps.map(([title, sub], i) => {
            const StepIcon = STEP_ICONS[i] ?? Camera;
            const verb = t.home.stepVerbs[i] ?? title;
            return (
              <li key={title} className="home-step-col" data-reveal="" data-reveal-delay={String(i * 65)}>
                <div className="home-step-icon">
                  <StepIcon size={26} strokeWidth={1.8} aria-hidden />
                </div>
                <div className="home-step-bar">{verb}</div>
                <p className="home-step-desc">{sub}</p>
              </li>
            );
          })}
        </ol>

        <div className="home-antifraud" data-reveal="" data-reveal-delay="120">
          <div className="home-antifraud-stamp">{t.home.hardToFakeTitle}</div>
          <ul className="home-antifraud-list">
            {t.home.hardToFake.map((rule, i) => {
              const GuardIcon = ANTI_FRAUD_ICONS[i] ?? ShieldCheck;
              return (
                <li key={rule}>
                  <GuardIcon size={18} strokeWidth={2} aria-hidden className="home-antifraud-icon" />
                  <span>{rule}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Slide 2: Real credited pilot & problem examples */}
      <section className="home-examples" aria-labelledby="examples-heading">
        <h2 id="examples-heading" className="headline-small" data-reveal="">
          {t.home.examplesTitle}
        </h2>
        <div className="home-example-grid">
          {HOME_EXAMPLE_TYPES.map((issue, index) => {
            const photo = EXAMPLE_PHOTOS[issue];
            if (!photo) return null;
            return (
              <figure key={issue} className="home-example" data-reveal="" data-reveal-delay={String(index * 80)}>
                <div className="home-example-image">
                  {/* eslint-disable-next-line @next/next/no-img-element -- bundled, credited issue examples */}
                  <img src={photo.src} alt={t.issueType[issue]} loading="lazy" decoding="async" />
                </div>
                <figcaption>
                  <strong>{t.issueType[issue]}</strong>
                  <span>
                    {photo.sourceUrl ? (
                      <a href={photo.sourceUrl} target="_blank" rel="noopener noreferrer">
                        {photo.credit}{photo.licence ? ` · ${photo.licence}` : ""}
                      </a>
                    ) : (
                      `${photo.credit}${photo.licence ? ` · ${photo.licence}` : ""}`
                    )}
                  </span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </section>

      {/* Asymmetric Editorial Role Directory */}
      <section className="home-roles-section" aria-labelledby="roles-heading">
        <div className="home-roles-lead" data-reveal="">
          <h2 id="roles-heading" className="headline-small">
            {t.chooseRole}
          </h2>
          <p className="body-medium" style={{ marginTop: 8 }}>
            {t.home.roleIntro}
          </p>
        </div>
        <ul className="home-roles">
          {ROLES.map((r, i) => (
            <li key={r} data-reveal="" data-reveal-delay={String(i * 60)}>
              <RoleLink role={r} className="home-role-row">
                <span className="home-role-title">{t.roles[r]}</span>
                <span className="home-role-blurb">{t.roleBlurb[r]}</span>
                <ArrowRight size={18} aria-hidden className="home-role-arrow" />
              </RoleLink>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** The newest real report, shown as a compact public preview. */
async function LatestReportCard({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const r = await cachedLatestReport();
  if (!r) return null;
  const Icon = ISSUE_ICON[r.issue_type] ?? MapPin;
  const tone = r.severity >= 8 ? "hot" : r.severity >= 5 ? "warm" : "calm";
  const reason = lang === "bn" ? (r.ai_reason_bn ?? r.ai_reason_en) : r.ai_reason_en;
  const area = lang === "bn" ? (r.area_bn ?? r.area_en) : r.area_en;
  // The report's own photo only when its blurred copy is approved for the public; otherwise a labelled example.
  const ownPhoto = r.reports[0] ? await signedPublicDisplayUrl(r.reports[0]) : null;
  const example = ownPhoto ? null : EXAMPLE_PHOTOS[r.issue_type];
  const photo = ownPhoto ?? example?.src ?? null;
  return (
    <article className="home-latest-report" aria-label={t.home.latest} data-ui="latest-report" data-reveal="" data-reveal-delay="80">
      <div className="home-latest-content">
        <div className="label-small">{t.home.latest} · #CT-{r.id}</div>
        <div className={`home-latest-photo ${tone}`}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed URL or small static example
            <img src={photo} alt={example ? t.home.examplePhoto : t.issueType[r.issue_type]} loading="lazy" decoding="async" />
          ) : (
            <Icon size={44} aria-hidden />
          )}
          <span className="home-latest-score display-font">
            {num(r.severity, lang)}/{num(10, lang)}
          </span>
        </div>
        {example && (
          <p className="home-latest-credit">
            {t.home.examplePhoto} ·{" "}
            {example.sourceUrl ? (
              <a href={example.sourceUrl} target="_blank" rel="noopener noreferrer">
                {example.credit}
                {example.licence ? ` · ${example.licence}` : ""}
              </a>
            ) : (
              example.credit
            )}
          </p>
        )}
        <div className="title-medium" style={{ lineHeight: 1.25 }}>
          {t.issueType[r.issue_type]}
          <span className="label-small" style={{ display: "block", fontWeight: 400 }}>
            {[r.road_name, area].filter(Boolean).join(" · ")}
          </span>
        </div>
        {reason && <p className="home-latest-reason">{reason}</p>}
        <div className="home-latest-status">
          <CheckCircle2 size={16} aria-hidden /> {t.home.sent}
        </div>
      </div>
    </article>
  );
}

async function LiveTiles({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const [s, totals] = await Promise.all([cachedPaymentSummary(), cachedIssueTotals()]);
  const tiles: [string, string, string][] = [
    ["mint", num(totals.total, lang), t.home.tileReported],
    ["sun", taka(s.withheld, lang), t.home.tileHeld],
    ["coral", num(s.rejectedProofs, lang), t.home.tileCaught],
    ["plain", num(s.verified, lang), t.home.tileVerified],
  ];
  return (
    <section className="home-gate" aria-label={t.home.gateLabel} data-ui="live-gate">
      <div className="home-gate-head">
        <span className="home-gate-title">{t.home.gateHeadline}</span>
        <span className="home-gate-sub">{t.home.gateSub}</span>
      </div>
      <div className="home-tiles">
        {tiles.map(([tone, value, label], i) => (
          <div key={label} className={`home-tile ${tone} rise rise-${i + 1}`}>
            <b className="display-font">{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

async function MapCells({ lang, reportsLabel }: { lang: Lang; reportsLabel: string }) {
  const cells = await cachedDensityCells();
  return <DensityMapLazy cells={cells} reportsLabel={reportsLabel} lang={lang} />;
}
