import Link from "next/link";
import type { ReactNode } from "react";

export type SectionTab<V extends string = string> = { id: V; label: string; count?: string };

/** Pick the view named in the URL, or the first one. */
export function pickView<V extends string>(value: string | string[] | undefined, views: readonly V[]): V {
  return typeof value === "string" && (views as readonly string[]).includes(value) ? (value as V) : views[0];
}

/** Build a page URL with `view` set (the first view is the default and is left out). */
export function viewHref(base: string, view: string, defaultView: string, keep: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(keep)) if (value) params.set(key, value);
  if (view !== defaultView) params.set("view", view);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * One row of underline tabs that splits a long page into views. Plain links, so each view has its
 * own URL, works without JavaScript and survives a reload.
 */
export function SectionTabs<V extends string>({
  tabs,
  current,
  base,
  keep,
  label,
  wrap = false,
}: {
  tabs: SectionTab<V>[];
  current: V;
  base: string;
  keep?: Record<string, string | undefined>;
  label: string;
  wrap?: boolean;
}) {
  return (
    <nav className={wrap ? "section-tabs section-tabs-wrap" : "section-tabs"} aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={viewHref(base, tab.id, tabs[0].id, keep)}
          scroll={false}
          className="section-tab"
          aria-current={tab.id === current ? "page" : undefined}
        >
          {tab.label}
          {tab.count !== undefined && <span className="section-tab-count">{tab.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** The page's title row: h1, one sentence under it, and actions on the right when there are real ones. */
export function PageHead({ title, intro, actions, children }: { title: string; intro?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        <h1 className="headline-medium">{title}</h1>
        {intro && <p className="body-medium">{intro}</p>}
        {children}
      </div>
      {actions && <div className="page-head-actions">{actions}</div>}
    </header>
  );
}

/** A short heading and sentence that open a view. */
export function ViewIntro({ title, note }: { title: string; note?: string }) {
  return (
    <div className="view-intro">
      <h2 className="headline-small">{title}</h2>
      {note && <p className="body-medium">{note}</p>}
    </div>
  );
}
