// A redirect target taken from a form or query string must stay on this site. Checking only for a
// leading "/" is not enough: browsers read "//evil.example", "/\evil.example" and "/\t/evil.example"
// as another site. Parsing with the URL parser (as a browser does) catches all of these.

const BASE = "http://local.invalid";

/** The same-site path for `value`, or `fallback` when it is missing or would leave the site. */
export function safeLocalPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
