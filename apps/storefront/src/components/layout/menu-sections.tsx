import { UserRoundIcon } from "lucide-react"
import Link from "next/link"
import { connection } from "next/server"
import { Suspense } from "react"

import { AccountMark } from "@/components/layout/session-links"
import { readHeaderAccount, type HeaderAccount } from "@/lib/data/account"

// The menu's account row (DESIGN.md, Header icons): the menu's first row, over a 1 px jute rule
// above the navigation. Signed out, "Sign in" with the person icon. Signed in, the header's mark
// beside the first name, or "Your account" for an account with no first name, over what the
// account holds. It reads the header's account, which React's cache shares with the header in one
// render, so it costs no second read, and a session Medusa refuses reads as signed out here too.
// The header draws it on the server and hands it to the menu's island as a slot, so the drawer's
// code, fetched on demand, reads no cookie and holds no route of its own.

/** A row of the menu's own sections: 48 px, khadi under the pointer, its focus line inside. */
const ROW =
  "focus-inset flex min-h-12 items-center gap-3 px-5 text-body text-kajal no-underline hover:bg-khadi"

/** 4 px under the top row and 12 px over the rule. The navigation starts 8 px under the rule. */
const ACCOUNT_FRAME = "mt-1 mb-2 border-b-1 border-jute pb-3"

function SignInRow() {
  return (
    <Link href={{ pathname: "/login" }} className={`${ROW} font-medium`}>
      <UserRoundIcon size={20} className="size-5 shrink-0" focusable="false" />
      Sign in
    </Link>
  )
}

function AccountRow({ account }: { account: HeaderAccount }) {
  return (
    <Link href={{ pathname: "/account" }} className={ROW}>
      <AccountMark account={account} />
      <span className="flex min-w-0 flex-col">
        <span className="font-bold">{account.firstName ?? "Your account"}</span>
        <span className="text-small text-dust">Your orders, addresses and details</span>
      </span>
    </Link>
  )
}

/** The account's row as the session reads. Exported for the test, which calls it as the server does. */
export async function MenuAccountContent() {
  // The request first, then the cookie, as the header's section does.
  await connection()
  const account = await readHeaderAccount()
  return (
    <div className={ACCOUNT_FRAME}>
      {account ? <AccountRow account={account} /> : <SignInRow />}
    </div>
  )
}

/** The menu's first row, read at request time. Until then it is empty at its height. */
export function MenuAccount() {
  return (
    <Suspense
      fallback={
        <div className={ACCOUNT_FRAME}>
          <div className="min-h-12" />
        </div>
      }
    >
      <MenuAccountContent />
    </Suspense>
  )
}
