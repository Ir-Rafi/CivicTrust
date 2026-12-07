import { ArrowRight } from "lucide-react";
import { Suspense } from "react";
import { RoleLink } from "@/components/role-link";
import { CardSkeleton, PageSkeleton } from "@/components/skeletons";
import { cachedPaymentSummary } from "@/lib/cached-reads";
import { taka } from "@/lib/format";
import { dict, num, type Lang } from "@/lib/i18n";
import { ROLES } from "@/lib/roles";
import { getLang } from "@/lib/session";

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
    <>
      <section className="hero-banner" style={{ marginTop: 8 }}>
        <div>
          <h1 className="display-large" style={{ marginBottom: 24 }}>
            {t.home.titleA} <span style={{ color: "var(--md-primary)" }}>{t.home.titleB}</span>
          </h1>
          <p className="body-medium" style={{ fontSize: "1.25rem", lineHeight: 1.7, maxWidth: 580, marginBottom: 32, color: "var(--md-on-surface)" }}>
            {t.home.desc}
          </p>
          <div className="flex flex-wrap gap-4">
            <RoleLink role="citizen" className="btn btn-filled">
              {t.home.ctaReport} <ArrowRight size={18} aria-hidden />
            </RoleLink>
            <RoleLink role="public" className="btn btn-outlined">
              {t.home.ctaPublic}
            </RoleLink>
          </div>
          <p className="hero-status">
            <span className="hero-chip-dot" aria-hidden />
            {t.home.chip}
          </p>
        </div>
        <Suspense fallback={<CardSkeleton height={260} />}>
          <PaymentGateCard lang={lang} />
        </Suspense>
      </section>

      <section style={{ marginTop: 56 }}>
        <h2 className="headline-small" style={{ marginBottom: 20 }}>
          {t.chooseRole}
        </h2>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {ROLES.map((r) => (
            <li key={r}>
              <RoleLink role={r} className="card card-low card-link block h-full w-full text-left">
                <span className="title-medium" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  {t.roles[r]}
                  <ArrowRight size={18} aria-hidden style={{ color: "var(--md-primary)", flexShrink: 0 }} />
                </span>
                <span className="body-medium" style={{ display: "block", marginTop: 8 }}>
                  {t.roleBlurb[r]}
                </span>
              </RoleLink>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

async function PaymentGateCard({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const s = await cachedPaymentSummary();
  return (
    <div className="hero-metric-card">
      <div className="title-medium">{t.home.gateLabel}</div>
      <div className="metric-value">{taka(s.withheld, lang)}</div>
      <div className="body-medium" style={{ fontSize: "1rem" }}>
        {t.home.gateNote}
      </div>
      <div className="stat-row">
        <div>
          <div className="stat-figure" style={{ color: "var(--md-success)" }}>
            {num(s.verified, lang)}
          </div>
          <div className="label-small">{t.home.verified}</div>
        </div>
        <div>
          <div className="stat-figure" style={{ color: "var(--md-error)" }}>
            {num(s.rejectedProofs, lang)}
          </div>
          <div className="label-small">{t.home.rejected}</div>
        </div>
        <div>
          <div className="stat-figure">{taka(s.released, lang)}</div>
          <div className="label-small">{t.home.released}</div>
        </div>
      </div>
    </div>
  );
}
