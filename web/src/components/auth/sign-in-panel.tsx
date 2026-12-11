"use client";

import { ArrowRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { signIn, signInWithGoogle } from "@/app/actions/auth";
import { GoogleMark, SignInShell, type ShellLabels } from "@/components/auth/sign-in-shell";
import type { SignInState } from "@/lib/auth/admit";
import type { Lang } from "@/lib/i18n";

type Labels = ShellLabels & {
  title: string;
  intro: string;
  email: string;
  password: string;
  showPassword: string;
  hidePassword: string;
  forgot: string;
  signIn: string;
  signingIn: string;
  or: string;
  google: string;
  citizenPrompt: string;
  citizenCta: string;
  errors: Record<string, string>;
};

/**
 * Staff sign-in with email and password, or Google when enabled. Both run as server actions;
 * the session is kept in HTTP-only cookies and passwords never reach client-side storage.
 */
export function SignInPanel({
  lang,
  labels,
  eyebrow,
  heading,
  blurb,
  enabled,
  google,
  initialError,
}: {
  lang: Lang;
  labels: Labels;
  eyebrow?: string;
  heading?: string;
  blurb?: string;
  enabled: boolean;
  google: boolean;
  initialError?: string | null;
}) {
  const [passwordState, passwordAction, passwordPending] = useActionState<SignInState, FormData>(signIn, null);
  const [googleState, googleAction, googlePending] = useActionState<SignInState, FormData>(signInWithGoogle, null);
  const [showPassword, setShowPassword] = useState(false);
  const pending = passwordPending || googlePending;
  const error = (passwordState ?? googleState)?.error ?? initialError ?? (enabled ? null : "not_configured");

  return (
    <SignInShell
      lang={lang}
      eyebrow={eyebrow}
      title={heading ?? labels.title}
      intro={blurb ?? labels.intro}
      introOnPhone={false}
      labels={labels}
      below={
        <>
          <p>{labels.citizenPrompt}</p>
          <Link href="/citizen" className="signin-citizen-link">
            <GoogleMark />
            <span>{labels.citizenCta}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </>
      }
    >
      {error && (
        <p role="alert" className="signin-error">
          {labels.errors[error] ?? labels.errors.generic}
        </p>
      )}

      {enabled && (
        <form action={passwordAction} className="stack" style={{ gap: 14 }}>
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
            <div className="password-field">
              <input
                id="staff-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                maxLength={200}
                className="input-filled"
              />
              <button
                type="button"
                className="password-eye"
                aria-label={showPassword ? labels.hidePassword : labels.showPassword}
                aria-pressed={showPassword}
                aria-controls="staff-password"
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
              </button>
            </div>
          </div>
          <button type="submit" className="btn btn-filled btn-block" disabled={pending}>
            {passwordPending ? labels.signingIn : labels.signIn}
          </button>
        </form>
      )}

      {enabled && google && (
        <>
          <div className="signin-divider">{labels.or}</div>
          <form action={googleAction}>
            <input type="hidden" name="as" value="staff" />
            <button type="submit" className="btn btn-outlined btn-block" disabled={pending}>
              <GoogleMark />
              {labels.google}
            </button>
          </form>
        </>
      )}

      {enabled && <p className="signin-help">{labels.forgot}</p>}
    </SignInShell>
  );
}
