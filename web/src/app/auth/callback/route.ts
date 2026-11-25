import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { admitCitizen, admitStaff } from "@/lib/auth/admit";
import { authClient } from "@/lib/auth/server";
import { googleSignInEnabled } from "@/lib/env";

/**
 * Google sends the user back here with a one-time code. Supabase exchanges it for a session
 * (PKCE: the verifier is in this browser's cookie). A citizen sign-in (?as=citizen) opens the
 * citizen screen for any account; a staff sign-in lets in only an active staff account and signs
 * anyone else out again. Errors go back to the page the sign-in started from.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const asCitizen = params.get("as") === "citizen";
  const back = asCitizen ? "/citizen" : "/sign-in";
  const code = params.get("code");
  if (!googleSignInEnabled() || !code) {
    // Supabase reports a refused sign-up (e.g. sign-ups switched off) as ?error=...
    redirect(`${back}?error=${!asCitizen && (params.get("error") === "access_denied" || params.get("error_code") === "signup_disabled") ? "not_staff" : "google"}`);
  }
  const supabase = await authClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    console.error("Google sign-in exchange failed", error?.status, error?.code);
    redirect(`${back}?error=google`);
  }
  if (asCitizen) return admitCitizen();
  const result = await admitStaff(data.user.id, "google");
  // admitStaff redirects on success; anything returned is a refusal.
  redirect(`/sign-in?error=${result?.error ?? "generic"}`);
}
