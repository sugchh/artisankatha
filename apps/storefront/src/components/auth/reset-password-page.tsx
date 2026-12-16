import { PASSWORD_HINT, PASSWORD_LENGTH, PASSWORD_LINK_MINUTES } from "@artisankatha/shared"
import { CircleAlertIcon, LockIcon } from "lucide-react"
import Link from "next/link"
import { connection } from "next/server"

import { PasswordField } from "@/components/auth/password-field"
import { rowButton } from "@/components/ui/button-variants"
import { FieldError } from "@/components/ui/field-error"
import { idList } from "@/components/ui/form-fields"
import { labelStyles } from "@/components/ui/input-styles"
import { Notice } from "@/components/ui/notice"
import { saveResetPassword } from "@/lib/actions/password"
import { readResetToken } from "@/lib/medusa/cookies"
import { resetClaimsOf } from "@/lib/password"
import { FORGOT_PATH, RESET_REFUSALS } from "@/lib/password-form"
import { refusalOf } from "@/lib/register-form"

// Reset (ADR 0131): the page a password link opens, once its route has moved the token into the
// reset cookie. While the token's 15 minutes run, "Choose a new password" for the link's email,
// the one field with the shared rule as its hint and what saving does, and Save password. A link
// past its time, a spent one or none: the link has expired, with a way to ask for a new one.
// Whether the token is still good is the backend's to say when the password is saved. The form is
// drawn on the server and posts to a Server Function; a refusal comes back by its key.

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** The email of the password link this browser opened, while its 15 minutes run, read at this request. */
export async function liveLink(): Promise<Readonly<{ email: string }> | null> {
  // The request first: Next.js refuses to read the clock while it prerenders.
  await connection()
  const token = await readResetToken()
  return token ? resetClaimsOf(token, Date.now() / 1000) : null
}

/** Reset's column, read at request time. */
export async function ResetPasswordForm({ searchParams }: { searchParams: SearchParams }) {
  const [query, link] = await Promise.all([searchParams, liveLink()])

  if (!link) {
    return (
      <>
        <div>
          <h1 className="text-h1">This link has expired</h1>
          <p className="mt-2 text-lead text-dust">
            A link works once, within {PASSWORD_LINK_MINUTES} minutes. Ask for a new one and use it
            soon.
          </p>
        </div>
        <Link href={FORGOT_PATH} className={rowButton()}>
          Send a new link
        </Link>
        <p>
          Saved your new password already? <Link href="/login">Sign in</Link>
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
          Choose a new password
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
        <button type="submit" className={rowButton()}>
          Save password
        </button>
      </form>
    </>
  )
}
