import assert from "node:assert/strict";
import { test } from "node:test";
import { DUPLICATE_RADIUS_M, REPAIR_MAX_DISTANCE_M, googleMapsUrl, gpsQuality, insidePilot, isPilotAreaName, PILOT_BOUNDS, PILOT_CENTER } from "./geo";

test("GPS quality bands follow the repair tolerance and duplicate radius", () => {
  assert.equal(gpsQuality(5), "good");
  assert.equal(gpsQuality(REPAIR_MAX_DISTANCE_M), "good");
  assert.equal(gpsQuality(REPAIR_MAX_DISTANCE_M + 1), "fair");
  assert.equal(gpsQuality(DUPLICATE_RADIUS_M), "fair");
  assert.equal(gpsQuality(DUPLICATE_RADIUS_M + 1), "poor");
  assert.equal(gpsQuality(168), "poor");
});

test("Google Maps link carries the exact point", () => {
  assert.equal(googleMapsUrl(23.4800123, 91.1230456), "https://www.google.com/maps/search/?api=1&query=23.480012%2C91.123046");
});

test("pilot area check", () => {
  assert.equal(insidePilot(...PILOT_CENTER), true);
  assert.equal(insidePilot(PILOT_BOUNDS.south, PILOT_BOUNDS.west), true);
  assert.equal(insidePilot(23.48, 91.12), false); // Cumilla
  assert.equal(insidePilot(PILOT_BOUNDS.north + 0.001, PILOT_CENTER[1]), false);
});

test("Dhanmondi means the whole pilot area; smaller or other areas do not", () => {
  for (const name of ["Dhanmondi", " dhanmondi ", "Dhanmondi, Dhaka", "Dhanmondi area", "Dhanmondi Residential Area", "Dhanmondi R/A", "ধানমন্ডি", "ধানমণ্ডি", "ধানমন্ডিতে", "ধানমন্ডি এলাকা", "ধানমন্ডি, ঢাকা"]) {
    assert.equal(isPilotAreaName(name), true, name);
  }
  for (const name of ["", "Lalmatia", "West Dhanmondi", "Dhanmondi 27", "Dhaka", "লালমাটিয়া", "ঢাকা"]) {
    assert.equal(isPilotAreaName(name), false, name);
  }
});
