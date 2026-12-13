/**
 * Chunk data/policy/*.md with semantic chunking, embed with Gemini, and store in policy_chunks
 * for RAG (deadline citations, officer assistant, MCP policy search).
 *
 * Chunking (src/lib/policy-chunking.ts): "## " sections are hard boundaries and give each chunk its
 * citation title; inside a section, paragraphs/lists/tables are embedded and a new chunk starts where
 * the similarity between neighbouring blocks drops, within word limits.
 *
 *   pnpm seed:policy              # chunk, embed and replace the rows (live database)
 *   pnpm seed:policy --dry-run    # chunk and print, write nothing
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { chunkEmbeddingText, chunkPolicy, DEFAULT_CHUNK_OPTIONS, parsePolicy } from "@/lib/policy-chunking";

const { SUPABASE_URL, SUPABASE_SECRET_KEY, GEMINI_API_KEY } = process.env;
const EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001";
const DRY_RUN = process.argv.includes("--dry-run");
if (!GEMINI_API_KEY || (!DRY_RUN && (!SUPABASE_URL || !SUPABASE_SECRET_KEY))) {
  throw new Error("Set SUPABASE_URL, SUPABASE_SECRET_KEY and GEMINI_API_KEY in .env.local");
}

const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

type TaskType = "RETRIEVAL_DOCUMENT" | "SEMANTIC_SIMILARITY";

async function embed(text: string, taskType: TaskType): Promise<number[]> {
  const res = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text,
    config: { outputDimensionality: 768, taskType },
  });
  const values = res.embeddings?.[0]?.values;
  if (!values || values.length !== 768) throw new Error("Unexpected embedding response");
  const norm = Math.hypot(...values);
  return values.map((v) => v / norm);
}

async function main() {
  const supabase = DRY_RUN ? null : createClient(SUPABASE_URL!, SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const dir = path.join(process.cwd(), "data", "policy");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const parsed = parsePolicy(await readFile(path.join(dir, file), "utf8"));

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
    for (const c of chunks) console.log(`  ${String(c.words).padStart(4)} words  ${c.title}: ${c.content.slice(0, 70).replace(/\s+/g, " ")}…`);
    if (!supabase) continue;

    const rows = [];
    for (const chunk of chunks) {
      const embedding = await embed(chunkEmbeddingText(parsed.docTitle ?? file, chunk), "RETRIEVAL_DOCUMENT");
      rows.push({ source: file, title: chunk.title, content: chunk.content, embedding: JSON.stringify(embedding) });
    }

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
