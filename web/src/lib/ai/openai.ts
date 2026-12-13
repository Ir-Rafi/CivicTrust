import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { openaiEnv } from "@/lib/env";
import { EXPLANATION_SYSTEM_PROMPT, EXPLANATION_TIMEOUT_MS } from "@/lib/ai/explanation-prompt";
import { toStrictJsonSchema } from "@/lib/ai/json-schema";
import { explanationSchema, type Explanation } from "@/lib/ai/schemas";
import type { SeverityResult } from "@/lib/severity";

export const OPENAI_ASSISTANT_TIMEOUT_MS = 12_000;
export const OPENAI_ASSISTANT_OUTPUT_TOKENS = 600;

/** Force the paid provider's low-cost settings for both the agent and explanations. */
export const openaiTextFetch: typeof fetch = async (input, init) => {
  if (typeof init?.body !== "string") throw new Error("Expected OpenAI JSON request");
  const body = JSON.parse(init.body);
  if (body.model !== openaiEnv().OPENAI_TEXT_MODEL) throw new Error("Unexpected OpenAI model");
  body.reasoning_effort = "none";
  body.store = false;
  delete body.temperature;
  delete body.max_tokens;
  body.max_completion_tokens = Math.min(body.max_completion_tokens ?? OPENAI_ASSISTANT_OUTPUT_TOKENS, OPENAI_ASSISTANT_OUTPUT_TOKENS);
  return fetch(input, { ...init, body: JSON.stringify(body) });
};

export function openaiTextModel() {
  const env = openaiEnv();
  return createOpenAI({ apiKey: env.OPENAI_API_KEY, fetch: openaiTextFetch }).chat(env.OPENAI_TEXT_MODEL);
}

/** One paid attempt, strict JSON, and a short timeout that leaves room for Groq fallback. */
export async function explainSeverity(
  facts: { issueType: string; observations: string; severity: SeverityResult },
  timeoutMs = EXPLANATION_TIMEOUT_MS,
): Promise<Explanation> {
  if (timeoutMs <= 0) throw new Error("OpenAI skipped: no time remaining");
  const env = openaiEnv();
  const res = await openaiTextFetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(Math.min(timeoutMs, 4000)),
    body: JSON.stringify({
      model: env.OPENAI_TEXT_MODEL,
      max_completion_tokens: 300,
      messages: [
        { role: "system", content: EXPLANATION_SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify(facts) },
      ],
      response_format: { type: "json_schema", json_schema: { name: "explanation", strict: true, schema: toStrictJsonSchema(explanationSchema) } },
    }),
  });
  if (!res.ok) throw new Error(`OpenAI explanation HTTP ${res.status}`);
  const result = await res.json();
  const content = result.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned no explanation");
  return explanationSchema.parse(JSON.parse(content));
}
