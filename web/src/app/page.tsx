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
          <div className="hero-chip">
            <span className="hero-chip-dot" />
            <span>{t.home.chip}</span>
          </div>
          <h1 className="display-large" style={{ marginBottom: 24 }}>
            {t.home.titleA} <span style={{ color: "var(--md-primary)" }}>{t.home.titleB}</span>
          </h1>
          <p className="body-medium" style={{ fontSize: "1.2rem", lineHeight: 1.65, maxWidth: 560, marginBottom: 24 }}>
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
        </div>
        <div className="hero-shapes" aria-hidden>
          <div className="shape-square-purple" />
          <div className="shape-square-lavender" />
          <div className="shape-circle-rose" />
        </div>
      </section>

      <Suspense fallback={<div style={{ maxWidth: 560, marginBottom: 36 }}><CardSkeleton height={210} /></div>}>
        <PaymentGateCard lang={lang} />
      </Suspense>

      <section>
        <h2 className="label-small" style={{ fontWeight: 600, marginBottom: 12 }}>
          {t.chooseRole}
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ROLES.map((r) => (
            <li key={r}>
              <RoleLink role={r} className="card card-low card-link block h-full w-full text-left">
                <span className="title-medium" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  {t.roles[r]}
                  <ArrowRight size={16} aria-hidden style={{ color: "var(--md-primary)" }} />
                </span>
                <span className="body-medium" style={{ display: "block", marginTop: 6 }}>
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
    <div className="hero-metric-card" style={{ maxWidth: 560, marginBottom: 36 }}>
      <div className="label-small" style={{ textTransform: "uppercase" }}>
        {t.home.gateLabel}
      </div>
      <div className="metric-value">{taka(s.withheld, lang)}</div>
      <div className="body-medium" style={{ fontSize: "0.8rem" }}>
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
