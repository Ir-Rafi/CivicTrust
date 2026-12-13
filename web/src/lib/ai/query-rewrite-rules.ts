/**
 * Query rewriting for policy search: a text model turns an officer's question (Bangla or
 * English, often conversational) into a short English search query for the English pilot
 * policy, so both the vector and the keyword search get the policy's own terms.
 * Pure rules here; the model call is in query-rewrite.ts.
 */
import { z } from "zod";

export const REWRITE_TIMEOUT_MS = 4_000;
export const REWRITE_MAX_WORDS = 24;

// Measured on 26 policy questions: a prompt that listed the policy's topics made the model add
// them ("who can see photos" became "repair photos" and retrieved the wrong section), so the
// prompt only asks for the question's own terms.
export const REWRITE_SYSTEM_PROMPT = [
  "Rewrite the question as English search keywords for searching a civic service policy document.",
  "Return 2 to 15 keywords, not a question or sentence. Translate Bangla into plain English words.",
  "Keep the question's own subject and terms. Do not add topics, qualifiers or words the question does not contain.",
  "Keep numbers and severity levels from the question. Add no facts, answers or rules.",
].join(" ");

/**
 * Reciprocal rank fusion of several result lists (k = 60), keeping the first list's order on ties.
 * Searching the original question and its rewrite, then fusing, means a poor rewrite can add
 * candidates but cannot push out what the original question found.
 */
export function fuseRankings<T extends { id: number }>(lists: T[][], limit: number): T[] {
  const scores = new Map<number, { item: T; score: number; first: number }>();
  lists.forEach((list, li) =>
    list.forEach((item, rank) => {
      const entry = scores.get(item.id) ?? { item, score: 0, first: li * 1000 + rank };
      entry.score += 1 / (60 + rank + 1);
      scores.set(item.id, entry);
    }),
  );
  return [...scores.values()]
    .sort((a, b) => b.score - a.score || a.first - b.first)
    .slice(0, limit)
    .map((e) => e.item);
}

export const rewriteSchema = z.object({ query: z.string() });

/** Normalises a model's rewrite; null when it is unusable, so the original question is searched. */
export function cleanRewrite(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw.replace(/\s+/g, " ").trim().replace(/^["'“‘]+|["'”’]+$/g, "").trim();
  const words = text.split(" ").filter(Boolean).length;
  // The query is for an English text: Bangla left in it would match nothing by keyword.
  if (!text || words > REWRITE_MAX_WORDS || /[ঀ-৿]/.test(text) || !/[a-z]/i.test(text)) return null;
  return text.slice(0, 300);
}

/** Reads the model's JSON answer ({"query": "..."}); null when it is not valid. */
export function parseRewrite(content: string | null | undefined): string | null {
  if (!content) return null;
  try {
    const parsed = rewriteSchema.safeParse(JSON.parse(content));
    return parsed.success ? cleanRewrite(parsed.data.query) : null;
  } catch {
    return null;
  }
}
