import { createHash, timingSafeEqual } from "node:crypto";
import { open311Xml } from "./rules";

// Access control for the Open311 (GeoReport v2) API.
//
// A city system reads CivicTrust with its own bearer token, so the token is kept separate
// from the MCP token. Reads are only; there is no write endpoint, because a severity score
// can only be computed live from a citizen's photo.

export type Open311Config = {
  token?: string;
  /** "cell" publishes the coarse grid cell centre; "omit" withholds coordinates entirely. */
  coordinates?: string;
  /** The public base URL of this deployment, used in the service notice. */
  baseUrl?: string;
};

const digest = (text: string) => createHash("sha256").update(text).digest();
const noStore = { "Cache-Control": "no-store" };

/** A token shorter than this is treated as not configured, so a weak secret never opens the API. */
export const OPEN311_MIN_TOKEN_LENGTH = 32;

export function open311Configured(config: Open311Config): boolean {
  return typeof config.token === "string" && config.token.trim().length >= OPEN311_MIN_TOKEN_LENGTH;
}

/** True when the published coordinates should be withheld. */
export function withholdCoordinates(config: Open311Config): boolean {
  return (config.coordinates ?? "cell").trim().toLowerCase() === "omit";
}

/** The public base URL of this deployment, without a trailing slash. */
export function open311BaseUrl(config: Open311Config): string {
  return (config.baseUrl ?? "https://civictrust-eight.vercel.app").replace(/\/+$/, "");
}

export function open311Response(request: Request, root: string, data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const responseHeaders = { ...headers, ...noStore };
  if (new URL(request.url).pathname.endsWith(".xml")) {
    return new Response(open311Xml(root, data), {
      status, headers: { ...responseHeaders, "Content-Type": "text/xml; charset=utf-8" },
    });
  }
  return Response.json(data, { status, headers: responseHeaders });
}

export function open311Error(request: Request, code: number, description: string | string[], headers?: Record<string, string>) {
  const descriptions = Array.isArray(description) ? description : [description];
  return open311Response(request, "errors", descriptions.map((message) => ({ code, description: message })), code, headers);
}

/**
 * Wrap a handler with the bearer token check and a per-process rate limit. The rate limit
 * is what keeps a misbehaving city client from loading the live deployment.
 */
export function createOpen311Handler(handler: (request: Request) => Promise<Response>, config: () => Open311Config) {
  let windowStart = 0;
  let requests = 0;
  let active = 0;

  return async function handle(request: Request): Promise<Response> {
    const settings = config();
    if (!open311Configured(settings)) {
      return open311Error(request, 503, "The Open311 API is not configured.");
    }

    const authorization = request.headers.get("authorization") ?? "";
    const match = /^Bearer ([^\s]+)$/i.exec(authorization);
    if (!match || !timingSafeEqual(digest(match[1]), digest(settings.token ?? ""))) {
      return open311Error(request, 401, "A valid Open311 bearer token is required.", { "WWW-Authenticate": 'Bearer realm="civictrust-open311"' });
    }

    // Only reads. Reports are created in the app, where a live photo can be scored.
    if (request.method !== "GET") {
      return open311Error(request, 405, "The Open311 API is read-only. Use GET.", { Allow: "GET" });
    }

    const now = Date.now();
    if (now - windowStart >= 60_000) {
      windowStart = now;
      requests = 0;
    }
    if (requests >= 60 || active >= 4) {
      return open311Error(request, 429, "Open311 request limit reached. Retry shortly.", { "Retry-After": "60" });
    }
    requests++;
    active++;

    try {
      const response = await handler(request);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch {
      // Database error text can include table details; keep it in the server log only.
      console.error("Open311 request failed");
      return open311Error(request, 500, "The Open311 request failed.");
    } finally {
      active--;
    }
  };
}
