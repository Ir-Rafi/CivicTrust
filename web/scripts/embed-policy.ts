/**
 * Index data/policy/*.md for RAG (deadline citations, officer assistant, MCP policy search).
 *
 * 1. Semantic chunking (src/lib/policy-chunking.ts): "## " sections are hard boundaries and give
 *    each chunk its citation title; inside a section a new chunk starts where the similarity of
 *    neighbouring paragraphs/lists/tables drops, within word limits.
 * 2. Contextual retrieval: a text model reads the whole document and writes a 1–2 sentence context
 *    for each chunk (Groq first, GLM as fallback). The context is stored with the model's name.
 * 3. The context and chunk are embedded with Gemini; Postgres indexes title, context and content
 *    for keyword search (match_policy_chunks_hybrid fuses both rankings).
 *
 *   pnpm seed:policy              # chunk, write contexts, embed and replace the rows (live database)
 *   pnpm seed:policy --dry-run    # chunk and write contexts, print them, store nothing
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import Groq from "groq-sdk";
import { createClient } from "@supabase/supabase-js";
import {
  chunkEmbeddingText,
  chunkPolicy,
  cleanContext,
  CONTEXT_SYSTEM_PROMPT,
  contextPrompt,
  DEFAULT_CHUNK_OPTIONS,
  parsePolicy,
  type PolicyChunk,
} from "@/lib/policy-chunking";

const env = process.env;
const EMBEDDING_MODEL = env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
const GROQ_MODEL = env.GROQ_TEXT_MODEL || "openai/gpt-oss-120b";
const GLM_BASE = env.GLM_API_BASE || "https://open.bigmodel.cn/api/paas/v4";
const GLM_MODEL = env.GLM_TEXT_MODEL || "glm-4.7-flash";
const GROQ_KEYS = [env.GROQ_API_KEY, ...(env.GROQ_API_KEYS ?? "").split(",")].map((k) => k?.trim()).filter((k): k is string => !!k);
const DRY_RUN = process.argv.includes("--dry-run");
if (!env.GEMINI_API_KEY || (!DRY_RUN && (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY))) {
  throw new Error("Set SUPABASE_URL, SUPABASE_SECRET_KEY and GEMINI_API_KEY in .env.local");
}
if (GROQ_KEYS.length === 0 && !env.GLM_API_KEY) throw new Error("Set GROQ_API_KEY or GLM_API_KEY in .env.local to write chunk contexts");

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

async function embed(text: string, taskType: "RETRIEVAL_DOCUMENT" | "SEMANTIC_SIMILARITY"): Promise<number[]> {
  const res = await ai.models.embedContent({ model: EMBEDDING_MODEL, contents: text, config: { outputDimensionality: 768, taskType } });
  const values = res.embeddings?.[0]?.values;
  if (!values || values.length !== 768) throw new Error("Unexpected embedding response");
  const norm = Math.hypot(...values);
  return values.map((v) => v / norm);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function groqContext(prompt: string): Promise<string> {
  let last: unknown;
  for (const key of GROQ_KEYS) {
    try {
      const res = await new Groq({ apiKey: key, timeout: 30_000, maxRetries: 1 }).chat.completions.create({
        model: GROQ_MODEL,
        temperature: 0.2,
        max_completion_tokens: 1024,
        ...(GROQ_MODEL.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" as const, include_reasoning: false } : {}),
        messages: [
          { role: "system", content: CONTEXT_SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
      });
      return cleanContext(res.choices[0]?.message?.content ?? "");
    } catch (e) {
      last = e; // rate limit or bad answer on this key: try the next one
    }
  }
  throw last ?? new Error("no Groq key");
}

async function glmContext(prompt: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${GLM_BASE}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GLM_API_KEY}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model: GLM_MODEL,
        temperature: 0.2,
        thinking: { type: "disabled" },
        messages: [
          { role: "system", content: CONTEXT_SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (res.ok) {
      const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return cleanContext(body.choices?.[0]?.message?.content ?? "");
    }
    // 429 = busy or rate-limited (codes 1302/1305): wait and retry a few times.
    if (res.status !== 429 || attempt >= 4) throw new Error(`GLM request failed (${res.status})`);
    await sleep(2_000 * (attempt + 1));
  }
}

/** Context for one chunk, with the provider:model that wrote it. */
async function writeContext(document: string, chunk: PolicyChunk): Promise<{ context: string; model: string }> {
  const prompt = contextPrompt(document, chunk);
  const errors: string[] = [];
  if (GROQ_KEYS.length) {
    try {
      return { context: await groqContext(prompt), model: `groq:${GROQ_MODEL}` };
    } catch (e) {
      errors.push(`Groq: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (env.GLM_API_KEY) {
    try {
      return { context: await glmContext(prompt), model: `glm:${GLM_MODEL}` };
    } catch (e) {
      errors.push(`GLM: ${e instanceof Error ? e.message : e}`);
    }
  }
  throw new Error(`No provider wrote a context for "${chunk.title}": ${errors.join("; ")}`);
}

async function main() {
  const supabase = DRY_RUN ? null : createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const dir = path.join(process.cwd(), "data", "policy");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const markdown = await readFile(path.join(dir, file), "utf8");
    const parsed = parsePolicy(markdown);

    // Block vectors decide where topics change; they are not stored.
    const blockVectors: number[][][] = [];
    for (const section of parsed.sections) {
      const vectors: number[][] = [];
      for (const block of section.blocks) vectors.push(await embed(`${section.heading}\n\n${block}`, "SEMANTIC_SIMILARITY"));
      blockVectors.push(vectors);
    }
    const chunks = chunkPolicy(parsed, blockVectors, DEFAULT_CHUNK_OPTIONS);
    const blocks = parsed.sections.reduce((n, s) => n + s.blocks.length, 0);
    console.log(`${file}: ${parsed.sections.length} sections, ${blocks} blocks -> ${chunks.length} chunks`);

    const rows = [];
    for (const chunk of chunks) {
      const { context, model } = await writeContext(markdown, chunk);
      console.log(`  ${String(chunk.words).padStart(4)} words  ${chunk.title}  [${model}]\n        ${context}`);
      if (!supabase) continue;
      const embedding = await embed(chunkEmbeddingText(parsed.docTitle ?? file, chunk, context), "RETRIEVAL_DOCUMENT");
      rows.push({ source: file, title: chunk.title, content: chunk.content, context, context_model: model, embedding: JSON.stringify(embedding) });
    }
    if (!supabase) continue;

    // Insert the new rows before deleting the old ones, so policy search never finds an empty table.
    const { data: inserted, error } = await supabase.from("policy_chunks").insert(rows).select("id");
    if (error) throw new Error(error.message);
    const keep = (inserted ?? []).map((r) => r.id as number);
    const { error: delError } = await supabase.from("policy_chunks").delete().eq("source", file).not("id", "in", `(${keep.join(",")})`);
    if (delError) throw new Error(delError.message);
    console.log(`${file}: ${rows.length} chunks embedded and stored`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
