import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { buttonVariants } from "@/components/ui/button-variants"
import { signOut } from "@/lib/actions/account"
import { recheckSessionPath } from "@/lib/auth-return-path"
import { readCustomer } from "@/lib/data/account"
import { pageContainer } from "@/lib/layout"

// An account belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Your account", robots: { index: false, follow: false } }

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The account page: who is signed in, and Sign out. Anyone else goes to Sign in. */
export default async function AccountPage() {
  const customer = await readCustomer()
  if (!customer) redirect(recheckSessionPath("/account"))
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
        <button type="submit" className={buttonVariants({ variant: "ringed" })}>
          Sign out
        </button>
      </form>
    </div>
  )
}
