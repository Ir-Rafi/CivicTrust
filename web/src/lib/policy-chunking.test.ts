import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  adjacentSimilarities,
  chunkEmbeddingText,
  chunkPolicy,
  cleanContext,
  CONTEXT_MAX_WORDS,
  contextPrompt,
  cosineSimilarity,
  parsePolicy,
  percentile,
  wordCount,
  type ParsedPolicy,
} from "./policy-chunking";

const words = (n: number, w = "word") => Array.from({ length: n }, () => w).join(" ");
const TOPIC_A = [1, 0, 0];
const TOPIC_A2 = [0.95, 0.31, 0];
const TOPIC_B = [0, 0, 1];

test("parsePolicy keeps sections, ignores the preamble and attaches headings and introductions", () => {
  const parsed = parsePolicy(
    [
      "# Pilot Policy",
      "",
      "Preamble that is not a section.",
      "",
      "## Deadlines",
      "",
      "### Phases",
      "",
      "Phase text.",
      "",
      "Checks pass when:",
      "",
      "- one",
      "- two",
      "",
      "## Empty",
      "",
      "## Privacy",
      "Photos stay private.",
    ].join("\r\n"),
  );
  assert.equal(parsed.docTitle, "Pilot Policy");
  assert.deepEqual(parsed.sections, [
    { heading: "Deadlines", blocks: ["### Phases\n\nPhase text.", "Checks pass when:\n\n- one\n- two"] },
    { heading: "Privacy", blocks: ["Photos stay private."] },
  ]);
});

test("cosine similarity and percentile", () => {
  assert.equal(cosineSimilarity([1, 0], [2, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 3]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 0]), 0);
  assert.throws(() => cosineSimilarity([1], [1, 0]));
  assert.equal(percentile([], 25), null);
  assert.equal(percentile([4, 1, 3, 2], 0), 1);
  assert.equal(percentile([4, 1, 3, 2], 100), 4);
  assert.equal(percentile([1, 2, 3, 4, 5], 25), 2);
  assert.equal(percentile([1, 2], 50), 1.5);
});

test("a topic shift inside a section starts a new chunk with the same citation title", () => {
  const parsed: ParsedPolicy = {
    docTitle: "Policy",
    sections: [{ heading: "Severity bands and repair deadlines", blocks: [words(60, "phase"), words(60, "phase"), words(60, "band")] }],
  };
  const chunks = chunkPolicy(parsed, [[TOPIC_A, TOPIC_A2, TOPIC_B]], { minWords: 40, maxWords: 500, breakpointPercentile: 50 });
  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks.map((c) => c.words), [120, 60]);
  assert.ok(chunks.every((c) => c.title === "Severity bands and repair deadlines"));
  assert.ok(chunks[1].content.startsWith("band"));
});

test("similar blocks stay together until the size limit", () => {
  const parsed: ParsedPolicy = { docTitle: null, sections: [{ heading: "S", blocks: [words(50), words(50), words(50)] }] };
  const same = [[TOPIC_A, TOPIC_A, TOPIC_A]];
  assert.equal(chunkPolicy(parsed, same, { minWords: 10, maxWords: 500, breakpointPercentile: 25 }).length, 1);
  assert.deepEqual(
    chunkPolicy(parsed, same, { minWords: 10, maxWords: 120, breakpointPercentile: 25 }).map((c) => c.words),
    [100, 50],
  );
});

test("a chunk below minWords absorbs the next block even across a topic shift", () => {
  const parsed: ParsedPolicy = {
    docTitle: null,
    sections: [
      { heading: "Short start", blocks: [words(10), words(50)] },
      { heading: "Same topic", blocks: [words(50), words(50)] },
    ],
  };
  // Breakpoint = highest similarity (1), so the 0-similarity pair in "Short start" is a topic shift.
  const chunks = chunkPolicy(parsed, [[TOPIC_A, TOPIC_B], [TOPIC_A, TOPIC_A]], { minWords: 40, maxWords: 55, breakpointPercentile: 100 });
  assert.deepEqual(
    chunks.map((c) => [c.title, c.words]),
    [
      ["Short start", 60],
      ["Same topic", 50],
      ["Same topic", 50],
    ],
  );
});

