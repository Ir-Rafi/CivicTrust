"use client";

import { useEffect, useRef, useState } from "react";
import { fill, num, type Lang } from "@/lib/i18n";

/** After this long, say the AI service is busy, so a slow answer does not look like a frozen page. */
const SLOW_AFTER_S = 20;

/**
 * Shown while a report is being analysed: the citizen's own photo with a scanning line, one honest
 * status line and the seconds elapsed. It shows no step-by-step progress, because the form cannot
 * see which step the server is on.
 */
export function AnalysisProgress({
  preview,
  lang,
  labels,
}: {
  preview: string | null;
  lang: Lang;
  labels: { analysing: string; usuallyTakes: string; stillWorking: string; seconds: string };
}) {
  const [elapsed, setElapsed] = useState(0);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    // The button is at the bottom of a long form; keep the status in view on phones.
    panel.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return () => clearInterval(timer);
  }, []);

  const slow = elapsed >= SLOW_AFTER_S;
  return (
    <div ref={panel} className="analysis-panel" role="status" aria-live="polite">
      {preview && (
        <div className="analysis-thumb" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={preview} alt="" />
          <span className="analysis-scan" />
        </div>
      )}
      <div className="analysis-body">
        <div className="analysis-head">
          <span className="title-small">{labels.analysing}</span>
          <span className="label-small analysis-time">{fill(labels.seconds, { n: num(elapsed, lang) })}</span>
        </div>
        <div className="analysis-bar" aria-hidden>
          <span />
        </div>
        <span className="label-small">{slow ? labels.stillWorking : labels.usuallyTakes}</span>
      </div>
    </div>
  );
}
