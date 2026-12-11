// Pure rules for the officer assistant, kept apart from the agent so they can be unit-tested.

export const QUESTION_MIN = 3;
export const QUESTION_MAX = 500;
/** Model steps per question: enough for a few tool calls and an answer, not an open-ended loop. */
export const MAX_STEPS = 6;
/** Whole-question budget; one answer must not hold the officer's page for long. */
export const ASK_TIMEOUT_MS = 45_000;

/** Trimmed question, or an error message for the officer. */
export function checkQuestion(raw: unknown): { ok: true; question: string } | { ok: false; error: "empty" | "too_short" | "too_long" } {
  const question = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!question) return { ok: false, error: "empty" };
  if (question.length < QUESTION_MIN) return { ok: false, error: "too_short" };
  if (question.length > QUESTION_MAX) return { ok: false, error: "too_long" };
  return { ok: true, question };
}

/** Bangla when the question has more Bangla letters than Latin ones; decided in code, not by the model. */
export function replyLanguage(question: string): "bn" | "en" {
  const bangla = question.match(/[ঀ-৿]/g)?.length ?? 0;
  const latin = question.match(/[A-Za-z]/g)?.length ?? 0;
  return bangla > latin ? "bn" : "en";
}

/** The panel shows plain text: drop Markdown emphasis, headings and odd citation brackets. */
export function plainAnswer(text: string): string {
  return text
    .replace(/\*\*|__|`/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/【([^】]*)】/g, "($1)")
    // A "#CT-" label must carry a real issue number; drop made-up ones like "(#CT-none)".
    .replace(/\s*[([]#CT[-‑](?!\d)[^)\]]*[)\]]/g, "")
    .replace(/#CT[-‑](?!\d)\S*\s?/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Tool names in the order the agent first used them, from Mastra's step results. */
export function toolsUsed(steps: { toolCalls?: { payload?: { toolName?: string } }[] }[]): string[] {
  const names: string[] = [];
  for (const step of steps) for (const call of step.toolCalls ?? []) {
    const name = call.payload?.toolName;
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** Extra attempts after the model sends a tool call that leaves out a field. */
export const MAX_MALFORMED_RETRIES = 2;

/**
 * Groq rejects a tool call whose arguments don't match the schema before any tool runs, so the
 * question can safely be asked again; the next sample usually fills every field.
 */
export function isMalformedToolCall(e: unknown): boolean {
  const message = e instanceof Error ? e.message : String(e);
  return /tool call validation failed|tool_use_failed|did not match schema/i.test(message);
}

/** A provider refusal that another API key may not hit (rate limit or quota). */
export function isRateLimit(e: unknown): boolean {
  const status = (e as { statusCode?: unknown; status?: unknown } | null)?.statusCode ?? (e as { status?: unknown } | null)?.status;
  const message = e instanceof Error ? e.message : String(e);
  return status === 429 || /rate.?limit|quota|too many requests/i.test(message);
}

/**
 * A temporary refusal worth another attempt: a rate limit, a server error (5xx) or a failed
 * connection. Mastra's own retries are turned off (see assistant.ts), so these come here.
 */
export function shouldTryNextKey(e: unknown): boolean {
  if (isRateLimit(e)) return true;
  const err = e as { statusCode?: unknown; status?: unknown; isRetryable?: unknown } | null;
  const status = err?.statusCode ?? err?.status;
  return (typeof status === "number" && status >= 500) || err?.isRetryable === true;
}

/** Attempts after a temporary refusal, across keys, within the question's time budget. */
export const MAX_PROVIDER_RETRIES = 4;
/** Longest wait for a rate limit to clear before trying again. */
export const MAX_RATE_LIMIT_WAIT_MS = 8_000;

/**
 * How long Groq asks us to wait: the retry-after header, else "try again in 1.22s" in the message.
 * Undefined when neither is present.
 */
export function retryDelayMs(e: unknown): number | undefined {
  const headers = (e as { responseHeaders?: Record<string, string> } | null)?.responseHeaders;
  const header = Number.parseFloat(headers?.["retry-after"] ?? "");
  if (Number.isFinite(header) && header >= 0) return Math.ceil(header * 1000);
  const message = e instanceof Error ? e.message : String(e);
  const m = /try again in (?:(\d+)m)?(\d+(?:\.\d+)?)s/i.exec(message);
  return m ? Math.ceil((Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000) : undefined;
}

// ---------------------------------------------------------------------------------------------
// Answer checks done in code, not left to the model: every cited issue (#CT-n) and work order
// (WO-n) must be one the tools returned, and a Bangla question gets a fully Bangla answer.

export type AllowedIds = { issues: Set<number>; workOrders: Set<number> };
type ToolResultStep = { toolResults?: { payload?: { toolName?: string; result?: unknown } }[] };

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const toAsciiDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
const toBanglaDigits = (s: string) => s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);

/** Issue and work-order numbers the tools returned in this answer's steps. */
export function idsFromToolResults(steps: ToolResultStep[]): AllowedIds {
  const allowed: AllowedIds = { issues: new Set(), workOrders: new Set() };
  const addInt = (set: Set<number>, v: unknown) => {
    if (typeof v === "number" && Number.isInteger(v) && v > 0) set.add(v);
  };
  const walk = (value: unknown, parentKey: string | null) => {
    if (Array.isArray(value)) return value.forEach((v) => walk(v, parentKey));
    if (!value || typeof value !== "object") return;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "issue_id") addInt(allowed.issues, v);
      else if (k === "work_order_id") addInt(allowed.workOrders, v);
      // list_issues returns { issues: [{ id, ... }] }: there `id` is an issue number.
      else if (k === "id" && parentKey === "issues") addInt(allowed.issues, v);
      else walk(v, k);
    }
  };
  for (const step of steps) for (const r of step.toolResults ?? []) walk(r.payload?.result, null);
  return allowed;
}

const ID_PATTERN = /#?(CT|WO)[-‑]([0-9০-৯]+)/g;

function unsupportedIn(text: string, allowed: AllowedIds): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(ID_PATTERN)) {
    const n = Number(toAsciiDigits(m[2]));
    const ok = m[1] === "CT" ? allowed.issues.has(n) : allowed.workOrders.has(n);
    if (!ok) out.push(`${m[1] === "CT" ? "#CT" : "WO"}-${n}`);
  }
  return out;
}

/**
 * Drop every list line, or prose sentence, that cites an issue or work order the tools did not
 * return, so a removed number never leaves its claim behind. Returns what was removed.
 */
export function enforceCitations(answer: string, allowed: AllowedIds): { answer: string; removed: string[] } {
  const removed: string[] = [];
  const lines: string[] = [];
  for (const line of answer.split("\n")) {
    const bad = unsupportedIn(line, allowed);
    if (bad.length === 0) {
      lines.push(line);
      continue;
    }
    if (/^\s*-\s/.test(line)) {
      removed.push(...bad);
      continue;
    }
    const kept = line.split(/(?<=[.!?।])\s+/).filter((sentence) => {
      const b = unsupportedIn(sentence, allowed);
      removed.push(...b);
      return b.length === 0;
    });
    if (kept.length) lines.push(kept.join(" "));
  }
  const cleaned = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { answer: /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : "", removed: [...new Set(removed)] };
}

/** Shown when nothing in an answer could be checked against the records. */
export const UNVERIFIED_ANSWER = {
  en: "I couldn't check the record numbers in that answer against CivicTrust's data, so I won't show it. Please ask again or look in the officer queue.",
  bn: "ওই উত্তরের রেকর্ড নম্বরগুলো সিভিকট্রাস্টের তথ্যের সঙ্গে মেলানো যায়নি, তাই দেখানো হলো না। আবার জিজ্ঞেস করুন বা কর্মকর্তার তালিকা দেখুন।",
};

/** Status values the tools return, with the Bangla words the app itself shows for them. */
const STATUS_BN: Record<string, string> = {
  in_progress: "কাজ চলছে",
  needs_review: "কর্মকর্তার পর্যালোচনায়",
  reported: "রিপোর্ট হয়েছে",
  verified: "যাচাই হয়েছে",
  assigned: "দায়িত্ব দেওয়া হয়েছে",
  fixed: "মেরামত হয়েছে",
  confirmed: "নিশ্চিত",
  disputed: "আপত্তি",
  rejected: "বাতিল",
  submitted: "পর্যালোচনার অপেক্ষায়",
  approved: "অনুমোদিত",
  cancelled: "বাতিলকৃত",
  overdue: "সময় পেরিয়েছে",
  valid: "অক্ষত",
  broken: "ভাঙা",
};
const STATUS_WORD = new RegExp(`\\b(${Object.keys(STATUS_BN).join("|")})\\b`, "gi");
/** Field words the model tends to leave in English inside Bangla answers. */
const GLOSSARY_BN: [RegExp, string][] = [
  [/\bon[-‑ ]?time\b/gi, "সময়মতো"],
  [/\bstatus\b/gi, "অবস্থা"],
];

/** A Bangla answer in Bangla throughout: status words in Bangla and Bangla digits, IDs kept as they are. */
export function toBanglaAnswer(text: string): string {
  return text
    .split(/(#?(?:CT|WO)[-‑][0-9০-৯]+)/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      let out = part;
      for (const [pattern, bn] of GLOSSARY_BN) out = out.replace(pattern, bn);
      return toBanglaDigits(out.replace(STATUS_WORD, (w) => STATUS_BN[w.toLowerCase()] ?? w));
    })
    .join("");
}

/** Share of letters that are Bangla, ignoring record IDs; names may stay in English. */
export function banglaShare(text: string): number {
  const stripped = text.replace(ID_PATTERN, " ");
  const bn = stripped.match(/[ঀ-৿]/g)?.length ?? 0;
  const latin = stripped.match(/[A-Za-z]/g)?.length ?? 0;
  return bn + latin === 0 ? 1 : bn / (bn + latin);
}

/** Below this, a Bangla answer is asked for again once (names and places may stay in English). */
export const MIN_BANGLA_SHARE = 0.6;
