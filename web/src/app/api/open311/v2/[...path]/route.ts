import { connection } from "next/server";
import { createOpen311Handler, open311BaseUrl, open311Error, open311Response, withholdCoordinates } from "@/lib/open311/http";
import { listOpen311Requests } from "@/lib/open311/queries";
import { OPEN311_SERVICE_CODES, parseRequestParams, parseServiceRequestId, serviceCodeFor, serviceDefinition, serviceSummary } from "@/lib/open311/rules";

export const maxDuration = 10;

const config = () => ({
  token: process.env.OPEN311_API_TOKEN,
  coordinates: process.env.OPEN311_COORDINATES,
  baseUrl: process.env.OPEN311_BASE_URL,
});

const secure = createOpen311Handler(async (request) => {
  await connection();
  const settings = config();
  const baseUrl = open311BaseUrl(settings);
  const url = new URL(request.url);
  const path = url.pathname.slice("/api/open311/v2/".length);
  const extensions = url.searchParams.get("extensions") === "true";
  const options = { baseUrl, extensions, withholdCoordinates: withholdCoordinates(settings) };

  if (/^discovery\.(json|xml)$/.test(path)) {
    const changeset = "2026-12-11T00:00:00Z";
    return open311Response(request, "discovery", {
      changeset,
      contact: baseUrl,
      key_service: `Contact the CivicTrust team through ${baseUrl} to request a bearer token.`,
      jurisdiction: "Dhaka (pilot area: Dhanmondi)",
      read_only: true,
      note: "Reports are created in CivicTrust, where a live photo can be scored.",
      endpoints: [{
        specification: "http://wiki.open311.org/GeoReport_v2",
        url: `${baseUrl}/api/open311/v2`,
        changeset,
        type: "production",
        formats: ["application/json", "text/xml"],
      }],
    });
  }

  if (/^services\.(json|xml)$/.test(path)) {
    return open311Response(request, "services", OPEN311_SERVICE_CODES.map((code) => serviceSummary(code, extensions)));
  }

  const serviceMatch = /^services\/([^/]+)\.(json|xml)$/.exec(path);
  if (serviceMatch) {
    const service = serviceCodeFor(serviceMatch[1]);
    if (!service) return open311Error(request, 404, "That service does not exist.");
    return open311Response(request, "service_definition", serviceDefinition(service));
  }

  if (/^requests\.(json|xml)$/.test(path)) {
    const { params, problems } = parseRequestParams(url.searchParams);
    if (problems.length) {
      return open311Error(request, 400, problems.map((problem) => `${problem.parameter} ${problem.message}`));
    }
    return open311Response(request, "service_requests", await listOpen311Requests(params, options));
  }

  const requestMatch = /^requests\/([^/]+)\.(json|xml)$/.exec(path);
  if (requestMatch) {
    const issueId = parseServiceRequestId(requestMatch[1]);
    if (issueId === null) return open311Error(request, 404, "That service request was not found.");
    const rows = await listOpen311Requests({ issueIds: [issueId], limit: 1, offset: 0 }, options);
    if (!rows.length) return open311Error(request, 404, "That service request was not found.");
    return open311Response(request, "service_requests", rows);
  }

  return open311Error(request, 404, "That endpoint does not exist.");
}, config);

export { secure as GET, secure as POST, secure as PUT, secure as PATCH, secure as DELETE, secure as OPTIONS, secure as HEAD };
