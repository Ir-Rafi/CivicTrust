import { Banknote, ClipboardList, Flag, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
import { Suspense } from "react";
import { RecheckAuditButton } from "@/components/audit/recheck-button";
import { HandoffSuspense } from "@/components/motion/handoff-suspense";
import { CardSkeleton, PageSkeleton } from "@/components/skeletons";
import { isOfficer } from "@/lib/auth/permissions";
import { getStaff } from "@/lib/auth/server";
import { cachedAuditChainStatus, cachedAuditEntries, cachedPublicAuditActivity } from "@/lib/cached-reads";
import { dateOnly, dateTime } from "@/lib/format";
import { dict, fill, num, type Lang } from "@/lib/i18n";
import { getLang } from "@/lib/session";
import "./audit.css";

const ROLE_TONE: Record<string, string> = {
  officer: "primary",
  ai: "verified",
  system: "verified",
  contractor: "moderate",
  ngo: "moderate",
  citizen: "warning",
};

export default function AuditPage() {
  return (
    <Suspense fallback={<PageSkeleton cards={2} />}>
      <AuditView />
    </Suspense>
  );
}

async function AuditView() {
  const lang = await getLang();
  const t = dict(lang);
  return (
    <div className="stack audit-page">
      <section>
        <h1 className="headline-medium">{t.auditPage.title}</h1>
        <p className="body-medium" style={{ maxWidth: 720, marginTop: 6 }}>
          {t.auditPage.subtitle}
        </p>
      </section>
      <HandoffSuspense fallback={<CardSkeleton height={96} />}>
        <ChainStatus lang={lang} />
      </HandoffSuspense>
      <HandoffSuspense fallback={<CardSkeleton height={300} />}>
        <Entries lang={lang} />
      </HandoffSuspense>
    </div>
  );
}

async function ChainStatus({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const status = await cachedAuditChainStatus();
  const intact = status.first_broken_id === null;
  return (
    <div className="card" style={{ background: intact ? "var(--md-primary-container)" : "var(--md-error-container)" }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {intact ? (
            <ShieldCheck size={28} style={{ color: "var(--md-on-primary-container)" }} aria-hidden />
          ) : (
            <ShieldAlert size={28} style={{ color: "var(--md-error)" }} aria-hidden />
          )}
          <div>
            <div className="headline-small" style={{ color: intact ? "var(--md-on-primary-container)" : "var(--md-on-error-container)" }}>
              {intact ? t.auditPage.intact : t.auditPage.broken}
            </div>
            <div className="label-small">{fill(t.auditPage.records, { n: num(Number(status.total), lang) })}</div>
          </div>
        </div>
        <RecheckAuditButton label={t.auditPage.recheck} busyLabel={t.auditPage.rechecking} />
      </div>
    </div>
  );
}

async function Entries({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const staff = await getStaff();
  if (!isOfficer(staff)) return <PublicActivity lang={lang} />;
  const entries = await cachedAuditEntries(false, 100);
  return (
    <>
      <PublicActivity lang={lang} />
      <details className="card">
        <summary className="headline-small cursor-pointer">{t.auditPage.technical}</summary>
        {entries.length === 0 ? (
          <p className="body-medium">{t.auditPage.empty}</p>
        ) : (
          <div className="table-wrap mt-4">
            <table className="md-table" style={{ fontSize: "0.9375rem" }}>
              <thead>
                <tr>
                  <th>{t.auditPage.colId}</th>
                  <th>{t.auditPage.colTime}</th>
                  <th>{t.auditPage.colActor}</th>
                  <th>{t.auditPage.colAction}</th>
                  <th>{t.auditPage.colTarget}</th>
                  <th>{t.auditPage.colHash}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="mono">#{String(e.id).padStart(4, "0")}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{dateTime(e.created_at, lang)}</td>
                    <td>
                      <span className={`tag ${ROLE_TONE[e.actor_role] ?? ""}`}>{e.actor_name}</span>
                    </td>
                    <td title={e.action}>{t.auditActions[e.action] ?? e.action}</td>
                    <td className="mono">
                      {e.entity}
                      {e.entity_id ? `-${e.entity_id}` : ""}
                    </td>
                    <td className="mono" title={e.hash}>
                      {e.hash.slice(0, 10)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </>
  );
}

async function PublicActivity({ lang }: { lang: Lang }) {
  const t = dict(lang);
  const entries = await cachedPublicAuditActivity();
  const days = new Map<string, typeof entries>();
  const time = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "bn-BD", {
    timeStyle: "short",
    timeZone: "Asia/Dhaka",
  });
  for (const entry of entries) {
    const day = dateOnly(entry.created_at, lang);
    const group = days.get(day);
    if (group) group.push(entry);
    else days.set(day, [entry]);
  }
  return (
    <section className="card">
      <h2 className="headline-small">{t.auditPage.recent}</h2>
      {days.size === 0 ? (
        <p className="body-medium mt-3">{t.auditPage.empty}</p>
      ) : (
        <div className="audit-days">
          {Array.from(days, ([day, group]) => (
            <section key={day} className="audit-day">
              <h3 className="audit-date">{day}</h3>
              <ol className="audit-timeline" role="list">
                {group.map((entry) => {
                  const kind = activityKind(entry.action);
                  const Icon = ACTIVITY_ICON[kind];
                  return (
                    <li key={entry.id} className="audit-event">
                      <span className="audit-icon" data-kind={kind} aria-hidden="true"><Icon size={16} /></span>
                      <div className="audit-event-text">
                        <span>{t.auditActions[entry.action]}</span>
                        <time className="label-small" dateTime={entry.created_at}>{time.format(new Date(entry.created_at))}</time>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

const ACTIVITY_ICON = { report: ClipboardList, repair: Wrench, attention: Flag, payment: Banknote };

function activityKind(action: string): keyof typeof ACTIVITY_ICON {
  switch (action) {
    case "payment_released": return "payment";
    case "repair_disputed":
    case "work_order_cancelled":
    case "work_order_overdue": return "attention";
    case "report_submitted":
    case "report_merged":
    case "ai_override": return "report";
    default: return "repair";
  }
}
