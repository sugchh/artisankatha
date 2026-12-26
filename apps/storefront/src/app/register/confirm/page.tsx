import { EMAIL_CODE } from "@artisankatha/shared"
import { ArrowLeftIcon, CircleAlertIcon, MailCheckIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { connection } from "next/server"

import { ResendCode } from "@/components/auth/resend-code"
import { flushLink, rowButton } from "@/components/ui/button-variants"
import { FieldError } from "@/components/ui/field-error"
import { idList } from "@/components/ui/form-fields"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"
import { Notice } from "@/components/ui/notice"
import { confirmCode, resendCode } from "@/lib/actions/register"
import { pageContainer } from "@/lib/layout"
import { readRegistration } from "@/lib/medusa/cookies"
import { CODE_ANSWERS, firstValue, refusalOf, resendSecondsLeft } from "@/lib/register-form"

// Register's code step is for one person in one browser, so a search engine leaves it out.
export const metadata: Metadata = {
  title: "Confirm your email",
  robots: { index: false, follow: false },
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

/** The registration to confirm, and the seconds until a new code may be sent, read at this request. */
async function codeStep() {
  // The request first: Next.js refuses to read the clock while it prerenders.
  await connection()
  const registration = await readRegistration()
  return { registration, secondsLeft: resendSecondsLeft(registration?.sent_at, Date.now() / 1000) }
}

/**
 * Register's code step (ADR 0130): "Check your email" with the address the code went to and how
 * long it works, the one paste-friendly code field, Confirm email, "Change the email" back to
 * Register, filled in, and a new code once a minute has passed since the registration cookie says
 * the last one went. A browser with no registration to confirm starts again on Register. Both forms
 * are drawn on the server and post to Server Functions. A refusal comes back by its key in the
 * address, the code's under the field and a new code's above the form, and a new code's arrival as
 * a line of its own.
 */
export default async function ConfirmEmail({ searchParams }: Props) {
  const [query, { registration, secondsLeft }] = await Promise.all([searchParams, codeStep()])
  if (!registration?.token) redirect("/register")
  const refusal = refusalOf(CODE_ANSWERS, query.error)
  const answer = refusal ? CODE_ANSWERS[refusal] : null
  const codeError = answer?.field === "code" ? answer.message : undefined
  const sent = firstValue(query.sent) === "1" && !answer

  return (
    <div className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-drawer flex-col gap-6">
        <Link href="/register" className={`${flushLink} self-start text-left`}>
          <ArrowLeftIcon aria-hidden="true" focusable="false" />
          Change the email
        </Link>
        <div>
          <h1 id="confirm-heading" className="text-h1">
            Check your email
          </h1>
          <p className="mt-2 text-lead text-dust">
            {registration.sent_at ? "We've sent a " : "We'll send a "}
            <span className="whitespace-nowrap">{EMAIL_CODE.digits}-digit</span> code to{" "}
            <span className="font-bold wrap-anywhere text-kajal">{registration.email}</span>. It
            works for {EMAIL_CODE.minutes} minutes.
          </p>
        </div>
        {answer?.field === null ? (
          <Notice kind="danger" id="confirm-refused">
            <CircleAlertIcon aria-hidden="true" focusable="false" />
            <p>{answer.message}</p>
          </Notice>
        ) : null}
        {sent ? (
          <Notice kind="success">
            <MailCheckIcon aria-hidden="true" focusable="false" />
            <p>We&apos;ve sent a new code. The one before no longer works.</p>
          </Notice>
        ) : null}
        <form
          // Next keeps the form of a page that was left, and a code is for one email (ADR 0095).
          key={registration.email}
          action={confirmCode}
          aria-labelledby="confirm-heading"
          className="flex flex-col gap-5"
        >
          <div>
            <label htmlFor="register-code" className={labelStyles}>
              Code
            </label>
            <input
              id="register-code"
              autoFocus={answer !== null}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern={`[0-9]{${EMAIL_CODE.digits}}`}
              // What the browser says of a code that isn't six digits, before anything is sent.
              title={`Enter the ${EMAIL_CODE.digits} digits from the email.`}
              maxLength={EMAIL_CODE.digits}
              required
              aria-invalid={codeError ? true : undefined}
              aria-describedby={idList(
                answer?.field === null && "confirm-refused",
                codeError && "register-code-error"
              )}
              className={`${inputStyles} mt-2 font-medium tracking-digits tabular-nums`}
            />
            {codeError ? <FieldError id="register-code-error">{codeError}</FieldError> : null}
          </div>
          <button type="submit" className={rowButton()}>
            Confirm email
          </button>
        </form>
        <form action={resendCode} className="flex flex-col gap-1">
          <p className="text-small text-dust">Nothing yet? Look in spam or promotions.</p>
          {/* Each new code draws the island afresh, with its own minute. */}
          <ResendCode key={registration.sent_at ?? 0} secondsLeft={secondsLeft} />
        </form>
      </div>
    </div>
  )
}
