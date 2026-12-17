import {
  FORGOT_TURNSTILE_ACTION,
  PASSWORD_LINK_MINUTES,
  indianMobileDigits,
} from "@artisankatha/shared"
import { CheckIcon, CircleAlertIcon, LockIcon, MailCheckIcon } from "lucide-react"
import Link from "next/link"
import { Suspense, type ReactNode } from "react"

import { AccountShell, SignOut } from "@/components/account/account-shell"
import { GoogleG } from "@/components/auth/google-g"
import { SubmitButton } from "@/components/commerce/submit-button"
import { TurnstileWidget } from "@/components/commerce/turnstile-widget"
import { FocusedNotice } from "@/components/feedback/focused-notice"
import { buttonVariants, formButton } from "@/components/ui/button-variants"
import { TextField, type FieldSpec } from "@/components/ui/form-fields"
import { labelStyles } from "@/components/ui/input-styles"
import { Notice } from "@/components/ui/notice"
import { Skeleton, SkeletonField, SkeletonLine } from "@/components/ui/skeleton"
import { saveDetails } from "@/lib/actions/account"
import { changePassword } from "@/lib/actions/password"
import { GOOGLE_CONNECT_PATH } from "@/lib/google-sign-in"
import {
  GOOGLE_CONNECT_FAILED,
  SECURITY_CHECK_UNAVAILABLE,
  connectGoogleFor,
  googleOtherEmail,
} from "@/lib/copy"
import { readAccount, readForAccount, readSignInMethods } from "@/lib/data/account"
import {
  DETAILS_PATH,
  DETAILS_REFUSALS,
  googleRefusalOf,
  passwordStepOf,
  passwordStepPath,
  type GoogleRefusal,
  type PasswordStep,
} from "@/lib/details-form"
import { env } from "@/lib/env"
import { card, formEnd } from "@/lib/layout"
import { FORGOT_REFUSALS } from "@/lib/password-form"
import { firstValue, refusalOf } from "@/lib/register-form"

// Your details (DESIGN.md "The account's frame and Your details"; ADR 0136): the account nav, "Your
// details" and "Your data" in the static shell, and at request time the account and the ways it
// signs in, read together. Name and phone is a form drawn on the server that posts to saveDetails,
// whose answer comes back in the address by its key. The email is read-only, with its line. How
// you sign in lists Google, connected or not, and a Password row only for an account that has one.
// Its Change password is a plain link to the row's own step, so Cloudflare's security check loads
// only once it is asked for: the email the link goes to, the check and Send the link, which asks
// the backend's password reset for the account's own email; then the answer in the row. Pressed,
// Save changes and Send the link say "Saving" and "Sending" and take no second press. The focus
// goes where the page changed: into the step as it opens, to Connect Google after a run that didn't
// join it, and to the answer after a save or a sent link. Each section's h2 takes the h3 role, as
// an order page's do. Below 1,440 px the page ends with Sign out: who is signed in in this browser,
// and the frame's Sign out form. From 1,440 px the sidebar holds Sign out and the section is
// hidden.

type SearchParams = Promise<Record<string, string | string[] | undefined>>

const SECTION = "flex flex-col gap-5"
// A way in's card: the mark and the words in a row of their own, which never parts, and the action
// at the card's end, under the words once they can't keep 15rem beside the 24 px mark. The action
// stands 40 px in, the mark and its gap, so under the words it starts where they do, and it is never
// wider than what is left of the row: its words wrap rather than run out of the card.
const ROW = `${card} flex flex-wrap items-center gap-x-4 gap-y-3`
const ROW_HEAD = "flex min-w-0 grow basis-70 items-center gap-4"
const ROW_TEXT = "flex min-w-0 flex-1 flex-col gap-0.5"
const ROW_ACTION = "ml-10 max-w-[calc(100%-2.5rem)]"

// The email in a read-only field's look: text that wraps, since an input can't, and a long email
// with the text enlarged would be cut short (WCAG 1.4.4).
const READ_ONLY_VALUE =
  "flex min-h-13 w-full min-w-0 items-center rounded-sm border border-sutli bg-khadi px-4 py-2 text-body text-kajal wrap-anywhere"

