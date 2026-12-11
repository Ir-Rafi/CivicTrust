import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpen311Handler, open311Configured, withholdCoordinates, OPEN311_MIN_TOKEN_LENGTH } from "./http";

const TOKEN = "test-only-open311-token-not-a-real-secret-123456789";
const URL = "http://localhost:3000/api/open311/v2/services.json";

function request(headers: Record<string, string> = {}, method = "GET") {
  return new Request(URL, { method, headers });
}

test("the Open311 API is disabled without a configured token", async () => {
  const handle = createOpen311Handler(async () => Response.json({ ok: true }), () => ({}));
  const res = await handle(request({ Authorization: `Bearer ${TOKEN}` }));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});

test("a token shorter than the minimum is treated as not configured", async () => {
  const handle = createOpen311Handler(async () => Response.json({ ok: true }), () => ({ token: "short" }));
  assert.equal((await handle(request({ Authorization: "Bearer short" }))).status, 503);
  assert.equal(open311Configured({ token: "short" }), false);
  assert.equal(open311Configured({ token: TOKEN }), true);
  assert.ok(TOKEN.length >= OPEN311_MIN_TOKEN_LENGTH);
});

test("a request without a bearer token is unauthorised", async () => {
  const handle = createOpen311Handler(async () => Response.json({ ok: true }), () => ({ token: TOKEN }));
  for (const Authorization of ["", "Bearer wrong", "Basic credentials", `Bearer ${TOKEN}extra`]) {
    const res = await handle(request({ Authorization }));
    assert.equal(res.status, 401, Authorization);
    assert.equal(res.headers.get("WWW-Authenticate"), 'Bearer realm="civictrust-open311"');
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
});

test("the correct bearer token is accepted", async () => {
  const handle = createOpen311Handler(async () => Response.json({ ok: true }), () => ({ token: TOKEN }));
  const res = await handle(request({ Authorization: `Bearer ${TOKEN}` }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});

test("the API is read-only", async () => {
  const handle = createOpen311Handler(async () => Response.json({ ok: true }), () => ({ token: TOKEN }));
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    const res = await handle(request({ Authorization: `Bearer ${TOKEN}` }, method));
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get("Allow"), "GET");
  }
});

test("a handler failure never exposes the underlying error", async () => {
  const handle = createOpen311Handler(
    async () => {
      throw new Error("relation public.issues does not exist");
    },
    () => ({ token: TOKEN }),
  );
  const res = await handle(request({ Authorization: `Bearer ${TOKEN}` }));
  assert.equal(res.status, 500);
  const text = await res.text();
  assert.equal(text.includes("public.issues"), false);
});

test("authenticated requests are rate limited per process", async () => {
  const handle = createOpen311Handler(async () => Response.json({ ok: true }), () => ({ token: TOKEN }));
  for (let i = 0; i < 60; i++) {
    assert.equal((await handle(request({ Authorization: `Bearer ${TOKEN}` }))).status, 200);
  }
  const res = await handle(request({ Authorization: `Bearer ${TOKEN}` }));
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "60");
});

test("coordinates are published by default and withheld on request", () => {
  assert.equal(withholdCoordinates({}), false);
  assert.equal(withholdCoordinates({ coordinates: "cell" }), false);
  assert.equal(withholdCoordinates({ coordinates: "omit" }), true);
});

test("errors have standard fields in both response formats", async () => {
  const handler = createOpen311Handler(async () => Response.json({}), () => ({ token: TOKEN }));
  const json = await handler(request());
  assert.deepEqual(await json.json(), [{ code: 401, description: "A valid Open311 bearer token is required." }]);
  const xml = await handler(new Request(URL.replace(".json", ".xml")));
  assert.equal(xml.status, 401);
  assert.equal(xml.headers.get("Content-Type"), "text/xml; charset=utf-8");
  assert.match(await xml.text(), /<errors><error><code>401<\/code><description>[^<]+<\/description><\/error><\/errors>/);
});
