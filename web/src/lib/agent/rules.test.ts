import assert from "node:assert/strict";
import { test } from "node:test";
import {
  banglaShare,
  checkQuestion,
  enforceCitations,
  idsFromToolResults,
  isMalformedToolCall,
  isRateLimit,
  MIN_BANGLA_SHARE,
  plainAnswer,
  QUESTION_MAX,
  replyLanguage,
  retryDelayMs,
  shouldTryNextKey,
  toBanglaAnswer,
  toolsUsed,
} from "./rules";

test("retryDelayMs reads Groq's retry-after header, else the wait in the message", () => {
  assert.equal(retryDelayMs(Object.assign(new Error("Rate limit"), { responseHeaders: { "retry-after": "3" } })), 3000);
  assert.equal(retryDelayMs(new Error("Rate limit reached ... Please try again in 1.2225s. Need more tokens?")), 1223);
  assert.equal(retryDelayMs(new Error("Please try again in 1m30.5s.")), 90500);
  assert.equal(retryDelayMs(new Error("Service unavailable")), undefined);
});

test("shouldTryNextKey: rate limits, server errors and failed connections move to the next key", () => {
  assert.equal(shouldTryNextKey(Object.assign(new Error("Too Many Requests"), { statusCode: 429 })), true);
  assert.equal(shouldTryNextKey(Object.assign(new Error("Service unavailable"), { statusCode: 503 })), true);
  assert.equal(shouldTryNextKey(Object.assign(new Error("Cannot connect to API"), { isRetryable: true })), true);
  assert.equal(shouldTryNextKey(Object.assign(new Error("Invalid API key"), { statusCode: 401, isRetryable: false })), false);
  assert.equal(shouldTryNextKey(new Error("Tool call validation failed")), false);
});

test("checkQuestion trims, collapses spaces and enforces the length limits", () => {
  assert.deepEqual(checkQuestion("  Which   repairs are late? "), { ok: true, question: "Which repairs are late?" });
  assert.deepEqual(checkQuestion("   "), { ok: false, error: "empty" });
  assert.deepEqual(checkQuestion(undefined), { ok: false, error: "empty" });
  assert.deepEqual(checkQuestion("hi"), { ok: false, error: "too_short" });
  assert.deepEqual(checkQuestion("x".repeat(QUESTION_MAX + 1)), { ok: false, error: "too_long" });
  assert.equal(checkQuestion("কোন মেরামত দেরিতে?").ok, true, "Bangla questions are accepted");
});

test("toolsUsed lists each tool once, in first-use order, across steps", () => {
  const steps = [
    { toolCalls: [{ payload: { toolName: "list_overdue_repairs" } }, { payload: { toolName: "get_issue_timeline" } }] },
    { toolCalls: [{ payload: { toolName: "get_issue_timeline" } }] },
    { toolCalls: [] },
    {},
  ];
  assert.deepEqual(toolsUsed(steps), ["list_overdue_repairs", "get_issue_timeline"]);
  assert.deepEqual(toolsUsed([]), []);
});

test("replyLanguage follows the question's script", () => {
  assert.equal(replyLanguage("Which repairs are late?"), "en");
  assert.equal(replyLanguage("কোন মেরামত দেরিতে?"), "bn");
  assert.equal(replyLanguage("#CT-16 এর অবস্থা কী?"), "bn", "an issue ID does not make it English");
  assert.equal(replyLanguage("Is #CT-16 late? দেরি?"), "en");
});

test("plainAnswer removes Markdown and odd citation brackets but keeps lists", () => {
  assert.equal(plainAnswer("**#CT-16** – late\n- WO-17 【Severity bands】\n\n\n## Note\ndone  "), "#CT-16 – late\n- WO-17 (Severity bands)\n\nNote\ndone");
});

test("plainAnswer drops made-up issue labels and keeps real ones", () => {
  assert.equal(plainAnswer("- Contractor A: on-time rate 0 (#CT‑none)"), "- Contractor A: on-time rate 0");
  assert.equal(plainAnswer("Within 7 days [#CT‑policy Severity bands]."), "Within 7 days.");
  assert.equal(plainAnswer("See #CT-16 and (#CT-3)."), "See #CT-16 and (#CT-3).");
});