const NAMES: readonly FieldSpec<"first_name" | "last_name">[] = [
  { name: "first_name", label: "First name", autoComplete: "given-name" },
  // Google gives some accounts no last name.
  { name: "last_name", label: "Last name", autoComplete: "family-name", optional: true },
]

/** The account's mobile number: "+91" in its khadi cell, then the ten digits, or none. */
const PHONE: FieldSpec<"phone"> = {
  name: "phone",
  label: "Mobile number",
  autoComplete: "tel-national",
  type: "tel",
  inputMode: "numeric",
  prefix: "+91",
  digits: true,
  optional: true,
  help: "Filled in for you at checkout. Each address keeps its own number for the courier.",
}

export function AccountDetailsPage({ searchParams }: Readonly<{ searchParams: SearchParams }>) {
  return (
    <AccountShell current="details">
      <div className="flex max-w-measure flex-col gap-12 xl:pt-6">
        <h1 className="text-h1 text-kajal">Your details</h1>
        <Suspense fallback={<DetailsSkeleton />}>
          <AccountDetails searchParams={searchParams} />
        </Suspense>
        <section aria-labelledby="details-data" className="flex flex-col gap-3">
          <h2 id="details-data" className="text-h3 text-kajal">
            Your data
          </h2>
          <p className="text-body text-kajal">
            To close your account, or for a copy of what we hold about you,{" "}
            <Link href="/help">write to us</Link>. Your invoices stay on our books for the GST
            period either way.
          </p>
        </section>
        <section aria-labelledby="details-sign-out" className="flex flex-col gap-3 xl:hidden">
          <h2 id="details-sign-out" className="text-h3 text-kajal">
            Sign out
          </h2>
          <Suspense fallback={<SignedInAsSkeleton />}>
            <SignedInAs />
          </Suspense>
          <SignOut className={`${buttonVariants({ variant: "ringed" })} max-w-full`} />
        </section>
      </div>
    </AccountShell>
  )
}

/** Who is signed in, for Sign out's section, from the account read the form shares in a render. */
export async function SignedInAs() {
  const account = await readForAccount(DETAILS_PATH, readAccount)
  return (
    <p className="text-body text-kajal">
      You&apos;re signed in as <span className="wrap-anywhere">{account.email}</span> in this
      browser.
    </p>
  )
}

/** The sections read at request time: exported for the test, which calls it as the server does. */
export async function AccountDetails({ searchParams }: Readonly<{ searchParams: SearchParams }>) {
  const [query, { account, methods }] = await Promise.all([
    searchParams,
    readForAccount(DETAILS_PATH, async (session) => {
      const [account, methods] = await Promise.all([
        readAccount(session),
        readSignInMethods(session),
      ])
      return { account, methods }
    }),
  ])
  const refusal = refusalOf(DETAILS_REFUSALS, query.details)
  const answer = refusal ? DETAILS_REFUSALS[refusal] : null
  const errorOf = (name: string) => (answer?.field === name ? answer.message : undefined)

  return (
    <>
      <section aria-labelledby="details-names" className={SECTION}>
        <h2 id="details-names" className="text-h3 text-kajal">
          Name and phone
        </h2>
        {firstValue(query.details) === "saved" ? (
          <FocusedNotice kind="success">
            <CheckIcon aria-hidden="true" focusable="false" />
            <p>Your details are saved.</p>
          </FocusedNotice>
        ) : null}
        {answer?.field === null ? <RefusalNotice>{answer.message}</RefusalNotice> : null}
        <form action={saveDetails} aria-labelledby="details-names" className="flex flex-col gap-6">
          <div className="grid gap-6 md:grid-cols-2 md:gap-x-4">
            {NAMES.map((spec) => (
              <TextField
                key={spec.name}
                spec={spec}
                id={`details-${spec.name}`}
                value={account[spec.name]}
                error={errorOf(spec.name)}
                autoFocus={answer?.field === spec.name}
              />
            ))}
          </div>
          <TextField
            spec={PHONE}
            id="details-phone"
            value={account.phone ? indianMobileDigits(account.phone) : ""}
            error={errorOf("phone")}
            autoFocus={answer?.field === "phone"}
          />
          <SubmitButton waiting="Saving" className={formButton()}>
            Save changes
          </SubmitButton>
        </form>
      </section>

      <section aria-labelledby="details-email" className={SECTION}>
        <h2 id="details-email" className="text-h3 text-kajal">
          Email
        </h2>
        <div>
          <dl>
            <dt className={labelStyles}>Email on the account</dt>
            <dd className={`${READ_ONLY_VALUE} mt-2`}>{account.email}</dd>
          </dl>
          <p className="mt-2 text-small text-dust">
            Order emails and password links go here. You can&apos;t change this email.
          </p>
        </div>
      </section>

      <section aria-labelledby="details-sign-in" className={SECTION}>
        <h2 id="details-sign-in" className="text-h3 text-kajal">
          How you sign in
        </h2>
        <ul className="flex flex-col gap-3">
          <GoogleRow
            email={account.email}
            connected={methods.google}
            answer={googleRefusalOf(query.google)}
          />
          {methods.password ? (
            <PasswordRow email={account.email} step={passwordStepOf(query.password)} />
          ) : null}
        </ul>
      </section>
    </>
  )
}

