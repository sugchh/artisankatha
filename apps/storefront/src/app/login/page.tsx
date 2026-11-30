import type { Metadata } from "next"
import Link from "next/link"

import { rowButton } from "@/components/ui/button-variants"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"
import { refusalMessage } from "@/lib/account"
import { signIn } from "@/lib/actions/account"
import { pageContainer } from "@/lib/layout"

// Sign in is for a person, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } }

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// The store's one field, 8 px under its label.
const FIELD = `${inputStyles} mt-2`

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** Sign in: a form for a shopper's email and password. It posts to `signIn`. */
export default async function SignInPage({ searchParams }: Props) {
  const refusal = refusalMessage((await searchParams).error)
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-110 flex-col gap-6">
        <div>
          <h1 id="sign-in-heading" className="text-h1">
            Sign in
          </h1>
          <p className="mt-2 text-dust">See your orders and their invoices in one place.</p>
        </div>
        {refusal ? (
          <p
            id="sign-in-refusal"
            role="alert"
            className="rounded-sm bg-rani-soft px-4 py-3 font-bold"
          >
            {refusal}
          </p>
        ) : null}
        <form action={signIn} aria-labelledby="sign-in-heading" className="flex flex-col gap-5">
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
              autoFocus={refusal !== null}
              aria-describedby={refusal ? "sign-in-refusal" : undefined}
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor="sign-in-password" className={labelStyles}>
              Password
            </label>
            <input
              id="sign-in-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              aria-describedby={refusal ? "sign-in-refusal" : undefined}
              className={FIELD}
            />
          </div>
          <button type="submit" className={rowButton()}>
            Sign in
          </button>
        </form>
        <p className="text-center">
          New here? <Link href="/register">Create an account</Link>
        </p>
      </div>
    </div>
  )
}
