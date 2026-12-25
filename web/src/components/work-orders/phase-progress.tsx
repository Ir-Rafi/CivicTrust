"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  checkPhaseDeadlines,
  decidePhase,
  releasePartialPayment,
  settleStoppedWork,
  uploadPhaseProgress,
} from "@/app/actions/phases";
import { HoldButton } from "@/components/motion/hold-button";
import { ProgressButton } from "@/components/motion/progress-button";
import type { PhasePlan, PhaseEvidence, WorkPhase } from "@/lib/phase-rules";
import { phaseWindow } from "@/lib/phase-rules";
import { dateOnly, dateTime, taka } from "@/lib/format";
import { prepareImage } from "@/lib/image";
import { num, type Lang } from "@/lib/i18n";

export function PhaseDeadlineRefresh() {
  const router = useRouter();
  useEffect(() => {
    let live = true;
    const check = () =>
      checkPhaseDeadlines()
        .then((r) => {
          if (live && r.ok) router.refresh();
        })
        .catch(() => {});
    void check();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, 60_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [router]);
  return null;
}

function ReviewEvidence({
  e,
  phase,
  plan,
  lang,
}: {
  e: PhaseEvidence;
  phase: WorkPhase;
  plan: PhasePlan;
  lang: Lang;
}) {
  const b = lang === "bn";
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [percent, setPercent] = useState(
    String(
      Math.max(
        plan.completed_percent,
        Math.min(
          phase.target,
          e.ai?.completion_percent ?? plan.completed_percent,
        ),
      ),
    ),
  );
  const [reason, setReason] = useState("");
  return (
    <div className="stack" style={{ gap: 8 }}>
      {e.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- private signed progress evidence
        <img
          src={e.photoUrl}
          className="photo"
          style={{ maxHeight: 280 }}
          alt={b ? "কাজের অগ্রগতি" : "Work progress"}
        />
      )}
      <p className="label-small">{dateTime(e.created_at, lang)}</p>
      <p>
        {b ? "এআই অনুমান" : "AI estimate"}:{" "}
        {e.ai?.completion_percent == null
          ? "—"
          : `${num(e.ai.completion_percent, lang)}%`}{" "}
        {e.ai && `(${num(e.ai.confidence * 100, lang)}%)`}
      </p>
      {e.ai && (
        <p className="body-medium">
          {e.ai.observations} {e.ai.limitations} ·{" "}
          {b ? "একই স্থান" : "Same location"}: {e.ai.same_location}
        </p>
      )}
      {e.ai_error && <p className="notice warning">{e.ai_error}</p>}
      <p className="label-small">
        {b
          ? "ছবির ভিত্তিতে অনুমান; কর্মকর্তার সরেজমিন যাচাই প্রয়োজন হতে পারে।"
          : "Photo estimate; an officer may need to inspect the site."}
      </p>
      {e.reviewed_at ? (
        <p>
          {b ? "কর্মকর্তার মূল্যায়ন" : "Officer assessment"}:{" "}
          {num(e.officer_percent ?? 0, lang)}% · {e.officer_reason}
        </p>
      ) : (
        !plan.settlement_reviewed_at && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              start(async () => {
                const r = await decidePhase({
                  evidenceId: e.id,
                  percent: Number(percent),
                  reason,
                });
                if (!r.ok) setError(r.error);
                else router.refresh();
              });
            }}
          >
            <label className="input-field-group">
              {b
                ? "যাচাই করা মোট অগ্রগতি %"
                : "Verified cumulative completion %"}
              <input
                className="input-filled"
                type="number"
                step="0.01"
                min={plan.completed_percent}
                max={phase.target}
                required
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
            </label>
            <label className="input-field-group">
              {b ? "যাচাইয়ের কারণ" : "Review reason"}
              <textarea
                className="input-filled"
                required
                minLength={3}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="notice error">
                {error}
              </p>
            )}
            <button className="btn btn-filled btn-sm" disabled={pending}>
              {b ? "মূল্যায়ন সংরক্ষণ" : "Save assessment"}
            </button>
          </form>
        )
      )}
    </div>
  );
}

