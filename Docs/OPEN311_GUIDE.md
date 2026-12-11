# CivicTrust Open311 API

CivicTrust exposes the read operations of [GeoReport v2](https://github.com/open311/open311.github.io/blob/master/GeoReport/v2/index.md) under `/api/open311/v2`. City systems can read public issue details and repair progress in JSON or XML. Citizens create reports in CivicTrust, where a live photo is required for AI triage.

## Endpoints

| GET path | JSON response | XML root |
|---|---|---|
| `/discovery.json` | Discovery object with contact, token instructions, jurisdiction and endpoints | `discovery` |
| `/services.json` | Array of services | `services` with `service` items |
| `/services/{service_code}.json` | Service definition with its attributes | `service_definition` |
| `/requests.json` | Array of service requests, newest first | `service_requests` with `request` items |
| `/requests/{service_request_id}.json` | Array containing one service request | `service_requests` with one `request` item |

Replace `.json` with `.xml` for UTF-8 XML. For example, `/services/pothole.xml` returns the pothole service definition. The examples below show the JSON shapes. Angle-bracket placeholders stand for values from the deployment or selected record.

```text
GET /discovery.json                   → {"changeset":"<timestamp>","contact":"<site>","key_service":"<instructions>","jurisdiction":"Dhaka (pilot area: Dhanmondi)","read_only":true,"note":"<reporting instructions>","endpoints":[{"specification":"http://wiki.open311.org/GeoReport_v2","url":"<base URL>","changeset":"<timestamp>","type":"production","formats":["application/json","text/xml"]}]}
GET /services.json                    → [{"service_code":"pothole","service_name":"Pothole","description":"A pothole or sinkhole in a public road.","metadata":true,"type":"realtime","keywords":"pothole,hole,sinkhole,road damage,গর্ত,খাদা","group":"Roads"}, …]
GET /services/pothole.json            → {"service_code":"pothole","attributes":[{"variable":false,"code":"severity","datatype":"number","required":false,"datatype_description":"AI urgency score (1-10)","order":1,"description":"Live urgency score computed by CivicTrust's AI from the citizen's photo.","values":[]}, …]}
GET /requests.json                    → [<request>, …]
GET /requests/{id}.json               → [<request>]
```

A request has these fields:

```text
{
  "service_request_id": "<CT-issue ID>",
  "status": "<open or closed>",
  "status_notes": "<repair stage>",
  "service_name": "<service name>",
  "service_code": "<service code>",
  "description": "<public description>",
  "agency_responsible": "<ward or area>",
  "service_notice": "<tracking link and notice>",
  "requested_datetime": "<ISO 8601 timestamp>",
  "updated_datetime": "<ISO 8601 timestamp>",
  "expected_datetime": "<active work-order deadline or null>",
  "address": "<road, area and nearby landmark when known>",
  "address_id": null,
  "zipcode": null,
  "lat": <grid-cell latitude or null>,
  "long": <grid-cell longitude or null>,
  "media_url": <approved blurred photo link or null>
}
```

The six service codes are `pothole`, `road_crack`, `garbage`, `open_drain`, `waterlogging`, and `other`.

## Filters and extensions

- `service_request_id` accepts comma-separated IDs using the `CT-` prefix. When supplied, it takes precedence over status, service, dates, and pagination. `jurisdiction_id` is accepted for clients that send it. CivicTrust serves one jurisdiction.
- `status` accepts comma-separated `open` and `closed`. Reported, verified, assigned, in-progress, and disputed issues are open. Fixed and confirmed issues are closed. Rejected issues are excluded.
- `service_code` selects one of the six service types. `start_date` and `end_date` accept ISO 8601 dates or timestamps with a time zone. The default window is 90 days and the maximum span is 90 days. A date-only end includes that UTC calendar day.
- CivicTrust adds `limit` (1–1,000, default 1,000) and `offset` (default 0). Filtering occurs before pagination.
- `extensions=true` adds Bangla service labels to the catalogue and adds severity, detailed status, Bangla status and agency, coordinate precision, stored AI attributes, and a public timeline to requests. The timeline query runs only when requested. The API makes no new AI calls.

Errors use the HTTP status and an array of entries, such as `[{"code":400,"description":"status must be open or closed"}]`. XML errors use the `errors` root with one `error` element per entry.

## Credentials and deployment

Set `OPEN311_API_TOKEN` to a random secret of at least 32 characters in the server environment. City clients send it as a bearer token. GeoReport reads are normally public. CivicTrust requires the token for all reads and responds with `401` when it is missing or incorrect. A deployment without a configured token responds with `503`. Authenticated writes get `405` with `Allow: GET`. Each process accepts up to 60 authorized requests per minute and four concurrently. Responses use `Cache-Control: no-store`.

```bash
curl -H "Authorization: Bearer $OPEN311_API_TOKEN" \
  http://127.0.0.1:3000/api/open311/v2/services.json
```

Set `OPEN311_BASE_URL` to the deployment's public URL so discovery and tracking links point to it. Use a client that supports the Authorization header. [Example client configuration](../open311.example.json)

## Privacy

The API publishes the centre of each public map grid cell at three decimal places. Set `OPEN311_COORDINATES=omit` to return null coordinates. Landmark names may appear in the address. The underlying facility distances and severity breakdown stay server-side.

The photo link is issued only for an officer-approved blurred copy and expires after about one hour. The API excludes original photo paths, reporter identities, capture and device metadata, exact GPS, raw AI output, officer names, and internal audit payloads.
