/** Runs only against mocked HTTP responses. Never contacts paid APIs or the database. */
import assert from "node:assert/strict";
import { askCivicTrust } from "../../src/lib/agent/assistant";
import { explainSeverity, openaiTextFetch } from "../../src/lib/ai/openai";
import { envStatus, modelNames } from "../../src/lib/env";

async function main() {
  const scenario = process.argv[2];
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  const modelSteps = new Map<string, number>();
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ url, body });
    if (url.includes("/rest/v1/rpc/verify_audit_chain")) return json([{ total: 3, first_broken_id: null }]);
    if (url.startsWith("https://api.openai.com/")) {
      assert.equal(body.model, "gpt-6-luna");
      assert.equal(body.reasoning_effort, "none");
      assert.equal(body.store, false);
      assert.equal(body.temperature, undefined);
      assert.equal(body.max_tokens, undefined);
      assert.ok(body.max_completion_tokens <= 600);
      if (scenario === "timeout") return new Promise<Response>((_resolve, reject) => {
        assert.ok(init?.signal);
        init.signal.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
      if (scenario === "fallback") return json({ error: { message: "Test quota exhausted", type: "insufficient_quota" } }, 429);
      if (scenario === "bad-key" || scenario === "paid-only-failure") return json({ error: { message: "Test invalid key" } }, 401);
      if (scenario === "malformed-explanation") return json({ choices: [{ message: { content: "{}" } }] });
      if (scenario === "explanation") {
        assert.equal(body.max_completion_tokens, 300);
        assert.equal(body.response_format.json_schema.strict, true);
        return json({ choices: [{ message: { content: JSON.stringify({ reason_en: "Minor road crack.", reason_bn: "রাস্তায় সামান্য ফাটল।" }) } }] });
      }
    } else if (!url.startsWith("https://api.groq.com/")) {
      throw new Error("Unexpected network request");
    }
    const provider = new URL(url).hostname;
    const step = modelSteps.get(provider) ?? 0;
    modelSteps.set(provider, step + 1);
    const tool = step === 0;
    const content = scenario === "citations" ? "Issue #CT-999999 is fixed."
      : scenario === "bangla-fallback" && url.startsWith("https://api.groq.com/") ? "৩টি রেকর্ডের অডিট চেইন ঠিক আছে।"
      : "The audit chain is valid across 3 records.";
    const toolCall = { id: "test-call-1", type: "function", function: { name: "verify_audit_chain", arguments: "{}" } };
    if (!body.stream) return json({ id: "test", object: "chat.completion", created: 1, model: body.model,
      choices: [{ index: 0, message: tool ? { role: "assistant", content: null, tool_calls: [toolCall] } : { role: "assistant", content }, finish_reason: tool ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } });
    const event = (delta: unknown, finish: string | null = null) => ({
      id: "test", object: "chat.completion.chunk", created: 1, model: body.model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    const pieces = [
      event({ role: "assistant", ...(tool ? { tool_calls: [{ index: 0, ...toolCall }] } : { content }) }),
      event({}, tool ? "tool_calls" : "stop"),
    ];
    return new Response(pieces.map(p => "data: " + JSON.stringify(p) + "\n\n").join("") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } });
  };

  if (scenario === "configuration") {
    delete process.env.OPENAI_API_KEY;
    assert.equal(envStatus().openai, false);
    assert.equal(modelNames().textProvider, "Groq");
    process.env.OPENAI_API_KEY = "dummy-openai-test-key-with-no-access";
    assert.equal(envStatus().openai, true);
    assert.equal(modelNames().text, "gpt-6-luna");
    return;
  }
  if (scenario === "cap") {
    await openaiTextFetch("https://api.openai.com/v1/chat/completions", { body: JSON.stringify({
      model: "gpt-6-luna", max_completion_tokens: 90000, reasoning_effort: "high", store: true, temperature: 1,
    }) });
    assert.equal(calls[0].body.max_completion_tokens, 600);
    return;
  }
  if (scenario === "explanation" || scenario === "malformed-explanation") {
    const run = () => explainSeverity({ issueType: "road_crack", observations: "Minor crack.", severity: { score: 2, raw: 2, components: [] } });
    if (scenario === "malformed-explanation") await assert.rejects(run);
    else assert.equal((await run()).reason_bn, "রাস্তায় সামান্য ফাটল।");
    assert.equal(calls.length, 1);
    return;
  }
  if (scenario === "paid-only-failure") {
    await assert.rejects(() => askCivicTrust("Check the audit chain."));
    assert.equal(calls.length, 1);
    return;
  }
  const result = await askCivicTrust(scenario === "bangla-fallback" ? "অডিট চেইন ঠিক আছে কি না দেখুন।" : "Check whether the audit chain is valid.");
  assert.ok(result.tools.includes("verify_audit_chain"));
  if (scenario === "citations") {
    assert.ok(result.removedIds.length > 0);
    assert.ok(!result.answer.includes("999999"));
  } else if (scenario === "bangla-fallback") assert.match(result.answer, /৩টি রেকর্ড/);
  else assert.match(result.answer, /3 records/);
  assert.equal(calls.filter(c => c.url.includes("/rest/")).length, scenario === "bangla-fallback" ? 2 : 1);
  const paid = calls.filter(c => c.url.startsWith("https://api.openai.com/"));
  if (scenario === "fallback" || scenario === "bad-key" || scenario === "timeout") {
    assert.equal(paid.length, 1, "Failed paid call must not retry");
    assert.equal(result.model, "openai/gpt-oss-120b");
  } else if (scenario === "bangla-fallback") {
    assert.equal(paid.length, 2);
    assert.equal(result.model, "openai/gpt-oss-120b");
  } else if (scenario === "groq-only") {
    assert.equal(paid.length, 0);
    assert.equal(result.model, "openai/gpt-oss-120b");
  } else {
    assert.equal(paid.length, 2, "One tool step and one final answer");
    assert.equal(result.model, "gpt-6-luna");
  }
}
// Keep mocked timeouts alive, since AbortSignal.timeout alone does not keep Node running.
const watchdog = setTimeout(() => { console.error("Integration check timed out"); process.exitCode = 1; }, 18000);
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => clearTimeout(watchdog));
