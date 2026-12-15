import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Keeps a staff sign-in alive: refreshes the Supabase session cookie before it expires, since
 * Server Components cannot write cookies. It makes no access decisions: every page and server
 * action checks the account itself (src/lib/auth/server.ts). Requests without a session cookie
 * pass straight through, so citizens and the public pay nothing for it.
 */
export async function proxy(request: NextRequest) {
  // Prefetch requests only warm the router shell; refreshing auth cookies on every hovered link
  // adds unnecessary latency and Supabase Auth traffic. Real navigations and actions still refresh.
  if (request.headers.get("next-router-prefetch") !== null || request.headers.get("purpose") === "prefetch") {
    return NextResponse.next();
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (!url || !key || !hasSession) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production" },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
      },
    },
  });
  // Verifies the token and refreshes it when it is about to expire.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  // Pages and server actions only: not API routes (MCP, cron), static files or images.
  matcher: ["/((?!api/|_vercel/|_next/static|_next/image|brand/|favicon.ico|icon.png|apple-icon.png).*)"],
};
