import { PASSWORD_HINT, PASSWORD_LENGTH, PASSWORD_LINK_MINUTES } from "@artisankatha/shared"
import { CircleAlertIcon, LockIcon } from "lucide-react"
import Link from "next/link"
import { connection } from "next/server"
import { cache } from "react"

import { PasswordField } from "@/components/auth/password-field"
import { SubmitButton } from "@/components/commerce/submit-button"
import { rowButton } from "@/components/ui/button-variants"
import { FieldError } from "@/components/ui/field-error"
import { idList } from "@/components/ui/form-fields"
import { labelStyles } from "@/components/ui/input-styles"
import { Notice } from "@/components/ui/notice"
import { saveResetPassword } from "@/lib/actions/password"
import { isSignedIn } from "@/lib/data/account"
import { isLinkDone, linkMark, readResetToken } from "@/lib/medusa/cookies"
import { OPENING_DEADLINE_MS } from "@/lib/medusa/request"
import { askAboutLink, resetClaimsOf, type LinkState } from "@/lib/password"
import { FORGOT_PATH, RESET_REFUSALS } from "@/lib/password-form"
import { refusalOf } from "@/lib/register-form"
import { reportFailure } from "@/lib/report"

// Reset (ADR 0131): the page a password link opens, once its route has moved the token into the
// reset cookie. Each time it is drawn it asks the backend what became of the link, which spends
// nothing (ADR 0196). A live one: "Choose a new password" for the link's email, the one field with
// the shared rule as its hint and what saving does, and Save password. One that was used, that a
// newer one replaced or whose time is over, or none at all: which of them it is, and the way on. When
// the backend doesn't answer, the form shows and Save decides. The form is drawn on the server and
// posts to a Server Function; a refusal comes back by its key.

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * The password link Reset is about: while it works, the email it is for and the mark that its form
 * names it by, or why it doesn't. It is the one this browser opened last, or whose Save was refused
 * since.
 */
type OpenedLink =
  | Readonly<{ state: "live"; email: string; mark: string }>
  | Readonly<{ state: Exclude<LinkState, "live"> }>

/**
 * What the backend says of a link, or `live` when it doesn't answer, for Save to decide. A link that
 * Save is done with is never live again, whoever says so.
 */
async function stateOf(token: string): Promise<LinkState> {
  const [done, state] = await Promise.all([
    isLinkDone(token),
    askAboutLink(token).catch((error: unknown) => {
      reportFailure("password_link_check_failed", error)
      return "live" as const
    }),
  ])
  return done && state === "live" ? "expired" : state
}

/** The password link Reset is about, asked about once in a render: its title and its page share it. */
export const readOpenedLink = cache(async (): Promise<OpenedLink> => {
  // The request first: Next.js refuses to read the clock while it prerenders.
  await connection()
  const token = await readResetToken()
  const claims = token ? resetClaimsOf(token, Date.now() / 1000) : null
  if (!token || !claims) return { state: "expired" }
  const state = await stateOf(token)
  return state === "live" ? { state, email: claims.email, mark: linkMark(token) } : { state }
})

/** Reset's heading for each state of its link, which is the page's title too. */
export const LINK_HEADINGS = {
  live: "Choose a new password",
  used: "This link has already been used",
  replaced: "This link has been replaced",
  expired: "This link has expired",
} as const satisfies Record<LinkState, string>

/** A way on from a link that can't be used: where it goes, and its words. */
type WayOn = Readonly<{ href: string; label: string }>

/** What Reset says under the heading of a link that can't be used. */
type LinkWords = Readonly<{ line: string; button?: WayOn; question: string; answer: WayOn }>

const NEW_LINK: WayOn = { href: FORGOT_PATH, label: "Send a new link" }

