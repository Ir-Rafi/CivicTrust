"use client";

import { useActionState } from "react";
import { signIn, signInWithGoogle } from "@/app/actions/auth";
import type { SignInState } from "@/lib/auth/admit";

type Labels = {
  title: string;
  intro: string;
  email: string;
  password: string;
  signIn: string;
  signingIn: string;
  or: string;
  google: string;
  errors: Record<string, string>;
};

/**
 * Staff sign-in with email and password, or Google when enabled. Both run as server actions;
 * the session is kept in HTTP-only cookies and passwords never reach client-side storage.
 */
export function SignInPanel({
  labels,
  heading,
  blurb,
  enabled,
  google,
  initialError,
}: {
  labels: Labels;
  heading?: string;
  blurb?: string;
  enabled: boolean;
  google: boolean;
  initialError?: string | null;
}) {
  const [passwordState, passwordAction, passwordPending] = useActionState<SignInState, FormData>(signIn, null);
  const [googleState, googleAction, googlePending] = useActionState<SignInState, FormData>(signInWithGoogle, null);
  const pending = passwordPending || googlePending;
  const error = (passwordState ?? googleState)?.error ?? initialError ?? (enabled ? null : "not_configured");

  return (
    <div className="card card-low stack" style={{ maxWidth: 560, gap: 16 }}>
      <div>
        <h1 className="headline-small">{heading ?? labels.title}</h1>
        <p className="body-medium" style={{ marginTop: 6 }}>
          {blurb ?? labels.intro}
        </p>
      </div>

      {error && (
        <p role="alert" className="body-medium" style={{ color: "var(--md-error)" }}>
          {labels.errors[error] ?? labels.errors.generic}
        </p>
      )}

      {enabled && (
        <form action={passwordAction} className="stack" style={{ gap: 10 }}>
          <div className="input-field-group" style={{ marginBottom: 0 }}>
            <label className="input-field-label" htmlFor="staff-email">
              {labels.email}
            </label>
            <input id="staff-email" name="email" type="email" autoComplete="username" required maxLength={254} className="input-filled" />
          </div>
          <div className="input-field-group" style={{ marginBottom: 0 }}>
            <label className="input-field-label" htmlFor="staff-password">
              {labels.password}
            </label>
            <input id="staff-password" name="password" type="password" autoComplete="current-password" required maxLength={200} className="input-filled" />
          </div>
          <button type="submit" className="btn btn-filled" disabled={pending}>
            {passwordPending ? labels.signingIn : labels.signIn}
          </button>
        </form>
      )}

      {enabled && google && (
        <form action={googleAction}>
          <input type="hidden" name="as" value="staff" />
          <button type="submit" className="btn btn-outlined btn-block" disabled={pending}>
            {labels.google}
          </button>
        </form>
      )}

    </div>
  );
}
