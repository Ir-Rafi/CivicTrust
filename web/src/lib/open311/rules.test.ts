import assert from "node:assert/strict";
import { test } from "node:test";
import { ISSUE_TYPES } from "@/lib/ai/schemas";
import {
  cellCentre,
  geoReportStatusFor,
  issueStatusesForGeoReport,
  OPEN311_SERVICE_CODES,
  open311Xml,
  parseRequestParams,
  parseServiceRequestId,
  parseServiceRequestIds,
  publicAddress,
  requestDescription,
  requestPayload,
  serviceAttributes,
  serviceCodeFor,
  serviceDefinition,
  serviceSummary,
  serviceNotice,
  serviceRequestId,
  severityBand,
  SERVICE_CATALOG,
} from "@/lib/open311/rules";
import { DENSITY_CELL_DEG } from "@/lib/public-density";
import type { Open311Place } from "@/lib/open311/rules";

test("the service codes are the project's own issue types", () => {
  assert.deepEqual([...OPEN311_SERVICE_CODES], [...ISSUE_TYPES]);
  assert.deepEqual(Object.keys(SERVICE_CATALOG).sort(), [...ISSUE_TYPES].sort());
});

test("the service list follows the standard field set with opt-in Bangla extensions", () => {
  for (const code of OPEN311_SERVICE_CODES) {
    const service = serviceSummary(code, false);
    assert.deepEqual(Object.keys(service).sort(), [
      "description", "group", "keywords", "metadata", "service_code", "service_name", "type",
    ]);
    assert.equal(service.metadata, true);
    assert.equal(service.type, "realtime");
    assert.match(service.keywords, /,/);
    assert.ok("extensions" in serviceSummary(code, true));
  }
});

test("a service definition exposes the exact attribute fields and ordered value lists", () => {
  const definition = serviceDefinition("pothole");
  assert.deepEqual(Object.keys(definition).sort(), ["attributes", "service_code"]);
  for (const [index, attribute] of definition.attributes.entries()) {
    assert.deepEqual(Object.keys(attribute).sort(), [
      "code", "datatype", "datatype_description", "description", "order", "required", "values", "variable",
    ]);
    assert.equal(attribute.variable, false);
    assert.equal(attribute.required, false);
    assert.equal(attribute.order, index + 1);
    if (attribute.code === "severity_band" || attribute.code === "severity_visual") {
      assert.equal(attribute.datatype, "singlevaluelist");
      assert.ok(attribute.values.length > 0);
      assert.deepEqual(Object.keys(attribute.values[0]).sort(), ["key", "name"]);
    } else {
      assert.deepEqual(attribute.values, []);
    }
  }
});

test("an unknown issue type has no service code", () => {
  assert.equal(serviceCodeFor("rubble"), null);
  assert.equal(serviceCodeFor(""), null);
  assert.equal(serviceCodeFor("pothole"), "pothole");
});

test("every internal status has the correct public status and filter mapping", () => {
  for (const status of ["reported", "verified", "assigned", "in_progress", "disputed"] as const) {
    assert.equal(geoReportStatusFor(status)?.status, "open", status);
    assert.equal(geoReportStatusFor(status)?.detailedStatus, status);
    assert.ok(issueStatusesForGeoReport("open").includes(status));
  }
  for (const status of ["fixed", "confirmed"] as const) {
    assert.equal(geoReportStatusFor(status)?.status, "closed", status);
    assert.ok(issueStatusesForGeoReport("closed").includes(status));
  }
  assert.equal(geoReportStatusFor("rejected"), null);
  assert.match(geoReportStatusFor("disputed")?.notes ?? "", /disputed/i);
});

test("service request ids are CT- prefixed and round-trip", () => {
  assert.equal(serviceRequestId(16), "CT-16");
  assert.equal(parseServiceRequestId("CT-16"), 16);
  assert.equal(parseServiceRequestId("CT-0"), null);
  assert.equal(parseServiceRequestId("16"), null);
  assert.equal(parseServiceRequestId("CT-abc"), null);
  assert.equal(parseServiceRequestId(""), null);
});

test("severity bands follow the pilot service policy", () => {
  assert.equal(severityBand(1), "low");
  assert.equal(severityBand(2), "low");
  assert.equal(severityBand(3), "medium");
  assert.equal(severityBand(4), "medium");
  assert.equal(severityBand(5), "high");
  assert.equal(severityBand(7), "high");
  assert.equal(severityBand(8), "critical");
  assert.equal(severityBand(10), "critical");
});

