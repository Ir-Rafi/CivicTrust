import Link from "next/link";
import { getMyWorkOrders } from "@/app/contractor/actions";
import { SeverityScore } from "@/components/issues/severity-breakdown";
import { HandoffSuspense } from "@/components/motion/handoff-suspense";
import { DetailPanelSkeleton } from "@/components/skeletons";
import { RepairUpload } from "@/components/work-orders/repair-upload";
import { PhaseProgress, PhaseDeadlineRefresh } from "@/components/work-orders/phase-progress";
import { StartWorkButton } from "@/components/work-orders/start-work-button";
import { PaymentLine, ProofChecks, WorkOrderStepper, WorkOrderSummary } from "@/components/work-orders/work-order-card";
import type { IssueType } from "@/lib/ai/schemas";
import { assigneeOf, type StaffAccount } from "@/lib/auth/permissions";
import { getStaffOrganisation } from "@/lib/auth/server";
import { getWorkSite, type PaymentStatus, type WorkOrderStatus } from "@/lib/dashboard";
import { dateOnly, dateTime, statusTone, taka } from "@/lib/format";
import { googleMapsUrl } from "@/lib/geo";
import { dict, type Lang } from "@/lib/i18n";

type Kind = "contractor" | "ngo";

type OrderRow = {
  phase: {state:string}|null;
  id: number;
  agreed_cost: number | null;
  deadline: string;
  status: WorkOrderStatus;
  payment_status: PaymentStatus;
  issues: { issue_type: IssueType; severity: number; road_name: string | null } | null;
};

const SUBMITTABLE: WorkOrderStatus[] = ["open", "in_progress", "rejected"];