/** A refusal above what it is about: the danger notice, an alert a screen reader hears at once. */
function RefusalNotice({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <Notice kind="danger">
      <CircleAlertIcon aria-hidden="true" focusable="false" />
      <p>{children}</p>
    </Notice>
  )
}

// Google's row: connected, or Connect Google, a plain link and never Next.js's Link, whose prefetch
// would start a sign-in on its own, to /login/google as a connect run, which returns here. The line
// that describes it names the account's email, the Google account to choose. Back from a run with
// another email, or one that didn't finish, the row's answer says so under it and the focus is on
// Connect Google again. A connected row shows none.
function GoogleRow({
  email,
  connected,
  answer,
}: Readonly<{ email: string; connected: boolean; answer: GoogleRefusal | null }>) {
  const shown = connected ? null : answer
  return (
    <li className={ROW}>
      <div className={ROW_HEAD}>
        {/* Google's own G, at the row's 24 px, on the card's cotton. */}
        <span className="flex shrink-0 [&>svg]:size-6">
          <GoogleG />
        </span>
        <div className={ROW_TEXT}>
          <p className="text-body font-bold text-kajal">Google</p>
          <p id="details-google" className="text-small wrap-break-word text-dust">
            {connected
              ? `Signs you in as ${email}.`
              : shown === "other_email"
                ? "Not used yet."
                : `Not used yet. ${connectGoogleFor(email)}`}
          </p>
        </div>
      </div>
      {connected ? (
        <p className={`${ROW_ACTION} flex items-center gap-1.5 text-body text-kajal`}>
          <CheckIcon size={20} className="size-5 text-neem" aria-hidden="true" focusable="false" />
          Connected
        </p>
      ) : (
        <a
          href={GOOGLE_CONNECT_PATH}
          aria-describedby={shown ? "details-google details-google-answer" : "details-google"}
          // Back from a run that didn't join Google, the focus goes where the page changed.
          autoFocus={shown !== null}
          className={`${buttonVariants({ variant: "ringed" })} ${ROW_ACTION}`}
        >
          Connect Google
        </a>
      )}
      {shown ? (
        <div id="details-google-answer" className="basis-full">
          <RefusalNotice>
            {shown === "other_email" ? (
              // A long email breaks anywhere rather than run out of the notice.
              <span className="wrap-anywhere">{googleOtherEmail(email)}</span>
            ) : (
              GOOGLE_CONNECT_FAILED
            )}
          </RefusalNotice>
        </div>
      ) : null}
    </li>
  )
}

