"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { uiDecidePhotoPrivacy, uiRerunPrivacyBlur } from "@/app/actions/ui";
import { dateTime } from "@/lib/format";
import type { Dict, Lang } from "@/lib/i18n";
import type { PrivacyReviewItem } from "@/lib/privacy";

const COPY = {
  en: {
    title: "Photo privacy review",
    subtitle: "Inspect blurred display copies before they can appear in the public before/after gallery. Originals remain private.",
    empty: "No photos waiting for privacy review.",
    before: "Before (report)",
    after: "After (repair)",
    original: "Private original (officer only)",
    blurred: "Blurred display copy",
    missingDisplay: "No blurred display copy yet — re-run blur before approving.",
    approve: "Approve for gallery",
    hold: "Keep private",
    rerun: "Re-run blur",
    working: "Working…",
    faces: "faces",
    plates: "plates",
    status: { ready: "Ready to review", needs_review: "Needs review", failed: "Blur failed" },
  },
  bn: {
    title: "ছবির গোপনীয়তা পর্যালোচনা",
    subtitle: "সবার জন্য উন্মুক্ত ছবির গ্যালারিতে প্রকাশের আগে ঝাপসা করা কপি যাচাই করুন। মূল ছবি ব্যক্তিগত থাকবে।",
    empty: "পর্যালোচনার জন্য কোনো ছবি বাকি নেই।",
    before: "আগে (অভিযোগ)",
    after: "পরে (মেরামত)",
    original: "মূল ছবি (শুধু কর্মকর্তাদের জন্য)",
    blurred: "প্রকাশের জন্য ঝাপসা করা ছবি",
    missingDisplay: "এখনো ঝাপসা কপি তৈরি হয়নি — অনুমোদনের আগে আবার ছবি ঝাপসা করুন।",
    approve: "গ্যালারির জন্য অনুমোদন",
    hold: "ব্যক্তিগত রাখুন",
    rerun: "আবার ঝাপসা করুন",
    working: "কাজ চলছে…",
    faces: "মুখ",
    plates: "নম্বর প্লেট",
    status: { ready: "পর্যালোচনার জন্য প্রস্তুত", needs_review: "পর্যালোচনা প্রয়োজন", failed: "ছবি ঝাপসা করা যায়নি" },
  },
} as const;

const STATUS_TONE = {
  ready: "verified",
  needs_review: "moderate",
  failed: "critical",
} as const;

export function PrivacyReviewPanel({
  items,
  lang,
  issueTypeLabels,
}: {
  items: PrivacyReviewItem[];
  lang: Lang;
  issueTypeLabels: Dict["issueType"];
}) {
  const router = useRouter();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const c = COPY[lang];
  const visibleItems = items.filter((item) => !dismissedKeys.has(`${item.kind}-${item.id}`));

  function act(
    key: string,
    fn: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>,
    options?: { removeOnSuccess?: boolean },
  ) {
    setError(null);
    setPendingKey(key);
    startTransition(async () => {
      const res = await fn();
      setPendingKey(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (options?.removeOnSuccess) {
        setDismissedKeys((prev) => new Set(prev).add(key));
      }
      router.refresh();
    });
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="headline-small">
            {c.title} {visibleItems.length > 0 && <span className="tag moderate" style={{ marginLeft: 8 }}>{visibleItems.length}</span>}
          </h2>
          <p className="label-small">{c.subtitle}</p>
        </div>
      </div>

      {error && (
        <p role="alert" className="notice error" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}

      {visibleItems.length === 0 ? (
        <p className="body-medium">{c.empty}</p>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          {visibleItems.map((item) => {
            const key = `${item.kind}-${item.id}`;
            const busy = pendingKey === key;
            const canApprove = Boolean(item.displayUrl) && item.privacyStatus !== "failed";
            const area = lang === "bn" ? (item.areaBn ?? item.areaEn) : item.areaEn;

            return (
              <article key={key} className="panel stack lazy-card" style={{ gap: 10 }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong style={{ fontWeight: 600 }}>
                      #CT-{item.issueId} · {issueTypeLabels[item.issueType]} · {item.kind === "report" ? c.before : c.after}
                    </strong>
                    <div className="label-small">
                      {[item.roadName, area, dateTime(item.createdAt, lang)].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`tag ${STATUS_TONE[item.privacyStatus]}`}>{c.status[item.privacyStatus]}</span>
                    <span className="label-small">
                      {item.counts.face} {c.faces}, {item.counts.license_plate} {c.plates}
                    </span>
                  </div>
                </div>

                {(item.holdReason || item.detectorVersion) && (
                  <p className="label-small">
                    {[item.holdReason ? `reason: ${item.holdReason}` : null, item.detectorVersion ? `detector: ${item.detectorVersion}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}

                <div className="photo-pair">
                  <figure>
                    {item.originalUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- officer-only signed URL
                      <img src={item.originalUrl} alt="" loading="lazy" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
                    ) : (
                      <div className="panel label-small">—</div>
                    )}
                    <figcaption className="label-small">{c.original}</figcaption>
                  </figure>
                  <figure>
                    {item.displayUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- blurred display signed URL
                      <img src={item.displayUrl} alt="" loading="lazy" decoding="async" className="photo" style={{ aspectRatio: "4 / 3" }} />
                    ) : (
                      <div className="panel label-small" style={{ minHeight: 120, display: "flex", alignItems: "center" }}>
                        {c.missingDisplay}
                      </div>
                    )}
                    <figcaption className="label-small">{c.blurred}</figcaption>
                  </figure>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-filled btn-sm"
                    disabled={busy || !canApprove}
                    onClick={() =>
                      act(key, () => uiDecidePhotoPrivacy({ kind: item.kind, id: item.id, approve: true }), { removeOnSuccess: true })
                    }
                  >
                    {busy ? c.working : c.approve}
                  </button>
                  <button
                    type="button"
                    className="btn btn-tonal btn-sm"
                    disabled={busy}
                    onClick={() =>
                      act(key, () =>
                        uiDecidePhotoPrivacy({ kind: item.kind, id: item.id, approve: false, reason: "held_by_officer" }),
                        { removeOnSuccess: true },
                      )
                    }
                  >
                    {c.hold}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outlined btn-sm"
                    disabled={busy}
                    onClick={() => act(key, () => uiRerunPrivacyBlur({ kind: item.kind, id: item.id }))}
                  >
                    {c.rerun}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
