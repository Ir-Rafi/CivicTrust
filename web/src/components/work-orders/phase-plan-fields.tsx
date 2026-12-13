"use client";
import { useState } from "react";
import { validatePhasePlan, type PhaseInput } from "@/lib/phase-rules";
import { num, type Lang } from "@/lib/i18n";

/** Date-only work in Dhaka remains open through the end of the selected calendar day. */
function deadlineIso(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error("Select a due date for every phase.");
  return new Date(`${date}T23:59:59.999+06:00`).toISOString();
}

function shiftDate(date: string, days: number) {
  if (!date) return undefined;
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function readPhaseForm(
  form: HTMLFormElement,
  lang: Lang = "en",
  baseline = 0,
) {
  const f = new FormData(form);
  const count = Number(f.get("phaseCount"));
  const rawDeadline = String(f.get("workDeadline") ?? "");
  const deadline = rawDeadline ? deadlineIso(rawDeadline) : undefined;
  const phases: PhaseInput[] = Array.from({ length: count }, (_, i) => ({
    description: String(f.get(`phase-${i}-description`) ?? ""),
    target: Number(f.get(`phase-${i}-target`)),
    dueAt: deadlineIso(
      i === count - 1 ? rawDeadline : String(f.get(`phase-${i}-due`)),
    ),
    threshold: Number(f.get(`phase-${i}-threshold`)),
    unit: String(f.get(`phase-${i}-unit`)) as PhaseInput["unit"],
  }));
  if (phases.length && deadline) {
    try {
      validatePhasePlan(phases, deadline, baseline);
    } catch {
      throw new Error(
        lang === "bn"
          ? "ধাপের অগ্রগতির শতাংশ ও তারিখ ক্রমানুসারে বাড়তে হবে। শেষ ধাপের তারিখ কাজের শেষ তারিখের সমান হবে।"
          : "Phase percentages and dates must increase in order. The final phase follows the work deadline.",
      );
    }
  }
  return {
    deadline,
    phases: phases.length ? phases : undefined,
    handoverReason: String(f.get("handoverReason") ?? "").trim() || undefined,
  };
}

export function PhasePlanFields({
  lang,
  baseline = 0,
  unfinished = false,
}: {
  lang: Lang;
  baseline?: number;
  unfinished?: boolean;
}) {
  const [count, setCount] = useState(4);
  const [deadline, setDeadline] = useState("");
  const [drafts, setDrafts] = useState(() =>
    Array.from({ length: 10 }, () => ({
      description: "",
      target: "",
      due: "",
      threshold: "",
      unit: "day" as PhaseInput["unit"],
    })),
  );
  function update(
    index: number,
    key: keyof (typeof drafts)[number],
    value: string,
  ) {
    setDrafts((previous) =>
      previous.map((draft, i) =>
        i === index ? { ...draft, [key]: value } : draft,
      ),
    );
  }
  const b = lang === "bn";
  const dueDate = (i: number) => (i === count - 1 ? deadline : drafts[i].due);
  const dateError = (i: number) => {
    const due = dueDate(i);
    if (!due) return "";
    if (i > 0 && dueDate(i - 1) && due <= dueDate(i - 1))
      return b
        ? `ধাপ ${num(i + 1, lang)}-এর তারিখ ধাপ ${num(i, lang)}-এর পরে হতে হবে।`
        : `Phase ${i + 1} must be due after phase ${i}.`;
    if (i < count - 1 && deadline && due >= deadline)
      return b
        ? "এই ধাপের তারিখ কাজের শেষ তারিখের আগে হতে হবে।"
        : "This phase must be due before the work deadline.";
    return "";
  };
  const phaseComplete = (i: number) => {
    const draft = drafts[i];
    const target = i === count - 1 ? 100 : Number(draft.target);
    const previousTarget = i === 0 ? baseline : Number(drafts[i - 1].target);
    return (
      draft.description.trim().length >= 3 &&
      !!dueDate(i) &&
      !dateError(i) &&
      target > previousTarget &&
      (i === count - 1 || target < 100) &&
      draft.threshold !== "" &&
      Number.isInteger(Number(draft.threshold)) &&
      Number(draft.threshold) >= 0 &&
      Number(draft.threshold) <= 365
    );
  };
  const enabled = Array.from(
    { length: count },
    (_, i) =>
      !!deadline &&
      drafts.slice(0, i).every((_, previous) => phaseComplete(previous)),
  );
  return (
    <fieldset className="phase-plan-box">
      <legend className="title-medium">
        {b ? "কাজের ধাপ ও সময়সীমা" : "Work phases and deadlines"}
      </legend>
      {unfinished && (
        <p className="notice warning">
          {b
            ? "অসমাপ্ত কাজ: আগের মূল্যায়ন ও অবশিষ্ট বাজেট বহাল থাকবে।"
            : "Unfinished work: the original assessment and remaining budget are preserved."}{" "}
          {baseline}% {b ? "সম্পন্ন" : "complete"}.
        </p>
      )}
      <div className="phase-header-grid">
        <label className="input-field-group">
          <span className="input-field-label">{b ? "কাজ শেষ করার সময়" : "Work deadline"}</span>
          <input
            className="input-filled"
            type="date"
            name="workDeadline"
            required={count > 0}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </label>
        <label className="input-field-group">
          <span className="input-field-label">{b ? "ধাপের সংখ্যা" : "Number of phases"}</span>
          <select
            name="phaseCount"
            className="input-filled"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          >
            {!unfinished && (
              <option value={0}>
                {b ? "ধাপ ছাড়া (আগের পদ্ধতি)" : "No phases (existing workflow)"}
              </option>
            )}
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
      </div>
      {Array.from({ length: count }, (_, i) => (
        <fieldset
          key={i}
          className="panel-outline phase-fieldset"
          disabled={!enabled[i]}
        >
          <div className="phase-fieldset-head">
            <span className="phase-legend">
              {b ? "ধাপ" : "Phase"} {num(i + 1, lang)}
            </span>
            {!enabled[i] && (
              <span className="label-small phase-hint">
                {!deadline
                  ? b
                    ? "আগে শেষ তারিখ দিন"
                    : "Set deadline first"
                  : b
                    ? "আগের ধাপ শেষ করে পূরণ করুন"
                    : "Fill previous phase first"}
              </span>
            )}
          </div>
          <label className="input-field-group">
            <span className="input-field-label">
              {b ? "এই ধাপে যা শেষ করতে হবে" : "Work to complete in this phase"}
            </span>
            <input
              className="input-filled"
              name={`phase-${i}-description`}
              required
              minLength={3}
              maxLength={500}
              value={drafts[i].description}
              onChange={(e) => update(i, "description", e.target.value)}
            />
          </label>
          <div className="phase-metrics-grid">
            <label className="input-field-group">
              <span className="input-field-label">
                {b ? "মোট অগ্রগতি (%)" : "Completion %"}
              </span>
              <input
                className="input-filled"
                name={`phase-${i}-target`}
                type="number"
                min={
                  Math.floor(
                    i === 0 ? baseline : Number(drafts[i - 1].target),
                  ) + 1
                }
                max={i === count - 1 ? 100 : 99}
                step={1}
                required
                value={i === count - 1 ? 100 : drafts[i].target}
                readOnly={i === count - 1}
                onChange={(e) => update(i, "target", e.target.value)}
              />
            </label>
            <label className="input-field-group">
              <span className="input-field-label">
                {b ? "শেষ করার সময়" : "Due date"}
              </span>
              <input
                className="input-filled"
                name={`phase-${i}-due`}
                type="date"
                required
                value={dueDate(i)}
                readOnly={i === count - 1}
                min={i > 0 ? shiftDate(dueDate(i - 1), 1) : undefined}
                max={
                  i < count - 1
                    ? shiftDate(deadline, -1)
                    : deadline || undefined
                }
                onChange={(e) => update(i, "due", e.target.value)}
                ref={(input) => {
                  input?.setCustomValidity(dateError(i));
                }}
                aria-invalid={!!dateError(i)}
                aria-describedby={
                  dateError(i) ? `phase-${i}-date-error` : undefined
                }
              />
              {dateError(i) && (
                <span
                  id={`phase-${i}-date-error`}
                  className="notice error"
                  role="alert"
                >
                  {dateError(i)}
                </span>
              )}
            </label>
            <label className="input-field-group">
              <span className="input-field-label">
                {b ? "সময়ের ছাড় (±)" : "Grace ±"}
              </span>
              <input
                className="input-filled"
                name={`phase-${i}-threshold`}
                type="number"
                min={0}
                max={365}
                step={1}
                required
                value={drafts[i].threshold}
                onChange={(e) => update(i, "threshold", e.target.value)}
              />
            </label>
            <label className="input-field-group">
              <span className="input-field-label">{b ? "একক" : "Unit"}</span>
              <select
                className="input-filled"
                name={`phase-${i}-unit`}
                value={drafts[i].unit}
                onChange={(e) => update(i, "unit", e.target.value)}
              >
                <option value="day">{b ? "দিন" : "Day"}</option>
                <option value="week">{b ? "সপ্তাহ" : "Week"}</option>
                <option value="month">
                  {b ? "মাস (৩০ দিন)" : "Month (30 days)"}
                </option>
              </select>
            </label>
          </div>
        </fieldset>
      ))}
      {count > 0 && (
        <p className="label-small">
          {b
            ? "ধাপগুলো ক্রমানুসারে পূরণ করুন। শেষ ধাপে ১০০% অগ্রগতি ও কাজের শেষ তারিখ স্বয়ংক্রিয়ভাবে বসবে। প্রতিটি তারিখ বাংলাদেশের সময় অনুযায়ী দিনের শেষ পর্যন্ত কার্যকর।"
            : "Complete the phases in order. The final phase automatically uses 100% and the work deadline. Each date runs through the end of that day in Bangladesh."}
        </p>
      )}
      {unfinished && (
        <label className="input-field-group">
          <span className="input-field-label">
            {b ? "যাচাই ও হস্তান্তরের কারণ" : "Manual review and handover reason"}
          </span>
          <textarea
            name="handoverReason"
            className="input-filled"
            required
            minLength={3}
            maxLength={1000}
          />
        </label>
      )}
    </fieldset>
  );
}