function PasswordRow({ email, step }: Readonly<{ email: string; step: PasswordStep | null }>) {
  const refused = step && step !== "change" && step !== "sent" ? FORGOT_REFUSALS[step] : null
  const { turnstileSiteKey } = env().public
  return (
    <li className={ROW}>
      <div className={ROW_HEAD}>
        <LockIcon
          size={24}
          className="size-6 shrink-0 text-kajal"
          aria-hidden="true"
          focusable="false"
        />
        <div className={ROW_TEXT}>
          <p id="details-password" className="text-body font-bold text-kajal">
            Password
          </p>
          <p className="text-small text-dust">
            We&apos;ll email you a link to choose a new one. Saving it signs you out everywhere
            else.
          </p>
        </div>
      </div>
      {step === null ? (
        <Link
          href={passwordStepPath("change")}
          scroll={false}
          className={`${buttonVariants({ variant: "ringed" })} ${ROW_ACTION}`}
        >
          Change password
        </Link>
      ) : null}
      {step === "sent" ? (
        <div className="basis-full">
          <FocusedNotice kind="success">
            <MailCheckIcon aria-hidden="true" focusable="false" />
            <p className="text-kajal">
              A link to choose a new password is on its way to{" "}
              <span className="font-bold wrap-anywhere">{email}</span>. It works for{" "}
              {PASSWORD_LINK_MINUTES} minutes.
            </p>
          </FocusedNotice>
        </div>
      ) : null}
      {step === "change" || refused ? (
        <form
          action={changePassword}
          aria-labelledby="details-password"
          className="flex basis-full flex-col gap-4"
        >
          {refused ? <RefusalNotice>{refused.message}</RefusalNotice> : null}
          <p id="details-password-to" className="text-body text-kajal">
            The link goes to <span className="font-bold wrap-anywhere">{email}</span>.
          </p>
          {/* Without a site key, a development store shows no check (ADR 0135). */}
          {turnstileSiteKey ? (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              action={FORGOT_TURNSTILE_ACTION}
              unavailable={SECURITY_CHECK_UNAVAILABLE}
            />
          ) : null}
          <div className={formEnd}>
            <SubmitButton
              waiting="Sending"
              // The step took the place of the link that opened it: the focus moves into it.
              autoFocus
              aria-describedby="details-password-to"
              className={formButton("outline")}
            >
              Send the link
            </SubmitButton>
            <Link
              href={DETAILS_PATH}
              scroll={false}
              className={buttonVariants({ variant: "link" })}
            >
              Cancel
            </Link>
          </div>
        </form>
      ) : null}
    </li>
  )
}

/**
 * The three sections to come, in their shapes (DESIGN.md, Skeletons): each heading's bar; the names,
 * side by side from 768 px, and the mobile number with its help, over Save changes; the email's
 * label and box with its line; and a card for each way in, its action under its words below 768 px
 * and beside them from there.
 */
function DetailsSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-12">
      <span className="sr-only">Loading your details</span>
      <div className={SECTION}>
        <SkeletonLine text="text-h3" width="w-36" />
        <div className="flex flex-col gap-6">
          <div className="grid gap-6 md:grid-cols-2 md:gap-x-4">
            <SkeletonField />
            <SkeletonField />
          </div>
          <SkeletonField>
            <SkeletonLine text="text-small" width="w-full" className="mt-2" />
            <SkeletonLine text="text-small" width="w-32" className="md:hidden" />
          </SkeletonField>
          <Skeleton className="h-11 w-full rounded-pill md:w-37" />
        </div>
      </div>
      <div className={SECTION}>
        <SkeletonLine text="text-h3" width="w-14" />
        <SkeletonField>
          <SkeletonLine text="text-small" width="w-full" className="mt-2" />
          <SkeletonLine text="text-small" width="w-24" className="md:hidden" />
        </SkeletonField>
      </div>
      <div className={SECTION}>
        <SkeletonLine text="text-h3" width="w-36" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-41.25 w-full rounded-md md:h-27.25" />
          <Skeleton className="h-41.25 w-full rounded-md md:h-27.25" />
        </div>
      </div>
    </div>
  )
}

/** Who is signed in: two lines of Body below 768 px, where the sentence wraps, and one from there. */
function SignedInAsSkeleton() {
  return (
    <div>
      <SkeletonLine text="text-body" width="w-full md:w-104" />
      <SkeletonLine text="text-body" width="w-40" className="md:hidden" />
    </div>
  )
}
