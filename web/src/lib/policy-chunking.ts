/**
 * Semantic chunking for the policy knowledge base (scripts/embed-policy.ts).
 *
 * 1. Structure: each "## " section is a hard boundary and gives every chunk its citation title.
 * 2. Blocks: a section splits into paragraphs, lists and tables. A "###" heading and a sentence
 *    ending in ":" stay with the block that follows them.
 * 3. Semantics: adjacent blocks are embedded and compared. A chunk ends where the similarity drops
 *    below the document's breakpoint (a low percentile of all adjacent similarities), so each chunk
 *    holds one topic and chunk sizes vary with the text.
 * 4. Size: a chunk ends before it would pass maxWords, but never before it has minWords
 *    (minWords wins, so a chunk passes maxWords only when its first blocks are short and the next is long).
 *
 * Pure functions: the embeddings are passed in, so the rules are unit-tested without an API.
 */

export type PolicySection = { heading: string; blocks: string[] };
export type ParsedPolicy = { docTitle: string | null; sections: PolicySection[] };
export type PolicyChunk = { title: string; content: string; words: number };

export type ChunkOptions = {
  /** A chunk below this many words always takes the next block (if the section has one). */
  minWords: number;
  /** A chunk that has minWords ends before it would pass this many words. */
  maxWords: number;
  /** Adjacent-similarity percentile (0–100) used as the document's breakpoint. */
  breakpointPercentile: number;
};

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { minWords: 40, maxWords: 220, breakpointPercentile: 25 };

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Splits markdown into "## " sections and each section into blocks. Text before the first "## " is ignored. */
export function parsePolicy(markdown: string): ParsedPolicy {
  const text = markdown.replace(/\r\n?/g, "\n");
  const docTitle = text.match(/^# (.+)$/m)?.[1].trim() ?? null;
  const sections = text
    .split(/^## /m)
    .slice(1)
    .map((raw) => {
      const [heading, ...body] = raw.split("\n");
      return { heading: heading.trim(), blocks: splitBlocks(body.join("\n")) };
    })
    .filter((s) => s.heading && s.blocks.length > 0);
  return { docTitle, sections };
}

function splitBlocks(body: string): string[] {
  const parts = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const blocks: string[] = [];
  let carry = "";
  for (const part of parts) {
    const joined = carry ? `${carry}\n\n${part}` : part;
    // A heading or an introduction ("…all of these pass:") belongs with what follows it.
    if (/^#{3,6} /.test(part) && !part.includes("\n")) carry = joined;
    else if (part.endsWith(":")) carry = joined;
    else {
      blocks.push(joined);
      carry = "";
    }
  }
  if (carry) blocks.push(carry);
  return blocks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) throw new Error("Vectors must have the same, non-zero length");
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/** Linear-interpolated percentile; null for an empty list. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const rank = (Math.min(Math.max(p, 0), 100) / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

/** Similarities between neighbouring blocks, per section. */
export function adjacentSimilarities(vectors: number[][][]): number[][] {
  return vectors.map((section) => section.slice(1).map((v, i) => cosineSimilarity(section[i], v)));
}

/**
 * Groups blocks into chunks. `vectors[s][b]` is the embedding of block b of section s.
 * Every chunk is titled with its section heading, so policy citations keep their wording.
 */
export function chunkPolicy(parsed: ParsedPolicy, vectors: number[][][], options: ChunkOptions = DEFAULT_CHUNK_OPTIONS): PolicyChunk[] {
  if (options.minWords > options.maxWords) throw new Error("minWords must not exceed maxWords");
  if (vectors.length !== parsed.sections.length || parsed.sections.some((s, i) => vectors[i]?.length !== s.blocks.length)) {
    throw new Error("Need one embedding per block");
  }
  const sims = adjacentSimilarities(vectors);
  const breakpoint = percentile(sims.flat(), options.breakpointPercentile);

  const chunks: PolicyChunk[] = [];
  parsed.sections.forEach((section, s) => {
    let current: string[] = [];
    let words = 0;
    const flush = () => {
      if (current.length) chunks.push({ title: section.heading, content: current.join("\n\n"), words });
      current = [];
      words = 0;
    };
    section.blocks.forEach((block, b) => {
      const blockWords = wordCount(block);
      if (current.length) {
        const topicShift = breakpoint !== null && sims[s][b - 1] < breakpoint;
        const tooLong = words + blockWords > options.maxWords;
        if (words >= options.minWords && (topicShift || tooLong)) flush();
      }
      current.push(block);
      words += blockWords;
    });
    flush();
  });
  return chunks;
}

/** The text embedded for retrieval: document and section context, then the chunk. */
export function chunkEmbeddingText(docTitle: string | null, chunk: PolicyChunk): string {
  return `${docTitle ? `${docTitle} — ` : ""}${chunk.title}\n\n${chunk.content}`;
}
