import {
  EMAIL_CODE,
  EMAIL_MAX,
  NAME_MAX,
  PASSWORD_HINT,
  PASSWORD_LENGTH,
  REGISTER_TURNSTILE_ACTION,
} from "@artisankatha/shared"
import { CircleAlertIcon } from "lucide-react"
import type { Metadata } from "next"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { GoogleSignIn } from "@/components/auth/google-sign-in"
import { FormSecurityCheck } from "@/components/auth/form-security-check"
import { PasswordField } from "@/components/auth/password-field"
import { flushLink, rowButton } from "@/components/ui/button-variants"
import { FieldError } from "@/components/ui/field-error"
import { idList } from "@/components/ui/form-fields"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"
import { Notice } from "@/components/ui/notice"
import { isName } from "@/lib/account"
import { register } from "@/lib/actions/register"
import { safeReturnPath, signInPath } from "@/lib/auth-return-path"
import { isSignedIn } from "@/lib/data/account"
import { inAppBrowserOf } from "@/lib/in-app-browser"
import { pageContainer } from "@/lib/layout"
import { readRegistration } from "@/lib/medusa/cookies"
import { REGISTER_REFUSALS, firstValue, refusalOf, type RegisterField } from "@/lib/register-form"

// Register is for a person, so a search engine is asked to leave this page out.
export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false, follow: false },
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// The store's one field, 8 px under its label.
const FIELD = `${inputStyles} mt-2`

/**
 * Register: a form for a shopper's names, email and new password, posting to `register`, which
 * emails a code to confirm the address (ADR 0130). A refusal comes back by its key in the address
 * and sits under the part of the form it is about, or above the form, and that part takes the
 * focus. The names and the email come back from the registration cookie, the password never (ADR
 * 0088). An email that has an account links to a new password (ADR 0131). Continue with Google
 * comes first, then "or with your email"; inside Instagram's or Facebook's browser a line naming
 * the app stands in Google's place (ADR 0134). The security check loads on the shopper's first
 * touch of the form, under the password, where the store has a site key (ADR 0135).
 */
export default async function RegisterPage({ searchParams }: Props) {
  const reads = [searchParams, readRegistration(), isSignedIn(), headers()] as const
  const [query, registration, signedIn, requestHeaders] = await Promise.all(reads)
  const returnTo = safeReturnPath(firstValue(query.next))
  // A shopper Medusa already names goes on to the page asked for, or to the account (ADR 0133).
  if (signedIn) redirect(returnTo)
  const refusal = refusalOf(REGISTER_REFUSALS, query.error)
  const answer = refusal ? REGISTER_REFUSALS[refusal] : null
  const errorOf = (part: RegisterField | null) =>
    answer?.field === part ? answer.message : undefined
  const namesError = errorOf("names")
  const emailError = errorOf("email")
  const passwordError = errorOf("password")
  const failed = errorOf(null)
  // The fields a refusal is about, from the top. The first of them takes the focus. After a
  // failure no field is wrong, but the password comes back empty, so the focus goes there.
  const invalid = {
    first_name: namesError !== undefined && !isName(registration?.first_name),
    last_name: namesError !== undefined && !isName(registration?.last_name),
    email: emailError !== undefined,
    password: passwordError !== undefined,
  }
  const inAppBrowser = inAppBrowserOf(requestHeaders.get("user-agent"))
  const focus =
    (["first_name", "last_name", "email", "password"] as const).find((name) => invalid[name]) ??
    (failed ? "password" : undefined)

  return (
    <div className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-drawer flex-col gap-6">
        <div>
          <h1 id="register-heading" className="text-h1">
            Create an account
          </h1>
          <p className="mt-2 text-lead text-dust">
            Keep your orders, invoices and addresses in one place.
          </p>
        </div>
        {failed ? (
          <Notice kind="danger" id="register-failed">
            <CircleAlertIcon aria-hidden="true" focusable="false" />
            <p>{failed}</p>
          </Notice>
        ) : null}
        <GoogleSignIn returnTo={returnTo} inAppBrowser={inAppBrowser} or="or with your email" />
        <form
          // Next keeps the form of a page that was left. Drawn for another email, or for none, it begins
          // anew, as Sign in's does (ADR 0095).
          key={registration?.email ?? ""}
          action={register}
          aria-labelledby="register-heading"
          className="flex flex-col gap-5"
        >
          <input type="hidden" name="next" value={returnTo} />
          <div>
            {/* Side by side while each name has 9rem, so with the text enlarged they take a row each. */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
              <div className="min-w-0">
                <label htmlFor="register-first-name" className={labelStyles}>
                  First name
                </label>
                <input
                  id="register-first-name"
                  autoFocus={focus === "first_name"}
                  name="first_name"
                  autoComplete="given-name"
                  required
                  maxLength={NAME_MAX}
                  defaultValue={registration?.first_name}
                  aria-invalid={invalid.first_name || undefined}
                  aria-describedby={idList(invalid.first_name && "register-names-error")}
                  className={FIELD}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="register-last-name" className={labelStyles}>
                  Last name
                </label>
                <input
                  id="register-last-name"
                  autoFocus={focus === "last_name"}
                  name="last_name"
                  autoComplete="family-name"
                  required
                  maxLength={NAME_MAX}
                  defaultValue={registration?.last_name}
                  aria-invalid={invalid.last_name || undefined}
                  aria-describedby={idList(invalid.last_name && "register-names-error")}
                  className={FIELD}
                />
              </div>
            </div>
            {namesError ? <FieldError id="register-names-error">{namesError}</FieldError> : null}
          </div>
          <div>
            <label htmlFor="register-email" className={labelStyles}>
              Email
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              required
              maxLength={EMAIL_MAX}
              defaultValue={registration?.email}
              autoFocus={focus === "email"}
              aria-invalid={invalid.email || undefined}
              aria-describedby={idList(emailError && "register-email-error")}
              className={FIELD}
            />
            {emailError ? <FieldError id="register-email-error">{emailError}</FieldError> : null}
            {refusal === "account_exists" ? (
              <p className="mt-1 flex flex-wrap gap-x-4">
                <Link href={signInPath(returnTo)} className={flushLink}>
                  Sign in
                </Link>
                <Link href="/forgot-password" className={flushLink}>
                  Set a new password
                </Link>
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="register-password" className={labelStyles}>
              Password
            </label>
            <PasswordField
              id="register-password"
              autoComplete="new-password"
              minLength={PASSWORD_LENGTH.min}
              maxLength={PASSWORD_LENGTH.max}
              autoFocus={focus === "password"}
              invalid={invalid.password}
              describedBy={idList(
                failed && "register-failed",
                "register-password-hint",
                passwordError && "register-password-error"
              )}
            />
            <p id="register-password-hint" className="mt-2 text-small text-dust">
              {PASSWORD_HINT}
            </p>
            {passwordError ? (
              <FieldError id="register-password-error">{passwordError}</FieldError>
            ) : null}
          </div>
          <FormSecurityCheck action={REGISTER_TURNSTILE_ACTION} />
          <div className="flex flex-col gap-3">
            <button type="submit" className={rowButton()}>
              Create account
            </button>
            <p className="text-small text-dust">
              We&apos;ll email you a{" "}
              <span className="whitespace-nowrap">{EMAIL_CODE.digits}-digit</span> code to confirm
              the address.
            </p>
          </div>
        </form>
        <p>
          Already have an account? <Link href={signInPath(returnTo)}>Sign in</Link>
        </p>
      </div>
    </div>
  )
}