test("coordinates are the grid cell centre, never the issue's own point", () => {
  const lat = 23.7461234;
  const lng = 90.3745678;
  const centre = cellCentre(lat, lng);
  assert.notEqual(centre.lat, lat);
  assert.notEqual(centre.lng, lng);
  // The centre sits inside the same cell the point belongs to.
  assert.equal(Math.floor(centre.lat / DENSITY_CELL_DEG), Math.floor(lat / DENSITY_CELL_DEG));
  assert.equal(Math.floor(centre.lng / DENSITY_CELL_DEG), Math.floor(lng / DENSITY_CELL_DEG));
});

test("the same point always maps to the same cell, and nearby points share it", () => {
  const a = cellCentre(23.74612, 90.37456);
  const b = cellCentre(23.74612, 90.37456);
  assert.deepEqual(a, b);
  const nearby = cellCentre(23.74612 + DENSITY_CELL_DEG * 0.1, 90.37456);
  assert.deepEqual(nearby, a);
});

test("points in different cells map to different centres", () => {
  const one = cellCentre(23.74612, 90.37456);
  const two = cellCentre(23.74612 + DENSITY_CELL_DEG, 90.37456);
  assert.notDeepEqual(one, two);
});

test("the address names the road, area and nearest landmark and no coordinates", () => {
  const place: Open311Place = {
    road: "Road 16",
    area: { en: "Dhanmondi", bn: "ধানমন্ডি" },
    landmark: { kind: "school", name: "Dhanmondi Model School", distance_m: 120 },
  };
  const address = publicAddress(place);
  assert.match(address, /Road 16/);
  assert.match(address, /Dhanmondi/);
  assert.match(address, /Dhanmondi Model School/);
  assert.doesNotMatch(address, /-?\d+\.\d{4,}/);
});

test("attributes expose the severity score and band", () => {
  const attributes = serviceAttributes({
    severity: 8,
    visual_class: "severe",
    report_count: 3,
    ai_reason_en: "Deep pothole with standing water.",
    ai_reason_bn: "গভীর গর্ত।",
    ai_confidence: 0.82,
  });
  const byId = Object.fromEntries(attributes.map((a) => [a.attribute_id, a]));
  assert.equal(byId.severity?.value, "8");
  assert.equal(byId.severity?.datatype, "number");
  assert.equal(byId.severity_band?.value, "critical");
  assert.equal(byId.severity_visual?.value, "severe");
  assert.equal(byId.report_count?.value, "3");
  assert.equal(byId.ai_reason_en?.value, "Deep pothole with standing water.");
  assert.equal(byId.ai_confidence?.value, "0.82");
});

test("attributes never carry the severity breakdown or the location context", () => {
  const attributes = serviceAttributes({
    severity: 8,
    visual_class: "severe",
    report_count: 3,
    ai_reason_en: null,
    ai_reason_bn: null,
    ai_confidence: null,
  });
  const serialised = JSON.stringify(attributes);
  for (const forbidden of ["context", "nearest_school", "nearest_hospital", "distance_m", "detail", "analysis", "observations"]) {
    assert.ok(!serialised.includes(forbidden), forbidden);
  }
});

test("a missing AI reason is left out rather than sent as null", () => {
  const attributes = serviceAttributes({
    severity: 5,
    visual_class: "moderate",
    report_count: 1,
    ai_reason_en: null,
    ai_reason_bn: null,
    ai_confidence: null,
  });
  const ids = attributes.map((a) => a.attribute_id);
  assert.ok(!ids.includes("ai_reason_en"));
  assert.ok(!ids.includes("ai_reason_bn"));
  assert.ok(!ids.includes("ai_confidence"));
});

test("the service notice names the request and links to the app", () => {
  const notice = serviceNotice(16, "https://civictrust.example/");
  assert.match(notice, /CT-16/);
  assert.match(notice, /https:\/\/civictrust\.example\/citizen\/issues\/16/);
});

test("an id filter that matches nothing is an empty list, not an absent filter", () => {
  // A filter naming only unusable ids must match no request. Treating it as "no filter"
  // would return every published request to a client that asked for one specific one.
  assert.deepEqual(parseServiceRequestIds("nonsense"), []);
  assert.deepEqual(parseServiceRequestIds("CT-abc,CT-0"), []);
  assert.deepEqual(parseServiceRequestIds("CT-16,nonsense"), [16]);
  assert.deepEqual(parseServiceRequestIds("CT-16,CT-20"), [16, 20]);
  // No filter at all is undefined, which is different from an empty match.
  assert.equal(parseServiceRequestIds(null), undefined);
  assert.equal(parseServiceRequestIds(undefined), undefined);
});

