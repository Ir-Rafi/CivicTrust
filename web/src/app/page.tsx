import { ArrowRight, Camera, CheckCircle2, Droplets, MapPin, Trash2, Waves, Construction, type LucideIcon } from "lucide-react";
import { Suspense } from "react";
import { DensityMapLazy } from "@/components/home/density-map-lazy";
import { RoleLink } from "@/components/role-link";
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
      <section className="home-hero">
        <div className="home-hero-copy">
          <h1 className="display-large rise rise-1">
            {t.home.heroA} <span className="home-accent">{t.home.heroB}</span>
          </h1>
          <p className="home-sub rise rise-2">{t.home.heroSub}</p>
          <div className="flex flex-wrap gap-3 rise rise-3">
            <RoleLink role="citizen" className="btn btn-filled">
              <Camera size={19} aria-hidden /> {t.home.ctaReport}
            </RoleLink>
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
        <Suspense fallback={<CardSkeleton height={120} />}>
          <LiveTiles lang={lang} />
        </Suspense>
      </section>

      <div className="home-live-grid">
        <section className="home-map card rise rise-2" data-ui="density-map">
          <div className="home-map-head">
            <div>
              <h2 className="headline-small">{t.home.mapTitle}</h2>
              <p className="label-small" style={{ maxWidth: 560 }}>{t.home.mapNote}</p>
            </div>
            <div className="home-legend label-small" aria-label={t.home.mapLegend}>
              <span><i style={{ background: "#f25f4c" }} /> 8–10</span>
              <span><i style={{ background: "#f2a93b" }} /> 5–7</span>
              <span><i style={{ background: "#1f9d55" }} /> 1–4</span>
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

      <section className="home-steps">
        <h2 className="headline-small">{t.home.stepsTitle}</h2>
        <ol>
          {t.home.steps.map(([title, sub], i) => (
            <li key={title} className={`rise rise-${Math.min(i + 1, 4)}`}>
              <span className="home-step-n display-font">{num(i + 1, lang)}</span>
              <strong>{title}</strong>
              <span className="label-small">{sub}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-examples">
        <h2 className="headline-small">{t.home.examplesTitle}</h2>
        <div className="home-example-grid">
          {HOME_EXAMPLE_TYPES.map((issue, index) => {
            const photo = EXAMPLE_PHOTOS[issue];
            if (!photo) return null;
            return (
              <figure key={issue} className={`home-example rise rise-${index + 1}`}>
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

      <section>
        <h2 className="headline-small" style={{ marginBottom: 16 }}>
          {t.chooseRole}
        </h2>
        <ul className="home-roles">
          {ROLES.map((r) => (
            <li key={r}>
              <RoleLink role={r} className="card card-link block h-full w-full text-left">
                <span className="title-medium" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  {t.roles[r]}
                  <ArrowRight size={18} aria-hidden style={{ color: "var(--md-primary)", flexShrink: 0 }} />
                </span>
                <span className="body-medium" style={{ display: "block", marginTop: 6 }}>
                  {t.roleBlurb[r]}
                </span>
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
    <article className="home-latest-report rise rise-2" aria-label={t.home.latest} data-ui="latest-report">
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
    <section className="home-tiles" aria-label={t.home.gateLabel}>
      {tiles.map(([tone, value, label], i) => (
        <div key={label} className={`home-tile ${tone} rise rise-${i + 1}`}>
          <b className="display-font">{value}</b>
          <span>{label}</span>
        </div>
      ))}
    </section>
  );
}

async function MapCells({ lang, reportsLabel }: { lang: Lang; reportsLabel: string }) {
  const cells = await cachedDensityCells();
  return <DensityMapLazy cells={cells} reportsLabel={reportsLabel} lang={lang} />;
}