test("sections are hard boundaries", () => {
  const parsed: ParsedPolicy = {
    docTitle: null,
    sections: [
      { heading: "Duplicate reports", blocks: [words(5)] },
      { heading: "Privacy", blocks: [words(5)] },
    ],
  };
  const chunks = chunkPolicy(parsed, [[TOPIC_A], [TOPIC_A]]);
  assert.deepEqual(chunks.map((c) => c.title), ["Duplicate reports", "Privacy"]);
  assert.deepEqual(adjacentSimilarities([[TOPIC_A], [TOPIC_A]]), [[], []]);
});

test("chunkPolicy rejects missing embeddings and bad options", () => {
  const parsed: ParsedPolicy = { docTitle: null, sections: [{ heading: "S", blocks: ["a", "b"] }] };
  assert.throws(() => chunkPolicy(parsed, [[TOPIC_A]]), /one embedding per block/);
  assert.throws(() => chunkPolicy(parsed, [[TOPIC_A, TOPIC_A]], { minWords: 50, maxWords: 10, breakpointPercentile: 25 }));
});

test("embedding text carries the document and section context", () => {
  const chunk = { title: "Privacy", content: "Photos stay private.", words: 3 };
  assert.equal(chunkEmbeddingText("Pilot Policy", chunk), "Pilot Policy — Privacy\n\nPhotos stay private.");
  assert.equal(chunkEmbeddingText(null, chunk), "Privacy\n\nPhotos stay private.");
  assert.equal(
    chunkEmbeddingText("Pilot Policy", chunk, "Who may see report photos."),
    "Pilot Policy — Privacy\n\nWho may see report photos.\n\nPhotos stay private.",
  );
  assert.equal(chunkEmbeddingText(null, chunk, ""), "Privacy\n\nPhotos stay private.");
});

test("context prompt holds the whole document and the chunk with its section", () => {
  const prompt = contextPrompt("# Policy\n\n## Privacy\nPhotos stay private.\n", { title: "Privacy", content: "Photos stay private.", words: 3 });
  assert.ok(prompt.startsWith("<document>\n# Policy"));
  assert.ok(prompt.includes("<chunk>\nSection: Privacy\nPhotos stay private.\n</chunk>"));
  assert.match(prompt, /at most 50 words/);
});

test("cleanContext strips labels, quotes and reasoning, and rejects unusable answers", () => {
  assert.equal(cleanContext('  Context: "Explains who sees photos."  '), "Explains who sees photos.");
  assert.equal(cleanContext("**Succinct context:** Covers\n\noverdue   jobs."), "Covers overdue jobs.");
  assert.equal(cleanContext("<think>plan</think>Covers duplicates."), "Covers duplicates.");
  assert.equal(cleanContext("Officer‑defined phases‐plans — deadlines."), "Officer-defined phases-plans — deadlines.");
  assert.throws(() => cleanContext("  "), /empty/);
  assert.throws(() => cleanContext("<think>only reasoning</think>"), /empty/);
  assert.throws(() => cleanContext(words(CONTEXT_MAX_WORDS + 1)), /too long/);
  assert.equal(wordCount(cleanContext(words(CONTEXT_MAX_WORDS))), CONTEXT_MAX_WORDS);
});

test("the pilot policy parses into blocks that cover every section", () => {
  const md = readFileSync(path.join(process.cwd(), "data", "policy", "pilot-sla-policy.md"), "utf8");
  const parsed = parsePolicy(md);
  assert.equal(parsed.sections.length, (md.match(/^## /gm) ?? []).length);
  const first = parsed.sections.find((s) => s.heading === "Severity bands and repair deadlines");
  assert.ok(first && first.blocks.length > 1, "the deadlines section has several blocks to split by topic");
  assert.ok(first.blocks.some((b) => b.startsWith("Every issue gets a severity score") && b.includes("- Critical")));
  // No words are lost: the blocks hold all of each section's text.
  const sectionWords = md
    .split(/^## /m)
    .slice(1)
    .reduce((n, raw) => n + wordCount(raw.split("\n").slice(1).join("\n")), 0);
  assert.equal(parsed.sections.reduce((n, s) => n + s.blocks.reduce((m, b) => m + wordCount(b), 0), 0), sectionWords);
});
