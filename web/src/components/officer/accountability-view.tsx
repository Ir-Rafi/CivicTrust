import Link from "next/link";
import {
  accountabilityFlags,
  accountabilityGraph,
  HIGH_REJECTION_FACTOR,
  MIN_JOBS_FOR_RATE_FLAGS,
  OFTEN_LATE_SHARE,
  REPEAT_RADIUS_M,
  REPEAT_WINDOW_DAYS,
  type AccFlag,
  type GraphEdge,
  type GraphNode,
} from "@/lib/accountability-rules";
import type { AccountabilityData } from "@/lib/accountability";
import { fill, num, type Dict, type Lang } from "@/lib/i18n";

const COLUMNS: GraphNode["kind"][] = ["area", "issue", "order", "assignee"];
const COL_X = [20, 230, 440, 650];
const NODE_W = 170;
const NODE_H = 40;
const ROW = 56;

/** Officer accountability view: published review flags with their evidence, and the graph behind them. */
export function AccountabilityView({ data, nowMs, lang, t }: { data: AccountabilityData; nowMs: number; lang: Lang; t: Dict }) {
  const a = t.accountability;
  const flags = accountabilityFlags(data, nowMs);
  const graph = accountabilityGraph(data, flags, (i) => (lang === "bn" ? (i.areaBn ?? i.areaEn) : i.areaEn));
  const rules = {
    radius: num(REPEAT_RADIUS_M, lang),
    days: num(REPEAT_WINDOW_DAYS, lang),
    factor: num(HIGH_REJECTION_FACTOR, lang),
    jobs: num(MIN_JOBS_FOR_RATE_FLAGS, lang),
    late: num(Math.round(OFTEN_LATE_SHARE * 100), lang),
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <section className="card stack" style={{ gap: 12 }}>
        <div>
          <h2 className="headline-small">{a.flagsTitle}</h2>
          <p className="label-small" style={{ maxWidth: 720 }}>{a.flagsNote}</p>
        </div>
        <ul className="factor-list" style={{ fontSize: "0.9375rem" }}>
          {(["repeat_failure", "high_rejection", "paid_then_disputed", "often_late"] as const).map((k) => (
            <li key={k}>
              <span>
                <strong style={{ fontWeight: 500 }}>{a.kinds[k]}</strong>
                <span className="label-small" style={{ display: "block" }}>{fill(a.rules[k], rules)}</span>
              </span>
              <span className={`tag ${flags.some((f) => f.kind === k) ? "critical" : "verified"}`}>
                {num(flags.filter((f) => f.kind === k).length, lang)}
              </span>
            </li>
          ))}
        </ul>
        {flags.length === 0 ? (
          <p className="notice info">{fill(a.noFlags, { orders: num(data.orders.length, lang), proofs: num(data.proofs.length, lang) })}</p>
        ) : (
          <ul className="stack" style={{ gap: 10 }}>
            {flags.map((f, i) => (
              <FlagCard key={`${f.kind}-${f.assigneeKey}-${i}`} flag={f} lang={lang} t={t} />
            ))}
          </ul>
        )}
      </section>

      <section className="card stack" style={{ gap: 12 }}>
        <div>
          <h2 className="headline-small">{a.graphTitle}</h2>
          <p className="label-small" style={{ maxWidth: 720 }}>{a.graphNote}</p>
        </div>
        {graph.nodes.length === 0 ? (
          <p className="body-medium">{a.graphEmpty}</p>
        ) : (
          <Graph nodes={graph.nodes} edges={graph.edges} t={t} />
        )}
      </section>
    </div>
  );
}

function FlagCard({ flag, lang, t }: { flag: AccFlag; lang: Lang; t: Dict }) {
  const a = t.accountability;
  const ev = Object.fromEntries(Object.entries(flag.evidence).map(([k, v]) => [k, typeof v === "number" ? num(v, lang) : v]));
  return (
    <li className="panel-outline" style={{ padding: 12 }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="title-medium">{flag.assigneeName}</span>
        <span className="tag critical">{a.kinds[flag.kind]}</span>
      </div>
      <p className="body-medium" style={{ fontSize: "0.9375rem", margin: "6px 0" }}>{fill(a.evidence[flag.kind], ev)}</p>
      <div className="label-small flex flex-wrap gap-3">
        {flag.issueIds.map((id) => (
          <Link key={id} href={`/officer?issue=${id}`} className="text-link">
            #CT-{id}
          </Link>
        ))}
        {flag.workOrderIds.map((id) => (
          <span key={id}>WO-{id}</span>
        ))}
      </div>
    </li>
  );
}

function Graph({ nodes, edges, t }: { nodes: GraphNode[]; edges: GraphEdge[]; t: Dict }) {
  const a = t.accountability;
  const pos = new Map<string, { x: number; y: number }>();
  const height = Math.max(...COLUMNS.map((c) => nodes.filter((n) => n.kind === c).length)) * ROW + 40;
  COLUMNS.forEach((kind, col) => {
    const inCol = nodes.filter((n) => n.kind === kind);
    const offset = (height - 40 - inCol.length * ROW) / 2;
    inCol.forEach((n, i) => pos.set(n.id, { x: COL_X[col], y: 36 + offset + i * ROW }));
  });
  const clip = (s: string, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const heads = [a.colArea, a.colIssue, a.colOrder, a.colAssignee];

  return (
    <div className="table-wrap">
      <svg viewBox={`0 0 840 ${height}`} className="acc-graph" role="img" aria-label={a.graphTitle} style={{ minWidth: 640, width: "100%" }}>
        {heads.map((h, i) => (
          <text key={h} x={COL_X[i]} y={16} className="acc-head">
            {h}
          </text>
        ))}
        {edges.map((e) => {
          const s = pos.get(e.from);
          const d = pos.get(e.to);
          if (!s || !d) return null;
          const x1 = s.x + NODE_W;
          const y1 = s.y + NODE_H / 2;
          const x2 = d.x;
          const y2 = d.y + NODE_H / 2;
          const mid = (x1 + x2) / 2;
          return <path key={`${e.from}>${e.to}`} d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`} className={e.flagged ? "acc-edge flagged" : "acc-edge"} />;
        })}
        {nodes.map((n) => {
          const p = pos.get(n.id)!;
          const sub = n.kind === "order" && n.sub ? t.payment[n.sub as keyof Dict["payment"]] ?? n.sub : n.sub;
          const body = (
            <g>
              <rect x={p.x} y={p.y} width={NODE_W} height={NODE_H} rx={10} className={`acc-node ${n.kind}${n.flagged ? " flagged" : ""}`} />
              <text x={p.x + 10} y={p.y + (sub ? 17 : 25)} className="acc-label">
                {clip(n.label)}
              </text>
              {sub && (
                <text x={p.x + 10} y={p.y + 32} className="acc-sub">
                  {clip(sub, 26)}
                </text>
              )}
            </g>
          );
          return n.href ? (
            <a key={n.id} href={n.href}>
              {body}
            </a>
          ) : (
            <g key={n.id}>{body}</g>
          );
        })}
      </svg>
    </div>
  );
}
