import type { ReactNode } from "react";
import { PageHead } from "@/components/section-tabs";

export type DocSection = { heading: string; body: ReactNode };

/** Layout for the static system pages (/architecture, /data, /security): one row per section,
 *  the heading on the left and its content beside it. */
export function DocPage({ title, intro, sections }: { eyebrow?: string; title: string; intro: string; sections: DocSection[] }) {
  return (
    <>
      <PageHead title={title} intro={intro} />
      <div className="doc-rows">
        {sections.map((s) => (
          <section key={s.heading} className="card doc-row prose-doc">
            <h2>{s.heading}</h2>
            <div>{s.body}</div>
          </section>
        ))}
      </div>
    </>
  );
}

/** A left-to-right pipeline; wraps on small screens. */
export function Flow({ steps }: { steps: { title: string; detail: string }[] }) {
  return (
    <ol className="flow-steps">
      {steps.map((s, i) => (
        <li key={s.title} className="panel">
          <div style={{ color: "var(--md-primary)", fontWeight: 600, fontSize: "1rem" }}>{s.title}</div>
          <p style={{ fontSize: "0.9375rem", lineHeight: 1.6, marginTop: 6, color: "var(--md-on-surface-variant)" }}>{s.detail}</p>
          {i < steps.length - 1 && (
            <span aria-hidden style={{ position: "absolute", right: -13, top: "50%", color: "var(--md-outline)", fontSize: "1rem" }}>
              →
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
