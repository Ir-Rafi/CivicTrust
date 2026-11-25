"use client";

import { useActionState } from "react";
import { signInWithGoogle } from "@/app/actions/auth";
import type { SignInState } from "@/lib/auth/admit";

/**
 * Citizens sign in with Google to report, so every report and every confirm/dispute is linked to
 * a real account. No email is sent and no password is stored. Viewing the public portal needs none.
 */
export function CitizenSignIn({
  labels,
  enabled,
  initialError,
}: {
  labels: { title: string; intro: string; google: string; unavailable: string; errors: Record<string, string> };
  enabled: boolean;
  initialError?: string | null;
}) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInWithGoogle, null);
  const error = state?.error ?? initialError ?? null;
  return (
    <section className="card card-low stack" style={{ maxWidth: 560, gap: 14 }}>
      <div>
        <h1 className="headline-small">{labels.title}</h1>
        <p className="body-medium" style={{ marginTop: 6 }}>
          {labels.intro}
        </p>
      </div>
      {error && (
        <p role="alert" className="body-medium" style={{ color: "var(--md-error)" }}>
          {labels.errors[error] ?? labels.errors.generic}
        </p>
      )}
      {enabled ? (
        <form action={action}>
          <input type="hidden" name="as" value="citizen" />
          <button type="submit" className="btn btn-filled btn-block" disabled={pending}>
            {labels.google}
          </button>
        </form>
      ) : (
        <p className="body-medium">{labels.unavailable}</p>
      )}
    </section>
  );
}