function linkWords(state: Exclude<LinkState, "live">, signedIn: boolean): LinkWords {
  const wayIn: WayOn = signedIn
    ? { href: "/account", label: "Go to your account" }
    : { href: "/login", label: "Sign in" }
  switch (state) {
    case "used":
      return {
        line: signedIn
          ? "A link works once. Your new password is saved, and you're signed in."
          : "A link works once. Your new password is already saved, so sign in with it.",
        button: wayIn,
        question: signedIn ? "Want to change it again?" : "Forgot your new password?",
        answer: NEW_LINK,
      }
    case "replaced":
      // No main button: another link would end the good one that waits in the shopper's inbox.
      return {
        line: "We've sent you a newer one, and only that one works. Open our latest email to use it.",
        question: "Can't find it?",
        answer: NEW_LINK,
      }
    case "expired":
      return {
        line: `A link works once, within ${PASSWORD_LINK_MINUTES} minutes. Ask for a new one and use it soon.`,
        button: NEW_LINK,
        question: "Saved your new password already?",
        answer: wayIn,
      }
  }
}

/**
 * Whether the shopper is signed in, from the read the header shares, or no when Medusa doesn't say so
 * in the time a page that opens may wait: the ways on still lead there.
 */
const isSignedInSoon = () =>
  Promise.race([
    isSignedIn(),
    new Promise<boolean>((resolve) => setTimeout(resolve, OPENING_DEADLINE_MS, false)),
  ])

/** Reset's column, read at request time. */
export async function ResetPasswordForm({ searchParams }: { searchParams: SearchParams }) {
  // The request first, as below: nothing is timed while Next.js prerenders.
  await connection()
  // Asked beside the link, so that the two never wait one after the other.
  const signedIn = isSignedInSoon()
  const [query, link] = await Promise.all([searchParams, readOpenedLink()])

  if (link.state !== "live") {
    const { line, button, question, answer } = linkWords(
      link.state,
      // A replaced link's words are the same for everyone.
      link.state !== "replaced" && (await signedIn)
    )
    return (
      <>
        <div>
          <h1 className="text-h1">{LINK_HEADINGS[link.state]}</h1>
          <p className="mt-2 text-lead text-dust">{line}</p>
        </div>
        {button ? (
          <Link href={button.href} className={rowButton()}>
            {button.label}
          </Link>
        ) : null}
        <p>
          {question} <Link href={answer.href}>{answer.label}</Link>
        </p>
      </>
    )
  }

  const refusal = refusalOf(RESET_REFUSALS, query.error)
  const answer = refusal ? RESET_REFUSALS[refusal] : null
  const passwordError = answer?.field === "password" ? answer.message : undefined
  const failed = answer?.field === null ? answer.message : undefined

  return (
    <>
      <div>
        <h1 id="reset-heading" className="text-h1">
          {LINK_HEADINGS.live}
        </h1>
        <p className="mt-2 text-lead text-dust">
          For <span className="font-bold wrap-anywhere text-kajal">{link.email}</span>.
        </p>
      </div>
      {failed ? (
        <Notice kind="danger" id="reset-failed">
          <CircleAlertIcon aria-hidden="true" focusable="false" />
          <p>{failed}</p>
        </Notice>
      ) : null}
      <form
        action={saveResetPassword}
        aria-labelledby="reset-heading"
        className="flex flex-col gap-5"
      >
        {/* The link this form saves through: another tab may open another person's (ADR 0196). */}
        <input type="hidden" name="link" value={link.mark} />
        {/* The account's email for a password manager, which saves the new password under it. */}
        <input type="email" autoComplete="username" value={link.email} readOnly hidden />
        <div>
          <label htmlFor="reset-password" className={labelStyles}>
            New password
          </label>
          <PasswordField
            id="reset-password"
            autoComplete="new-password"
            minLength={PASSWORD_LENGTH.min}
            maxLength={PASSWORD_LENGTH.max}
            autoFocus={passwordError !== undefined || failed !== undefined}
            invalid={passwordError !== undefined}
            describedBy={idList(
              failed && "reset-failed",
              "reset-password-hint",
              passwordError && "reset-password-error"
            )}
          />
          <p id="reset-password-hint" className="mt-2 text-small text-dust">
            {PASSWORD_HINT}
          </p>
          {passwordError ? (
            <FieldError id="reset-password-error">{passwordError}</FieldError>
          ) : null}
        </div>
        <Notice kind="info">
          <LockIcon aria-hidden="true" focusable="false" />
          <p>Saving it signs you out on every other phone and computer.</p>
        </Notice>
        <SubmitButton waiting="Saving" className={rowButton()}>
          Save password
        </SubmitButton>
      </form>
    </>
  )
}
