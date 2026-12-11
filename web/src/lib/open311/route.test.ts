import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Next.js answers a method a route does not export with its own 405 that carries no headers,
// so the read-only rejection must be produced by the handler. These tests check the route
// module exports the methods, because a missing export silently loses the Allow header.

const routePath = fileURLToPath(new URL("../../app/api/open311/v2/[...path]/route.ts", import.meta.url));

async function routeSource(): Promise<string> {
  return readFile(routePath, "utf8");
}

test("the route exports every method the handler rejects", async () => {
  const source = await routeSource();
  const exported = source.match(/export\s*\{([^}]*)\}/)?.[1] ?? "";
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
    assert.match(exported, new RegExp(`\\b${method}\\b`), `${method} is not exported`);
  }
});