function ProgressUpload({ phase, lang }: { phase: WorkPhase; lang: Lang }) {
  const b = lang === "bn";
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function submit() {
    const photo = file.current?.files?.[0];
    if (!photo) return;
    setPending(true);
    setMessage("");
    try {
      const gps = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 20000,
        }),
      );
      const blob = await prepareImage(photo);
      const form = new FormData();
      form.set(
        "photo",
        new File([blob], "progress.jpg", { type: "image/jpeg" }),
      );
      form.set("phaseId", String(phase.id));
      form.set(
        "capturedAt",
        new Date(photo.lastModified || Date.now()).toISOString(),
      );
      form.set("lat", String(gps.coords.latitude));
      form.set("lng", String(gps.coords.longitude));
      form.set("accuracy", String(gps.coords.accuracy));
      const result = await uploadPhaseProgress(form);
      if (!result.ok) setMessage(result.error);
      else {
        setMessage(
          b
            ? "কর্মকর্তার যাচাইয়ের জন্য পাঠানো হয়েছে।"
            : "Sent for officer review.",
        );
        router.refresh();
      }
    } catch {
      setMessage(
        b
          ? "ছবি ও সঠিক জিপিএস অবস্থান প্রয়োজন (নির্ভুলতা ১৫ মিটারের মধ্যে)।"
          : "A photo and accurate GPS are required (accuracy within 15 m).",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <label>
        {b ? "এই ধাপের নতুন ছবি" : "Fresh photo of this phase"}
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          disabled={pending}
        />
      </label>
      <ProgressButton
        className="btn-sm"
        pending={pending}
        busyLabel={b ? "এআই মূল্যায়ন চলছে…" : "Assessing progress…"}
        onClick={submit}
      >
        {b ? "অগ্রগতি জমা দিন" : "Submit progress"}
      </ProgressButton>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

export function PhaseProgress({
  plan,
  lang,
  officer = false,
}: {
  plan: PhasePlan;
  lang: Lang;
  officer?: boolean;
}) {
  const b = lang === "bn";
  const router = useRouter();
  const [pending, start] = useTransition();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [settledOverride, setSettledPercent] = useState<string | null>(null);
  const settledPercent = settledOverride ?? String(plan.completed_percent);
  const next = plan.phases.find((f) => (f.approved_percent ?? 0) < f.target);
  return (
    <section className="panel stack" style={{ gap: 14 }}>
      <h3 className="title-large">
        {b ? "কাজের অগ্রগতির ধাপ" : "Work progress phases"}
      </h3>
      <p>
        {b ? "যাচাই করা অগ্রগতি" : "Verified progress"}:{" "}
        {num(plan.completed_percent, lang)}% ·{" "}
        {b ? "শুরুর অগ্রগতি" : "Starting progress"}:{" "}
        {num(plan.baseline_percent, lang)}%
      </p>
      {plan.previous_order_id && (
        <p>
          {b ? "আগের কাজ" : "Previous work"}: #WO-{plan.previous_order_id}
        </p>
      )}
      {plan.state === "stopped" && (
        <p className="notice error">
          {b
            ? "সময়সীমা পার হওয়ায় কাজ বন্ধ · অসমাপ্ত"
            : "Cutoff passed · work stopped · unfinished"}
        </p>
      )}
      <p>
        {b ? "কাজ সম্পাদনের স্কোর" : "Completion score"}:{" "}
        {plan.completion_score === null
          ? "—"
          : `${num(plan.completion_score, lang)} / 100`}{" "}
        ·{" "}
        {b ? "গুণগত মানের রেটিং থেকে আলাদা" : "Separate from the quality rating"}
      </p>
      {plan.phases.map((f) => {
        const window = phaseWindow({
          dueAt: f.due_at,
          threshold: f.threshold,
          unit: f.unit,
        });
        return (
          <details
            className="panel-outline"
            style={{ padding: 12 }}
            key={f.id}
            open={f.id === next?.id || f.evidence.some((e) => !e.reviewed_at)}
          >
            <summary className="title-medium">
              {b ? "ধাপ" : "Phase"} {num(f.position, lang)} ·{" "}
              {num(f.target, lang)}% · {f.description}{" "}
              {(f.approved_percent ?? 0) >= f.target ? "✓" : ""}
            </summary>
            <div className="stack" style={{ gap: 10, marginTop: 10 }}>
              <p className="label-small">
                {b ? "শেষ করার সময়" : "Due"}: {dateOnly(f.due_at, lang)} · ±
                {num(f.threshold, lang)} {f.unit}
              </p>
              <p className="label-small">
                {b ? "সময়সীমার পরিসর" : "Threshold window"}:{" "}
                {dateOnly(new Date(window.opens).toISOString(), lang)} →{" "}
                {dateOnly(f.cutoff_at, lang)}
              </p>
              {f.evidence.map((e) =>
                officer ? (
                  <ReviewEvidence
                    key={e.id}
                    e={e}
                    phase={f}
                    plan={plan}
                    lang={lang}
                  />
                ) : (
                  <div key={e.id}>
                    <p>
                      {b ? "এআই অনুমান" : "AI estimate"}:{" "}
                      {e.ai?.completion_percent ?? "—"}% ·{" "}
                      {e.reviewed_at
                        ? `${b ? "কর্মকর্তার মূল্যায়ন" : "Officer assessment"}: ${e.officer_percent}%`
                        : b
                          ? "যাচাইয়ের অপেক্ষায়"
                          : "Awaiting review"}
                    </p>
                    <p>
                      {e.ai?.observations ?? e.ai_error} {e.officer_reason}
                    </p>
                  </div>
                ),
              )}
              {!officer &&
                plan.state === "active" &&
                next?.id === f.id &&
                !f.evidence.some((e) => !e.reviewed_at) && (
                  <ProgressUpload phase={f} lang={lang} />
                )}
            </div>
          </details>
        );
      })}
      {plan.state === "stopped" && (
        <div className="stack" style={{ gap: 8 }}>
          <p>
            {b ? "আংশিক পাওনা" : "Partial settlement"}:{" "}
            {taka(plan.partial_amount, lang)} ·{" "}
            {plan.partial_status === "released"
              ? b
                ? "মুক্ত করা হয়েছে"
                : "Released"
              : plan.partial_status === "eligible"
                ? b
                  ? "মুক্ত করার যোগ্য"
                  : "Eligible"
                : b
                  ? "আটকানো"
                  : "Withheld"}
          </p>
          {plan.settlement_reason && <p>{plan.settlement_reason}</p>}
          {officer && !plan.settlement_reviewed_at && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                start(async () => {
                  const r = await settleStoppedWork({
                    workOrderId: plan.work_order_id,
                    percent: Number(settledPercent),
                    reason,
                  });
                  if (!r.ok) setError(r.error);
                  else router.refresh();
                });
              }}
            >
              <p className="label-small">
                {b
                  ? "আংশিক অর্থ ও হস্তান্তরের আগে সম্পন্ন কাজ সরেজমিন বা ছবিতে যাচাই করুন।"
                  : "Review completed work before partial settlement and handover. Review any pending evidence above first."}
              </p>
              <label className="input-field-group">
                {b
                  ? "সরেজমিন যাচাই করা মোট অগ্রগতি %"
                  : "Cumulative completion verified by inspection %"}
                <input
                  className="input-filled"
                  type="number"
                  min={plan.baseline_percent}
                  max={99.99}
                  step="0.01"
                  required
                  value={settledPercent}
                  onChange={(e) => setSettledPercent(e.target.value)}
                />
              </label>
              <label className="input-field-group">
                {b
                  ? "সরেজমিন যাচাই ও পাওনার কারণ"
                  : "Manual inspection and settlement reason"}
                <textarea
                  className="input-filled"
                  minLength={3}
                  maxLength={1000}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button className="btn btn-filled btn-sm" disabled={pending}>
                {b ? "আংশিক পাওনা অনুমোদন" : "Approve partial settlement"}
              </button>
            </form>
          )}
          {officer && plan.partial_status === "eligible" && (
            <HoldButton
              labels={{
                hold: b
                  ? "আংশিক অর্থ মুক্ত করতে চেপে ধরে রাখুন"
                  : "Hold to release partial payment",
                hint: b
                  ? "অর্থ মুক্ত করতে এক সেকেন্ড চেপে ধরে রাখুন।"
                  : "Keep holding for one second to release the payment.",
                again: b
                  ? "অর্থ মুক্ত করতে আবার চাপুন।"
                  : "Activate again to release the payment.",
              }}
              pending={pending}
              onConfirm={() =>
                start(async () => {
                  const r = await releasePartialPayment(plan.work_order_id);
                  if (!r.ok) setError(r.error);
                  else router.refresh();
                })
              }
            />
          )}
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
