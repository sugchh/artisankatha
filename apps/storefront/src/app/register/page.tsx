import type { Metadata } from "next"
import Link from "next/link"

import { NAME_MAX, PASSWORD_LENGTH, refusalMessage } from "@/lib/account"
import { register } from "@/lib/actions/account"
import { pageContainer } from "@/lib/layout"

// Register is for a person, so a search engine is asked to leave this page out.
export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false, follow: false },
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// A field's label: small and bold, above its field.
const LABEL = "block text-small font-bold"
// A field: cotton in a sutli edge, 52 px tall, with 16 px words so that a phone doesn't zoom in.
const FIELD =
  "mt-2 min-h-13 w-full min-w-0 rounded-sm border border-sutli bg-cotton px-4 py-2 text-body hover:border-dust"
// The store's filled button: haldi, a pill, 52 px tall and as wide as its form.
const BUTTON =
  "inline-flex min-h-13 w-full items-center justify-center rounded-pill border border-transparent bg-haldi px-8 py-2 font-bold text-kajal hover:bg-haldi-press active:bg-haldi-press"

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
              <label htmlFor="register-first-name" className={LABEL}>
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
              <label htmlFor="register-last-name" className={LABEL}>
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
            <label htmlFor="register-email" className={LABEL}>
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
            <label htmlFor="register-password" className={LABEL}>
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
          <button type="submit" className={BUTTON}>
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
