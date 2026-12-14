import assert from "node:assert/strict";
import { test } from "node:test";
import { DEMO_SPOTS, isDemoSpot } from "./demo-spots";

test("every listed demo spot is accepted, including after a round trip through form text", () => {
  for (const spot of DEMO_SPOTS) {
    assert.equal(isDemoSpot(spot.lat, spot.lng), true);
    assert.equal(isDemoSpot(Number(String(spot.lat)), Number(String(spot.lng))), true);
  }
});

test("a demo report elsewhere is refused, even a few metres away", () => {
  const [spot] = DEMO_SPOTS;
  assert.equal(isDemoSpot(spot.lat + 0.0001, spot.lng), false);
  assert.equal(isDemoSpot(spot.lat, spot.lng - 0.0001), false);
  assert.equal(isDemoSpot(0, 0), false);
  assert.equal(isDemoSpot(Number.NaN, spot.lng), false);
});
