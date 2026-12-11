import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PageHead } from "@/components/section-tabs";

export type DocSection = { heading: string; body: ReactNode; fullWidth?: boolean };

/** Layout for the static system pages (/architecture, /data, /security): one row per section,
 *  the heading on the left and its content beside it. */
export function DocPage({ title, intro, navigation, sections, columns = false }: { title: string; intro: string; navigation: ReactNode; sections: DocSection[]; columns?: boolean }) {
  return (
    <>
      {navigation}
      <PageHead title={title} intro={intro} />
      <div className={columns ? "doc-rows doc-rows-columns" : "doc-rows"}>
        {sections.map((s) => (
          <section key={s.heading} className={s.fullWidth ? "card doc-row doc-row-wide prose-doc" : "card doc-row prose-doc"}>
            <h2>{s.heading}</h2>
            <div>{s.body}</div>
          </section>
        ))}
      </div>
    </>
  );
}

type FlowStep = {
  title: string;
  detail: string;
  icon?: LucideIcon;
  tone?: "blue" | "violet" | "amber" | "green";
  branch?: { title: string; detail: string };
};

export function Flow({ steps, connected = false }: { steps: FlowStep[]; connected?: boolean }) {
  return (
    <ol className={connected ? "flow-steps flow-steps-connected" : "flow-steps"} role="list">
      {steps.map(({ title, detail, icon: Icon, tone, branch }, index) => (
        <li key={title} className="flow-step">
          <div className="panel flow-step-card" data-tone={tone}>
            <h3 className="flow-step-title">
              {Icon && <Icon size={18} aria-hidden="true" />}
              {title}
            </h3>
            <p className="flow-step-detail">{detail}</p>
          </div>
          {branch && (
            <div className="flow-step-branch">
              <strong>{branch.title}</strong>
              <p>{branch.detail}</p>
            </div>
          )}
          {connected && index < steps.length - 1 && (
            <span className="flow-step-arrow" aria-hidden="true"><ChevronRight size={16} /></span>
          )}
        </li>
      ))}
    </ol>
  );
}
