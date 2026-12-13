import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanRewrite, fuseRankings, parseRewrite, REWRITE_MAX_WORDS, REWRITE_SYSTEM_PROMPT } from "./query-rewrite-rules";

test("cleanRewrite keeps a short English query and trims quotes and spaces", () => {
  assert.equal(cleanRewrite('  "repair deadline   severity 6 high"  '), "repair deadline severity 6 high");
  assert.equal(cleanRewrite("who can see report photos privacy"), "who can see report photos privacy");
});

test("cleanRewrite rejects empty, Bangla, non-text and overlong answers", () => {
  assert.equal(cleanRewrite(null), null);
  assert.equal(cleanRewrite("   "), null);
  assert.equal(cleanRewrite("মেরামতের সময়সীমা"), null);
  assert.equal(cleanRewrite("repair deadline গুরুত্ব ৬"), null, "mixed Bangla would miss keyword matches");
  assert.equal(cleanRewrite("48 / 7"), null);
  assert.equal(cleanRewrite(Array.from({ length: REWRITE_MAX_WORDS + 1 }, () => "word").join(" ")), null);
  assert.ok(cleanRewrite(Array.from({ length: REWRITE_MAX_WORDS }, () => "word").join(" ")));
});

test("parseRewrite reads the JSON answer and refuses anything else", () => {
  assert.equal(parseRewrite('{"query":"duplicate reports 25 metres merge"}'), "duplicate reports 25 metres merge");
  assert.equal(parseRewrite('{"query":""}'), null);
  assert.equal(parseRewrite('{"q":"x"}'), null);
  assert.equal(parseRewrite("repair deadline"), null);
  assert.equal(parseRewrite(undefined), null);
});

test("the prompt forbids adding facts or topics and asks for English keywords", () => {
  assert.match(REWRITE_SYSTEM_PROMPT, /Add no facts/);
  assert.match(REWRITE_SYSTEM_PROMPT, /Do not add topics/);
  assert.match(REWRITE_SYSTEM_PROMPT, /English search keywords/);
});

test("fuseRankings combines lists by rank, keeps the first list's order on ties, and limits", () => {
  const r = (id: number) => ({ id });
  // Same lists: unchanged order.
  assert.deepEqual(fuseRankings([[r(1), r(2), r(3)], [r(1), r(2), r(3)]], 3).map((x) => x.id), [1, 2, 3]);
  // An item ranked well in both beats one ranked first in only one list.
  assert.deepEqual(fuseRankings([[r(1), r(2), r(3)], [r(2), r(4), r(5)]], 3).map((x) => x.id), [2, 1, 4]);
  // A bad rewrite list cannot remove the original's top result from the top 2.
  assert.deepEqual(fuseRankings([[r(7), r(8)], [r(9), r(10)]], 2).map((x) => x.id), [7, 9]);
  assert.deepEqual(fuseRankings([[r(1)], []], 3).map((x) => x.id), [1]);
  assert.deepEqual(fuseRankings([], 3), []);
});
