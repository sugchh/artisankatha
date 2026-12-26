import { CircleAlertIcon, InfoIcon } from "lucide-react"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { GoogleSignIn } from "@/components/auth/google-sign-in"
import { SignInForm } from "@/components/auth/sign-in-form"
import { ThisVisit } from "@/components/feedback/this-visit"
import { rowButton } from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"
import { registerPath, safeReturnPath, sessionEndedIn } from "@/lib/auth-return-path"
import { confirmingPagePath } from "@/lib/confirming"
import { isSignedIn } from "@/lib/data/account"
import { inAppBrowserOf } from "@/lib/in-app-browser"
import { readPayingAttempt, readTypedEmail } from "@/lib/medusa/cookies"
import { PAYMENT_CHECKED_NOTICE, SESSION_ENDED_NOTICE, SIGN_IN_REFUSALS } from "@/lib/password-form"
import { firstValue, refusalOf } from "@/lib/register-form"

// Sign in (ADR 0092): one column, "Sign in" and the line that says what an account is for, then
// Continue with Google, "or", the email and the password, Sign in, and "New here? Create an
// account". Inside Instagram's or Facebook's browser a line naming the app stands
// in Google's place, read from the user agent on the server (ADR 0134). Reached from Checkout,
// which needs an account, the page heads "Sign in to check out" with "Your bag is still here.",
// signing in returns to the checkout, and Create an account is an outline button under Sign in
// (the old store's Issue 406), since a new shopper arrives there mid-purchase. A refusal comes
// back in the address by its key: a line under the field it is about, or a notice above the form,
// with the email filled in again and the password never. Once /login/ended has dropped a session
// Medusa refused, an information notice above the form says so (ADR 0094). In its place, a shopper
// who was signed out while paying reads that the payment is being checked (ADR 0204). A shopper already
// signed in never sees the form: the page sends them where Sign in would have (ADR 0133).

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
  const reads = [
    searchParams,
    readTypedEmail(),
    readPayingAttempt(),
    isSignedIn(),
    headers(),
  ] as const
  const [query, typedEmail, payingAttempt, signedIn, requestHeaders] = await Promise.all(reads)
  const returnTo = safeReturnPath(firstValue(query.next))
  // A shopper Medusa already names goes on to the page asked for, or to the account (ADR 0133).
  if (signedIn) redirect(returnTo)
  const refusal = refusalOf(SIGN_IN_REFUSALS, query.error)
  const answer = refusal ? SIGN_IN_REFUSALS[refusal] : null
  // The payment that this browser started, where signing in opens its own page: a link alone names none.
  const isPaying = payingAttempt !== undefined && returnTo === confirmingPagePath(payingAttempt)
  // The session's end shows only without a refusal. A signed-in shopper never gets this far, so a
  // link that carries it can't tell them otherwise.
  const ended = sessionEndedIn(query) ? SESSION_ENDED_NOTICE : null
  const notice = refusal ? null : isPaying ? PAYMENT_CHECKED_NOTICE : ended
  const checkingOut = returnTo === "/checkout"
  const heading = checkingOut ? HEADINGS.checkout : HEADINGS.plain
  const registerHref = registerPath(returnTo)
  const inAppBrowser = inAppBrowserOf(requestHeaders.get("user-agent"))
  // The notice above the form describes the password, which takes the focus after a failure. After
  // a Google sign-in that didn't finish it describes Continue with Google, which takes the focus.
  const noticeId = answer?.field === null ? "sign-in-refusal" : undefined
  const googleRefused = refusal === "google"
  // The typed email comes back only with a refusal, not on every visit to Sign in.
  const email = refusal ? (typedEmail ?? "") : ""
  return (
    <>
      <div>
        <h1 className="text-h1">{heading.title}</h1>
        <p className="mt-2 text-lead text-dust">{heading.lead}</p>
      </div>
      {refusal && answer?.field === null ? (
        <ThisVisit of={refusal}>
          <Notice kind="danger" id={noticeId}>
            <CircleAlertIcon aria-hidden="true" focusable="false" />
            <p>{answer.message}</p>
          </Notice>
        </ThisVisit>
      ) : null}
      {notice ? (
        <Notice kind="info">
          <InfoIcon aria-hidden="true" focusable="false" />
          <p>
            <span className="block font-bold">{notice.title}</span>{" "}
            <span className="block text-small">{notice.line}</span>
          </p>
        </Notice>
      ) : null}
      <GoogleSignIn
        returnTo={returnTo}
        inAppBrowser={inAppBrowser}
        or="or"
        refusalId={googleRefused ? noticeId : undefined}
      />
      <SignInForm
        // Next keeps the form of a page that was left, with a field as it was first drawn. A page drawn
        // for another email, or for none, as once somebody has signed in and out, begins it anew.
        key={email}
        next={returnTo}
        email={email}
        refusal={
          answer && {
            email: answer.field === "email" ? answer.message : undefined,
            password: answer.field === "password" ? answer.message : undefined,
            noticeId: googleRefused ? undefined : noticeId,
          }
        }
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
