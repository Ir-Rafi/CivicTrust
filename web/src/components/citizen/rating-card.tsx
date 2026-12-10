"use client";

import { Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { uiRateContractor } from "@/app/actions/ui";
import { fill, num, type Dict, type Lang } from "@/lib/i18n";
import type { LowRatingReason, RatingTier } from "@/lib/rating-math";

export type RatingCardSummary = {
  score: number | null;
  citizenCount: number;
  isPredictive: boolean;
  tier: RatingTier;
  label: string;
  message: string;
  viewer: { hasRated: boolean; rating: number | null; canRate: boolean; cannotRateReason: string | null; maxDistanceM: number };
};

const REASONS: LowRatingReason[] = ["not_fixed", "poor_quality", "site_left_messy", "too_slow"];

/** The current repair rating (AI estimate blended with citizen stars) and, when allowed, the form to rate it. */
export function RatingCard({ issueId, summary, lang, t }: { issueId: number; summary: RatingCardSummary; lang: Lang; t: Dict["rating"] }) {
  const { viewer } = summary;
  return (
    <div className="panel stack" style={{ gap: 12 }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="eyebrow">{t.current}</div>
          <div className="flex items-center gap-2" style={{ marginTop: 2 }}>
            <Stars value={summary.score} />
            <strong style={{ fontSize: "1.125rem" }}>{summary.score === null ? "—" : num(summary.score, lang, 1)}</strong>
            <span className="label-small">
              {t.outOf}
              {summary.citizenCount > 0 ? ` · ${fill(t.from, { n: num(summary.citizenCount, lang) })}` : ""}
            </span>
          </div>
        </div>
        <span className={`tag ${summary.isPredictive ? "moderate" : "verified"}`}>{summary.label}</span>
      </div>
      <p className="label-small">{summary.message}</p>

      {viewer.hasRated && viewer.rating !== null && (
        <p className="notice success">
          {t.yours}: {num(viewer.rating, lang)} / {num(5, lang)}
        </p>
      )}
      {viewer.canRate ? (
        <RatingForm issueId={issueId} maxDistanceM={viewer.maxDistanceM} lang={lang} t={t} />
      ) : (
        !viewer.hasRated &&
        viewer.cannotRateReason &&
        t.cannot[viewer.cannotRateReason] && <p className="label-small">{t.cannot[viewer.cannotRateReason]}</p>
      )}
    </div>
  );
}

function Stars({ value }: { value: number | null }) {
  return (
    <span className="rating-stars" aria-hidden>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={18} className={value !== null && value >= i - 0.25 ? "on" : undefined} />
      ))}
    </span>
  );
}

function RatingForm({ issueId, maxDistanceM, lang, t }: { issueId: number; maxDistanceM: number; lang: Lang; t: Dict["rating"] }) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [reason, setReason] = useState<LowRatingReason | "">("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const low = rating > 0 && rating <= 2;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (rating < 1) return setError(t.pickStars);
    if (low && !reason) return setError(t.needReason);
    if (!("geolocation" in navigator)) return setError(t.noLocation);
    setLocating(true);
    // The server checks the distance to the repair; the location itself is never stored.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        startTransition(async () => {
          const res = await uiRateContractor({
            issueId,
            rating,
            lowRatingReason: low && reason ? reason : undefined,
            comment: comment.trim() || undefined,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: pos.coords.accuracy,
          });
          if (!res.ok) return setError(res.error);
          setDone(true);
          router.refresh();
        });
      },
      () => {
        setLocating(false);
        setError(t.noLocation);
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }

  if (done) return <p className="notice success">{t.thanks}</p>;
  const busy = locating || pending;

  return (
    <form onSubmit={submit} className="stack" style={{ gap: 12, borderTop: "1px solid var(--md-surface-container-high)", paddingTop: 12 }}>
      <div>
        <div className="title-medium">{t.title}</div>
        <p className="label-small" style={{ marginTop: 2 }}>
          {fill(t.help, { m: num(maxDistanceM, lang) })}
        </p>
      </div>

      <div className="rating-picker" role="radiogroup" aria-label={t.title}>
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={rating === i}
            aria-label={`${num(i, lang)} · ${t.stars[i - 1]}`}
            title={t.stars[i - 1]}
            className={i <= rating ? "on" : undefined}
            disabled={busy}
            onClick={() => setRating(i)}
          >
            <Star size={30} aria-hidden />
          </button>
        ))}
        {rating > 0 && <span className="label-small">{t.stars[rating - 1]}</span>}
      </div>

      {low && (
        <div className="input-field-group">
          <label className="input-field-label" htmlFor={`rt-reason-${issueId}`}>
            {t.reasonLabel}
          </label>
          <select id={`rt-reason-${issueId}`} className="input-filled" value={reason} disabled={busy} onChange={(e) => setReason(e.target.value as LowRatingReason)}>
            <option value="">{t.reasonPick}</option>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {t.reasons[r]}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="input-field-group">
        <label className="input-field-label" htmlFor={`rt-comment-${issueId}`}>
          {t.comment}
        </label>
        <textarea
          id={`rt-comment-${issueId}`}
          className="input-filled"
          value={comment}
          maxLength={1000}
          rows={2}
          disabled={busy}
          onChange={(e) => setComment(e.target.value)}
        />
      </div>

      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-filled" disabled={busy} style={{ alignSelf: "flex-start" }}>
        {locating ? t.locating : t.submit}
      </button>
    </form>
  );
}
