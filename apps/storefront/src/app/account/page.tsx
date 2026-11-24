import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { signOut } from "@/lib/actions/account"
import { readCustomer } from "@/lib/data/account"
import { pageContainer } from "@/lib/layout"

// An account belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Your account", robots: { index: false, follow: false } }

// The store's quiet button: a kajal edge, a pill, 44 px tall.
const QUIET_BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-pill border border-kajal px-6 py-2 font-bold text-kajal hover:bg-khadi active:bg-khadi"

/** The account page: who is signed in, and Sign out. Anyone else goes to Sign in. */
export default async function AccountPage() {
  const customer = await readCustomer()
  if (!customer) redirect("/login")
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">Your account</h1>
      <p className="mt-4 max-w-measure text-lead">
        You&apos;re signed in as {customer.name},{" "}
        <span className="wrap-anywhere">{customer.email}</span>.
      </p>
      <p className="mt-8">
        <Link href="/shop">See all pieces</Link>
      </p>
      {/* A form that posts, never a link: a link's GET must change nothing. */}
      <form action={signOut} className="mt-8">
        <button type="submit" className={QUIET_BUTTON}>
          Sign out
        </button>
      </form>
    </div>
  )
}