/** Work orders of the signed-in contractor or NGO, and the repair-proof upload for the selected one. */
export async function CrewWorkspace({
  kind,
  lang,
  query,
  staff,
}: {
  kind: Kind;
  lang: Lang;
  query: Record<string, string | string[] | undefined>;
  staff: StaffAccount;
}) {
  const t = dict(lang);
  const base = kind === "contractor" ? "/contractor" : "/ngo";
  const assignee = assigneeOf(staff);
  const [orgName, rawOrders] = await Promise.all([getStaffOrganisation(), getMyWorkOrders()]);
  const orders = rawOrders as unknown as OrderRow[];
  const visible = orders.filter((o) => o.status !== "cancelled" || o.phase?.state==='stopped');
  const selectedId = Number(query.wo) || visible.find((o) => SUBMITTABLE.includes(o.status))?.id || visible[0]?.id || null;
  const link = (wo: number) => `${base}?wo=${wo}`;

  return (
    <div className="asymmetric-grid">
      <PhaseDeadlineRefresh/>
      <section className="card">
        <div className="card-head" style={{ flexWrap: "wrap" }}>
          <h1 className="headline-small">{t.repair.title}</h1>
        </div>
        <p className="label-small" style={{ marginTop: -8, marginBottom: 12 }}>
          {t.auth.signedInAs}: {staff.name}
          {orgName && orgName !== staff.name ? ` · ${orgName}` : ""}
        </p>

        {visible.length === 0 ? (
          <p className="body-medium">{t.repair.empty}</p>
        ) : (
          <ul className="stack" style={{ gap: 10 }}>
            {visible.map((o) => (
              <li key={o.id}>
                <Link
                  href={link(o.id)}
                  scroll={false}
                  className={`panel card-link ${o.id === selectedId ? "selected-card" : ""}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="title-medium">
                      #WO-{o.id} · {o.issues ? t.issueType[o.issues.issue_type] : t.common.issue}
                    </span>
                    {o.issues && <SeverityScore score={o.issues.severity} lang={lang} />}
                  </div>
                  <p className="label-small" style={{ marginTop: 2 }}>
                    {o.issues?.road_name ?? t.common.noRoad} · {t.common.deadline}: {o.phase ? dateOnly(o.deadline, lang) : dateTime(o.deadline, lang)} · {taka(o.agreed_cost, lang)}
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1" style={{ marginTop: 8 }}>
                    <span className={`tag ${statusTone(o.status)}`}>{o.phase?.state==='stopped'?(lang==='bn'?'অসমাপ্ত':'Unfinished'):t.workOrderStatus[o.status]}</span>
                    <span className={`tag ${statusTone(o.payment_status === "withheld" ? "rejected" : o.payment_status)}`}>
                      {t.common.payment}: {t.payment[o.payment_status]}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card card-high">
        {selectedId ? (
          <HandoffSuspense key={selectedId} fallback={<DetailPanelSkeleton />}>
            <WorkSitePanel workOrderId={selectedId} assignee={assignee} lang={lang} />
          </HandoffSuspense>
        ) : (
          <Link className="underline body-medium" href="/public?view=examples">
            {lang === "bn" ? "কাজের দায়িত্ব ও মেরামতের উদাহরণ দেখুন" : "See assignment and repair examples"}
          </Link>
        )}
      </section>
    </div>
  );
}

async function WorkSitePanel({
  workOrderId,
  assignee,
  lang,
}: {
  workOrderId: number;
  assignee: ReturnType<typeof assigneeOf>;
  lang: Lang;
}) {
  const t = dict(lang);
  // Scoped to the account's own organisation: another company's work order is not found.
  const site = assignee ? await getWorkSite(workOrderId, assignee) : null;
  if (!site) return <p className="body-medium">{t.repair.empty}</p>;
  const { order, issue } = site;
  const latest = order.proofs[0];

  return (
    <div className="stack">
      <div>
        <div className="eyebrow">
          #WO-{order.id} · #CT-{issue.id}
        </div>
        <h2 className="headline-small" style={{ marginTop: 4 }}>
          {t.issueType[issue.issue_type]} · {issue.road_name ?? t.common.noRoad}
        </h2>
        <a href={googleMapsUrl(issue.lat, issue.lng)} target="_blank" rel="noopener noreferrer" className="text-link" style={{ fontSize: "0.9375rem" }}>
          {t.common.openInMaps} ↗
        </a>
      </div>
      <WorkOrderStepper order={order} citizenConfirmed={issue.status === "confirmed"} lang={lang} />

      <div className="photo-pair">
        <figure>
          {site.beforeUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- signed URL
            <img src={site.beforeUrl} alt="" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
          )}
          <figcaption className="label-small">{t.common.before}</figcaption>
        </figure>
        <figure>
          {latest?.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed URL
            <img src={latest.photoUrl} alt="" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
          ) : (
            <div className="photo" style={{ aspectRatio: "4 / 3" }} />
          )}
          <figcaption className="label-small">{t.common.after}</figcaption>
        </figure>
      </div>

      <div className="panel">
        <WorkOrderSummary order={order} lang={lang} />
      </div>

      <div className="panel">
        <PaymentLine order={order} lang={lang} />
      </div>
      {order.phasePlan&&<PhaseProgress plan={order.phasePlan} lang={lang}/>}

      {order.status === "open" && (
        <div className="panel">
          <StartWorkButton workOrderId={order.id} labels={{ startWork: t.repair.startWork, startWorkHint: t.repair.startWorkHint }} />
        </div>
      )}
      {order.status === "in_progress" && <p className="notice">{t.repair.started}</p>}

      <div className="panel">
        {SUBMITTABLE.includes(order.status) && (!order.phasePlan || order.phasePlan.phases.every(f=>(f.approved_percent??0)>=f.target)) ? (
          <RepairUpload workOrderId={order.id} site={{ lat: issue.lat, lng: issue.lng }} t={{ repair: t.repair, verdict: t.verdict, errors: t.errors }} />
        ) : (
          <p className="body-medium">{order.status === "submitted" ? t.repair.waiting : t.repair.noLonger}</p>
        )}
      </div>

      {order.proofs.length > 1 && (
        <details className="panel">
          <summary className="title-medium" style={{ cursor: "pointer" }}>
            {t.repair.history} ({order.proofs.length - 1})
          </summary>
          <ul className="stack" style={{ gap: 12, marginTop: 10 }}>
            {order.proofs.slice(1).map((p) => (
              <li key={p.id} className="panel-outline" style={{ padding: 12 }}>
                <div className="flex items-center justify-between gap-2" style={{ marginBottom: 6 }}>
                  <span className="label-small">{dateTime(p.created_at, lang)}</span>
                  <span className={`tag ${statusTone(p.verdict)}`}>{t.verdict[p.verdict]}</span>
                </div>
                {p.verdict_reason_en && (
                  <p className="body-medium" style={{ fontSize: "0.9375rem", marginBottom: 6 }} lang="en">
                    {p.verdict_reason_en}
                  </p>
                )}
                <ProofChecks proof={p} lang={lang} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
