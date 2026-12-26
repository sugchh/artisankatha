"use client"

import { EMAIL_MAX, PASSWORD_LENGTH } from "@artisankatha/shared"
import Link from "next/link"
import { useEffect, useRef } from "react"

import { PasswordField } from "@/components/auth/password-field"
import { ActionFailure } from "@/components/feedback/action-failure"
import { flushLink, rowButton } from "@/components/ui/button-variants"
import { FieldError } from "@/components/ui/field-error"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"
import { Spinner } from "@/components/ui/spinner"
import { useAnswerOfThisVisit, useGuardedActionState, type GuardFailure } from "@/lib/action-state"
import { signIn, type SignInFormState } from "@/lib/actions/password"

// Sign in's email and password form (ADR 0092). It posts without a script, and every refusal still
// comes back in the address: the page reads it and hands in the email from its cookie and the line
// under the field it is about, or the id of the notice above the form. A press that gets no answer
// stays on the page instead of reaching its error boundary: the notice over the fields, which takes
// the focus, and the email as typed. The password never comes back. Its field shows the password on
// a press (ADR 0132), and Forgot your password sits under it, on the left edge (ADR 0131).

// The store's one field, 8 px under its label.
const FIELD = `${inputStyles} mt-2`

const failedSignIn = (formData: FormData, failure: GuardFailure): SignInFormState => ({
  ok: false,
  ...failure,
  email: String(formData.get("email") ?? ""),
})

/** A refusal as the form says it: the line under the field it is about, or the notice above the form. */
export type SignInRefusalWords = Readonly<{
  email?: string | undefined
  password?: string | undefined
  /** The id of the notice above the form, which describes the password. */
  noticeId?: string | undefined
}>

export function SignInForm({
  next,
  email,
  refusal,
  focusPassword,
}: {
  /** Where a sign-in returns to, from the page's address. */
  next: string
  /** The email kept in its cookie after a refusal, or empty. */
  email: string
  /** What the page's address says of the last press, or null. */
  refusal: SignInRefusalWords | null
  /** Whether the password takes the focus as the page comes back, after a failure. */
  focusPassword: boolean
}) {
  const [state, signInAction, pending] = useGuardedActionState(signIn, null, failedSignIn)
  const answer = useAnswerOfThisVisit(state)
  const form = useRef<HTMLFormElement>(null)
  // Next keeps what a page's fields hold once it was left, and a password never comes back.
  useEffect(() => {
    const password = form.current?.elements.namedItem("password")
    return () => {
      if (password instanceof HTMLInputElement) password.value = ""
    }
  }, [])
  // A press with no answer never reached the server, so the last refusal no longer stands.
  const lastRefusal = useAnswerOfThisVisit(refusal)
  const refused = state ? null : lastRefusal
  const emailLine = refused?.email
  const fieldError = refused?.password
  const describedBy = [refused?.noticeId, fieldError && "sign-in-password-error"]
  return (
    <form
      ref={form}
      className="flex flex-col gap-5"
      action={signInAction}
      onSubmit={(event) => {
        // React would queue a second press and send it after the first.
        if (pending) event.preventDefault()
      }}
    >
      <div role="status" aria-atomic="true" className="empty:hidden">
        {answer ? <ActionFailure failure={answer} /> : null}
      </div>
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="sign-in-email" className={labelStyles}>
          Email
        </label>
        <input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="username"
          spellCheck={false}
          required
          maxLength={EMAIL_MAX}
          // What was typed outlives the visit, where the answer's words don't.
          defaultValue={state?.email ?? email}
          autoFocus={refusal?.email !== undefined}
          aria-invalid={emailLine !== undefined || undefined}
          aria-describedby={emailLine !== undefined ? "sign-in-email-error" : undefined}
          className={FIELD}
        />
        {emailLine !== undefined ? (
          <FieldError id="sign-in-email-error">{emailLine}</FieldError>
        ) : null}
      </div>
      <div className="flex flex-col">
        <label htmlFor="sign-in-password" className={labelStyles}>
          Password
        </label>
        <PasswordField
          id="sign-in-password"
          autoComplete="current-password"
          maxLength={PASSWORD_LENGTH.max}
          autoFocus={refusal?.password !== undefined || focusPassword}
          invalid={fieldError !== undefined}
          describedBy={describedBy.filter(Boolean).join(" ") || undefined}
        />
        {fieldError !== undefined ? (
          <FieldError id="sign-in-password-error">{fieldError}</FieldError>
        ) : null}
        <Link href="/forgot-password" className={`${flushLink} mt-1 self-start`}>
          Forgot your password?
        </Link>
      </div>
      <button type="submit" aria-busy={pending || undefined} className={rowButton()}>
        {pending ? <Spinner /> : null}
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  )
}