test("isMalformedToolCall recognises Groq's tool-argument rejections only", () => {
  assert.equal(isMalformedToolCall(new Error("Tool call validation failed: parameters for tool list_issues did not match schema: errors: [missing properties: 'offset']")), true);
  assert.equal(isMalformedToolCall(new Error('{"code":"tool_use_failed"}')), true);
  assert.equal(isMalformedToolCall(new Error("Rate limit reached for model openai/gpt-oss-120b")), false);
  assert.equal(isMalformedToolCall(new Error("The tool could not complete this request")), false);
});

test("isRateLimit recognises 429s and quota messages only", () => {
  assert.equal(isRateLimit(Object.assign(new Error("Too Many Requests"), { statusCode: 429 })), true);
  assert.equal(isRateLimit(new Error("Rate limit reached for model openai/gpt-oss-120b")), true);
  assert.equal(isRateLimit(new Error("Invalid tool arguments")), false);
});

test("idsFromToolResults collects only issue and work-order numbers the tools returned", () => {
  const ids = idsFromToolResults([
    { toolResults: [{ payload: { toolName: "list_issues", result: { issues: [{ id: 16, status: "assigned" }, { id: 18 }] } } }] },
    { toolResults: [{ payload: { toolName: "get_issue_timeline", result: { issue_id: 3, events: [{ id: 240, kind: "reported" }] } } }] },
    { toolResults: [{ payload: { toolName: "list_overdue_repairs", result: { repairs: [{ work_order_id: 17, issue_id: 16 }] } } }] },
  ]);
  assert.deepEqual([...ids.issues].sort((a, b) => a - b), [3, 16, 18]);
  assert.deepEqual([...ids.workOrders], [17]);
  assert.equal(ids.issues.has(240), false); // an audit event number is not an issue
});

test("enforceCitations drops lines and sentences that cite numbers the tools did not return", () => {
  const allowed = { issues: new Set([16]), workOrders: new Set([17]) };
  const list = "Late repairs:\n- #CT-16 (WO-17) is 26 hours late.\n- #CT-99 is also late.";
  assert.deepEqual(enforceCitations(list, allowed), { answer: "Late repairs:\n- #CT-16 (WO-17) is 26 hours late.", removed: ["#CT-99"] });
  const prose = "#CT-16 is assigned. WO-55 was approved yesterday. Nothing else is late.";
  assert.deepEqual(enforceCitations(prose, allowed), { answer: "#CT-16 is assigned. Nothing else is late.", removed: ["WO-55"] });
  // Bangla digits are read too.
  assert.deepEqual(enforceCitations("- #CT-১৬ দেরিতে।\n- #CT-৯৯ দেরিতে।", allowed).removed, ["#CT-99"]);
  // When nothing verifiable is left, the caller shows UNVERIFIED_ANSWER.
  assert.equal(enforceCitations("- #CT-99 is late.", allowed).answer, "");
});

test("toBanglaAnswer translates statuses and digits but keeps record IDs", () => {
  assert.equal(toBanglaAnswer("#CT-16 assigned, 26 ঘণ্টা দেরি (WO-17)"), "#CT-16 দায়িত্ব দেওয়া হয়েছে, ২৬ ঘণ্টা দেরি (WO-17)");
  assert.equal(toBanglaAnswer("অবস্থা: in_progress, সময়মতো 50%"), "অবস্থা: কাজ চলছে, সময়মতো ৫০%");
  assert.equal(toBanglaAnswer("(কোনো on‑time কাজ নেই) [status: valid]"), "(কোনো সময়মতো কাজ নেই) [অবস্থা: অক্ষত]");
});

test("banglaShare ignores IDs, so a Bangla answer with names passes and an English one does not", () => {
  assert.ok(banglaShare("#CT-16 Road 16-এ গর্তটি এখনো মেরামত হয়নি, সময়সীমা পেরিয়ে গেছে।") >= MIN_BANGLA_SHARE);
  assert.ok(banglaShare("#CT-16 on Road 16 is still not repaired and is overdue.") < MIN_BANGLA_SHARE);
});
