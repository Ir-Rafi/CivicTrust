/** Lightweight CSS-only loading skeletons for Suspense boundaries (zero client JS). */

export function PageSkeleton({ cards = 2 }: { cards?: number }) {
  return (
    <div className="stack" style={{ gap: 24 }} aria-busy="true" aria-live="polite">
      <div className="skeleton skeleton-hero" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} className="skeleton skeleton-card" />
        ))}
      </div>
    </div>
  );
}

export function AsymmetricSkeleton() {
  return (
    <div className="asymmetric-grid" aria-busy="true" aria-live="polite">
      <div className="stack" style={{ gap: 16 }}>
        <div className="skeleton" style={{ height: 340, borderRadius: "var(--radius-l)" }} />
        <div className="skeleton" style={{ height: 220, borderRadius: "var(--radius-l)" }} />
      </div>
      <div className="skeleton" style={{ height: 420, borderRadius: "var(--radius-l)" }} />
    </div>
  );
}

export function CardSkeleton({ height = 220 }: { height?: number }) {
  return <div className="skeleton" style={{ height, borderRadius: "var(--radius-l)" }} aria-busy="true" />;
}

export function MetricStripSkeleton() {
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }} aria-busy="true">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: 128, borderRadius: "var(--radius-l)" }} />
      ))}
    </div>
  );
}

export function DetailPanelSkeleton() {
  return (
    <div className="stack" style={{ gap: 14 }} aria-busy="true">
      <div className="skeleton" style={{ height: 24, width: "55%", borderRadius: "var(--radius-xs)" }} />
      <div className="skeleton" style={{ height: 16, width: "75%", borderRadius: "var(--radius-xs)" }} />
      <div className="skeleton" style={{ height: 180, width: "100%", borderRadius: "var(--radius-m)" }} />
      <div className="skeleton" style={{ height: 96, width: "100%", borderRadius: "var(--radius-m)" }} />
      <div className="skeleton" style={{ height: 120, width: "100%", borderRadius: "var(--radius-m)" }} />
    </div>
  );
}

export function ChartsGridSkeleton() {
  return (
    <div className="viz-grid" aria-busy="true">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: 300, borderRadius: "var(--radius-l)" }} />
      ))}
    </div>
  );
}
