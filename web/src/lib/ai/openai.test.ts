import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

for (const scenario of ["configuration", "cap", "explanation", "malformed-explanation", "assistant", "fallback", "bad-key", "groq-only", "timeout", "citations", "bangla-fallback", "paid-only", "paid-only-failure"]) {
  test(`OpenAI text integration — ${scenario}`, { timeout: 25000 }, () => {
    const script = fileURLToPath(new URL("../../../scripts/test-fixtures/openai-text-check.ts", import.meta.url));
    const result = spawnSync(process.execPath, ["--import", "tsx", "--conditions=react-server", script, scenario], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      encoding: "utf8", timeout: 20000,
      env: { ...process.env,
        OPENAI_API_KEY: scenario === "groq-only" ? "" : "dummy-openai-test-key-with-no-access",
        OPENAI_TEXT_MODEL: "gpt-6-luna",
        GROQ_API_KEY: scenario.startsWith("paid-only") ? "" : "dummy-groq-test-key-with-no-access", GROQ_API_KEYS: "", GROQ_TEXT_MODEL: "openai/gpt-oss-120b",
        SUPABASE_URL: "https://dummy.invalid", SUPABASE_SECRET_KEY: "dummy-supabase-key-with-no-access",
      },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}