test("list requests default to the last 90 days with a 1000-row ceiling", () => {
  const { params, problems } = parseRequestParams(new URLSearchParams(), Date.parse("2026-12-11T12:00:00Z"));
  assert.deepEqual(problems, []);
  assert.deepEqual([params.startDate, params.endDate, params.limit, params.offset],
    ["2026-09-12T12:00:00.000Z", "2026-12-11T12:00:00.000Z", 1000, 0]);
  for (const input of [
    { start_date: "2026-01-01", end_date: "2026-04-02" },
    { start_date: "2026-02-01", end_date: "2026-01-01" },
  ]) {
    assert.ok(parseRequestParams(new URLSearchParams(input)).problems.some((p) => p.parameter === "end_date"));
  }
});

test("explicit IDs override filters and are deduplicated", () => {
  const { params, problems } = parseRequestParams(new URLSearchParams({
    service_request_id: "CT-16,CT-16,CT-42", limit: "1", offset: "9", status: "closed", service_code: "rubble", start_date: "invalid",
  }));
  assert.deepEqual(problems, []);
  assert.deepEqual(params, { issueIds: [16, 42], limit: 1000, offset: 0 });
});

test("dates, statuses and paging are validated before querying", () => {
  const result = parseRequestParams(new URLSearchParams({
    limit: "1001", offset: "-1", start_date: "2026-02-30", status: "in_progress", service_code: "rubble",
  }));
  assert.deepEqual(result.problems.map((p) => p.parameter).sort(), ["limit", "offset", "service_code", "start_date", "status"]);
  const valid = parseRequestParams(new URLSearchParams({
    limit: "10", offset: "5", status: "open,closed", service_code: "pothole", start_date: "2026-01-01", end_date: "2026-03-31",
  }));
  assert.deepEqual(valid.problems, []);
  assert.deepEqual(valid.params.statuses, ["open", "closed"]);
  assert.equal(valid.params.startDate, "2026-01-01T00:00:00.000Z");
  assert.equal(valid.params.endDate, "2026-03-31T23:59:59.999Z");
});

test("published request fields are allowlisted and extras require opt-in", () => {
  const input = {
    id: 16, status: "assigned", serviceCode: "pothole", severity: 7, visual_class: "moderate",
    place: { road: "Road 16", area: null, landmark: null }, report_count: 1,
    ai_reason_en: null, ai_reason_bn: null, ai_confidence: null,
    created_at: "2026-12-11T00:00:00Z", updated_at: "2026-12-11T00:00:00Z", deadline: "2026-12-12T00:00:00Z",
    coordinates: cellCentre(23.7461234, 90.3745678), mediaUrl: null, ward: null,
    location_lat: 23.7461234, location_lng: 90.3745678, photo_path: "reports/private.jpg",
    reporter_user_id: "private-id", reporter_name: "private-name", severity_components: { private: true },
  } as const;
  const plain = requestPayload(input, "https://example.com");
  assert.ok(plain);
  assert.deepEqual(Object.keys(plain).sort(), [
    "address", "address_id", "agency_responsible", "description", "expected_datetime", "lat", "long",
    "media_url", "requested_datetime", "service_code", "service_name", "service_notice", "service_request_id",
    "status", "status_notes", "updated_datetime", "zipcode",
  ].sort());
  assert.equal(plain.expected_datetime, input.deadline);
  assert.ok(plain.lat === null || String(plain.lat).split(".")[1]?.length <= 3);
  const extended = requestPayload({ ...input, timeline: [] }, "https://example.com");
  assert.equal(extended?.extensions?.detailed_status, "assigned");
  assert.ok(extended?.extensions?.attributes.some((attribute) => attribute.attribute_id === "severity"));
  assert.doesNotMatch(JSON.stringify(extended), /23\.7461234|90\.3745678|photo_path|private-id|private-name|severity_components/);
});

test("XML escapes reserved characters and preserves Bangla", () => {
  const xml = open311Xml("errors", [{ code: 400, description: `বাংলা & < > " '` }]);
  assert.equal(xml, '<?xml version="1.0" encoding="utf-8"?><errors><error><code>400</code><description>বাংলা &amp; &lt; &gt; &quot; &apos;</description></error></errors>');
});

test("the request description is built from public facts only", () => {
  const place: Open311Place = {
    road: "Road 16",
    area: { en: "Dhanmondi", bn: null },
    landmark: null,
  };
  const description = requestDescription({
    serviceName: "Pothole",
    place,
    aiReasonEn: "Deep pothole with standing water.",
  });
  assert.match(description, /Pothole/);
  assert.match(description, /Road 16/);
  assert.match(description, /Deep pothole with standing water\./);
});
