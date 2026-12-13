import "server-only";
import Groq from "groq-sdk";
import { envStatus, groqEnv, groqKeys, openaiEnv } from "@/lib/env";
import { toStrictJsonSchema } from "@/lib/ai/json-schema";
import { openaiTextFetch } from "@/lib/ai/openai";
import { ProviderPool } from "@/lib/ai/provider-pool";
import { parseRewrite, REWRITE_SYSTEM_PROMPT, REWRITE_TIMEOUT_MS, rewriteSchema } from "@/lib/ai/query-rewrite-rules";

export type Rewrite = { query: string; provider: "openai" | "groq" };

const jsonSchema = { name: "search_query", strict: true, schema: toStrictJsonSchema(rewriteSchema) };
const messages = (question: string) => [
  { role: "system" as const, content: REWRITE_SYSTEM_PROMPT },
  { role: "user" as const, content: question },
];

let pool: ProviderPool | undefined;

/**
 * Rewrites a policy question into an English search query: OpenAI where configured, else Groq
 * (Groq also backs up OpenAI). One attempt per provider within REWRITE_TIMEOUT_MS. Returns null
 * when no provider answers usably; the caller then searches the original question.
 */
export async function rewritePolicyQuery(question: string, timeoutMs = REWRITE_TIMEOUT_MS): Promise<Rewrite | null> {
  const deadline = Date.now() + timeoutMs;
  const configured = envStatus();

  if (configured.openai) {
    try {
      const env = openaiEnv();
      const res = await openaiTextFetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, "content-type": "application/json" },
        signal: AbortSignal.timeout(Math.max(deadline - Date.now(), 1)),
        body: JSON.stringify({
          model: env.OPENAI_TEXT_MODEL,
          max_completion_tokens: 80,
          messages: messages(question),
          response_format: { type: "json_schema", json_schema: jsonSchema },
        }),
      });
      if (res.ok) {
        const query = parseRewrite((await res.json()).choices?.[0]?.message?.content);
        if (query) return { query, provider: "openai" };
      }
    } catch {
      // Timeout or network error: Groq may still fit in the budget.
    }
  }

  if (configured.groq && deadline - Date.now() > 500) {
    try {
      pool ??= new ProviderPool(groqKeys());
      const model = groqEnv().GROQ_TEXT_MODEL;
      const { value } = await pool.run([model], deadline, async (key, m, ms) => {
        const res = await new Groq({ apiKey: key, maxRetries: 0 }).chat.completions.create(
          {
            model: m,
            temperature: 0,
            max_completion_tokens: 300,
            ...(m.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" as const, include_reasoning: false } : {}),
            messages: messages(question),
            response_format: { type: "json_schema", json_schema: jsonSchema },
          },
          { timeout: ms, maxRetries: 0 },
        );
        return res.choices[0]?.message?.content ?? null;
      });
      const query = parseRewrite(value);
      if (query) return { query, provider: "groq" };
    } catch {
      // Every key failed or timed out: search the original question.
    }
  }
  return null;
}
