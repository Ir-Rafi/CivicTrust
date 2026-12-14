import assert from "node:assert/strict";
import { test } from "node:test";
import { safeLocalPath } from "./safe-path";

test("same-site paths are kept with their query and hash", () => {
  assert.equal(safeLocalPath("/public?view=gallery"), "/public?view=gallery");
  assert.equal(safeLocalPath("/officer?view=privacy#top"), "/officer?view=privacy#top");
  assert.equal(safeLocalPath("/"), "/");
});

test("anything that would leave the site falls back", () => {
  for (const value of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example", "evil.example", "javascript:alert(1)", ""]) {
    assert.equal(safeLocalPath(value), "/", value);
  }
});

test("missing or non-text values fall back", () => {
  assert.equal(safeLocalPath(null), "/");
  assert.equal(safeLocalPath(undefined, "/citizen"), "/citizen");
});
