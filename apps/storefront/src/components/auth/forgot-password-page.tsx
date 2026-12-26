import { EMAIL_MAX, FORGOT_TURNSTILE_ACTION, PASSWORD_LINK_MINUTES } from "@artisankatha/shared"
import { ArrowLeftIcon, CircleAlertIcon, MailCheckIcon } from "lucide-react"
import Link from "next/link"

import { FormSecurityCheck } from "@/components/auth/form-security-check"
import { SubmitButton } from "@/components/commerce/submit-button"
import { flushLink, rowButton } from "@/components/ui/button-variants"
import { FieldError } from "@/components/ui/field-error"
import { idList } from "@/components/ui/form-fields"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"
import { Notice } from "@/components/ui/notice"
import { requestReset } from "@/lib/actions/password"
import { readTypedEmail } from "@/lib/medusa/cookies"
import { FORGOT_PATH, FORGOT_REFUSALS } from "@/lib/password-form"
import { firstValue, refusalOf } from "@/lib/register-form"

// Forgot (ADR 0131): "Back to sign in", "Forgot your password?" and what happens next, then the
// form, read at request time from the address and the typed email's cookie: the email and Send the
// link. Once posted, the one answer, the same whatever the email ("If there's an account with …"),
// naming the address typed, with how to send it again. The form is drawn on the server and posts to
// a Server Function; a refusal comes back by its key in the address, and the email takes the focus,
// described by it. The security check loads on the shopper's first touch of the form, under the
// email, where the store has a site key (ADR 0135).

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** Forgot's column, read at request time. */
export async function ForgotPasswordForm({ searchParams }: { searchParams: SearchParams }) {
  const [query, typedEmail] = await Promise.all([searchParams, readTypedEmail()])
  const refusal = refusalOf(FORGOT_REFUSALS, query.error)
  const answer = refusal ? FORGOT_REFUSALS[refusal] : null
  const emailError = answer?.field === "email" ? answer.message : undefined
  const sent = firstValue(query.sent) === "1" && !answer

  return (
    <>
      <Link href="/login" className={`${flushLink} self-start text-left`}>
        <ArrowLeftIcon aria-hidden="true" focusable="false" />
        Back to sign in
      </Link>
      <div>
        <h1 id="forgot-heading" className="text-h1">
          Forgot your password?
        </h1>
        {sent ? null : (
          <p className="mt-2 text-lead text-dust">
            Enter the email on your account and we&apos;ll send you a link to choose a new one.
          </p>
        )}
      </div>
      {sent ? (
        <div className="flex flex-col gap-3">
          <Notice kind="success">
            <MailCheckIcon aria-hidden="true" focusable="false" />
            <div className="flex flex-col gap-1">
              <p className="font-bold">Check your email</p>
              <p className="text-small">
                If there&apos;s an account with{" "}
                {typedEmail ? (
                  <span className="font-bold wrap-anywhere">{typedEmail}</span>
                ) : (
                  "this email"
                )}
                , a link to choose a new password is on its way. It works for{" "}
                {PASSWORD_LINK_MINUTES} minutes.
              </p>
            </div>
          </Notice>
          <p className="text-small text-dust">
            Nothing after a few minutes? Look in spam, or{" "}
            <Link href={FORGOT_PATH}>send it again</Link>.
          </p>
        </div>
      ) : (
        <>
          {answer?.field === null ? (
            <Notice kind="danger" id="forgot-refused">
              <CircleAlertIcon aria-hidden="true" focusable="false" />
              <p>{answer.message}</p>
            </Notice>
          ) : null}
          <form
            // Next keeps the form of a page that was left. Drawn for another email, or for none, it begins
            // anew, as Sign in's does (ADR 0095).
            key={typedEmail ?? ""}
            action={requestReset}
            aria-labelledby="forgot-heading"
            className="flex flex-col gap-5"
          >
            <div>
              <label htmlFor="forgot-email" className={labelStyles}>
                Email
              </label>
              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                required
                maxLength={EMAIL_MAX}
                defaultValue={typedEmail}
                autoFocus={answer !== null}
                aria-invalid={emailError !== undefined || undefined}
                aria-describedby={idList(
                  answer?.field === null && "forgot-refused",
                  emailError && "forgot-email-error"
                )}
                className={`${inputStyles} mt-2`}
              />
              {emailError ? <FieldError id="forgot-email-error">{emailError}</FieldError> : null}
            </div>
            <FormSecurityCheck action={FORGOT_TURNSTILE_ACTION} />
            {/* One press: a second email's link would replace the first one's (ADR 0215). */}
            <SubmitButton waiting="Sending" className={rowButton()}>
              Send the link
            </SubmitButton>
          </form>
        </>
      )}
    </>
  )
}
