import { CircleAlertIcon, InfoIcon } from "lucide-react"
import Link from "next/link"

import { SignInForm } from "@/components/auth/sign-in-form"
import { rowButton } from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"
import { registerPath, safeReturnPath, sessionEndedIn } from "@/lib/auth-return-path"
import { readSession } from "@/lib/data/session"
import { readTypedEmail } from "@/lib/medusa/cookies"
import { SESSION_ENDED_NOTICE, SIGN_IN_REFUSALS } from "@/lib/password-form"
import { firstValue, refusalOf } from "@/lib/register-form"

// Sign in (ADR 0092): one column, "Sign in" and the line that says what an account is for, then
// the email and the password, Sign in, and "New here? Create an account". Reached from Checkout,
// which needs an account, the page heads "Sign in to check out" with "Your bag is still here.",
// signing in returns to the checkout, and Create an account is an outline button under Sign in
// (the old store's Issue 406), since a new shopper arrives there mid-purchase. A refusal comes
// back in the address by its key: a line under the field it is about, or a notice above the form,
// with the email filled in again and the password never. Once /login/ended has dropped a session
// Medusa refused, an information notice above the form says so (ADR 0094).

/**
 * The heading and its line: checking out's when Checkout sent the shopper here, else what an
 * account is for.
 */
const HEADINGS = {
  checkout: { title: "Sign in to check out", lead: "Your bag is still here." },
  plain: { title: "Sign in", lead: "See your orders and their invoices in one place." },
} as const

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** Sign in's column, read at request time from the address and the cookies. */
export async function SignInChoice({ searchParams }: { searchParams: SearchParams }) {
  const reads = [searchParams, readTypedEmail(), readSession()] as const
  const [query, typedEmail, session] = await Promise.all(reads)
  const refusal = refusalOf(SIGN_IN_REFUSALS, query.error)
  const answer = refusal ? SIGN_IN_REFUSALS[refusal] : null
  // The session's end shows only without a refusal and while nobody is signed in, so a link that
  // carries it can't tell a signed-in shopper otherwise.
  const ended = !refusal && sessionEndedIn(query) && !session
  const returnTo = safeReturnPath(firstValue(query.next))
  const checkingOut = returnTo === "/checkout"
  const heading = checkingOut ? HEADINGS.checkout : HEADINGS.plain
  const registerHref = registerPath(returnTo)
  // The notice above the form describes the password, which takes the focus after a failure.
  const refusalId = answer?.field === null ? "sign-in-refusal" : undefined
  return (
    <>
      <div>
        <h1 className="text-h1">{heading.title}</h1>
        <p className="mt-2 text-lead text-dust">{heading.lead}</p>
      </div>
      {answer?.field === null ? (
        <Notice kind="danger" id={refusalId}>
          <CircleAlertIcon aria-hidden="true" focusable="false" />
          <p>{answer.message}</p>
        </Notice>
      ) : null}
      {ended ? (
        <Notice kind="info">
          <InfoIcon aria-hidden="true" focusable="false" />
          <p>
            <span className="block font-bold">{SESSION_ENDED_NOTICE.title}</span>{" "}
            <span className="block text-small">{SESSION_ENDED_NOTICE.line}</span>
          </p>
        </Notice>
      ) : null}
      <SignInForm
        next={returnTo}
        // The typed email comes back only with a refusal, not on every visit to Sign in.
        email={refusal ? (typedEmail ?? "") : ""}
        emailError={answer?.field === "email" ? answer.message : undefined}
        passwordError={answer?.field === "password" ? answer.message : undefined}
        refusalId={refusalId}
        focusPassword={refusal === "failed"}
      />
      {checkingOut ? (
        <Link href={registerHref} className={rowButton("outline")}>
          Create an account
        </Link>
      ) : (
        <p>
          New here? <Link href={registerHref}>Create an account</Link>
        </p>
      )}
    </>
  )
}
