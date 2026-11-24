import type { Metadata } from "next"
import Link from "next/link"

import { refusalMessage } from "@/lib/account"
import { signIn } from "@/lib/actions/account"
import { pageContainer } from "@/lib/layout"

// Sign in is for a person, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } }

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// A field's label: small and bold, above its field.
const LABEL = "block text-small font-bold"
// A field: cotton in a sutli edge, 52 px tall, with 16 px words so that a phone doesn't zoom in.
const FIELD =
  "mt-2 min-h-13 w-full min-w-0 rounded-sm border border-sutli bg-cotton px-4 py-2 text-body hover:border-dust"
// The store's filled button: haldi, a pill, 52 px tall and as wide as its form.
const BUTTON =
  "inline-flex min-h-13 w-full items-center justify-center rounded-pill border border-transparent bg-haldi px-8 py-2 font-bold text-kajal hover:bg-haldi-press active:bg-haldi-press"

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
            <label htmlFor="sign-in-email" className={LABEL}>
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
            <label htmlFor="sign-in-password" className={LABEL}>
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
          <button type="submit" className={BUTTON}>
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
