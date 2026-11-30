import type { Metadata } from "next"
import Link from "next/link"

import { rowButton } from "@/components/ui/button-variants"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"
import { NAME_MAX, PASSWORD_LENGTH, refusalMessage } from "@/lib/account"
import { register } from "@/lib/actions/account"
import { pageContainer } from "@/lib/layout"

// Register is for a person, so a search engine is asked to leave this page out.
export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false, follow: false },
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// The store's one field, 8 px under its label.
const FIELD = `${inputStyles} mt-2`

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** Register: a form for a shopper's names, email and new password. It posts to `register`. */
export default async function RegisterPage({ searchParams }: Props) {
  const refusal = refusalMessage((await searchParams).error)
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-110 flex-col gap-6">
        <div>
          <h1 id="register-heading" className="text-h1">
            Create an account
          </h1>
          <p className="mt-2 text-dust">Keep your orders, invoices and addresses in one place.</p>
        </div>
        {refusal ? (
          <p
            id="register-refusal"
            role="alert"
            className="rounded-sm bg-rani-soft px-4 py-3 font-bold"
          >
            {refusal}
          </p>
        ) : null}
        <form action={register} aria-labelledby="register-heading" className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="register-first-name" className={labelStyles}>
                First name
              </label>
              <input
                id="register-first-name"
                name="first_name"
                autoComplete="given-name"
                required
                maxLength={NAME_MAX}
                className={FIELD}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="register-last-name" className={labelStyles}>
                Last name
              </label>
              <input
                id="register-last-name"
                name="last_name"
                autoComplete="family-name"
                required
                maxLength={NAME_MAX}
                className={FIELD}
              />
            </div>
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
              autoFocus={refusal !== null}
              aria-describedby={refusal ? "register-refusal" : undefined}
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor="register-password" className={labelStyles}>
              Password
            </label>
            <input
              id="register-password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={PASSWORD_LENGTH.min}
              maxLength={PASSWORD_LENGTH.max}
              aria-describedby="register-password-hint"
              className={FIELD}
            />
            <p id="register-password-hint" className="mt-2 text-small text-dust">
              {PASSWORD_LENGTH.min} to {PASSWORD_LENGTH.max} characters.
            </p>
          </div>
          <button type="submit" className={rowButton()}>
            Create account
          </button>
        </form>
        <p className="text-center">
          Already have an account? <Link href="/login">Sign in</Link>
        </p>
      </div>
    </div>
  )
}
