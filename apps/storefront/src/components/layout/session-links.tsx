import { pieces } from "@artisankatha/shared"
import { CheckIcon, ShoppingBagIcon, UserRoundIcon } from "lucide-react"
import Link from "next/link"
import { connection } from "next/server"
import { Suspense } from "react"

import { readHeaderAccount, type HeaderAccount } from "@/lib/data/account"
import { readBagOrNone } from "@/lib/data/bag"
import { headerIcon, headerIconPlace } from "@/lib/layout"

// The header's account link and bag (DESIGN.md, Header icons): icons alone at every width, in
// 44 px plain circles, each named for a screen reader.
// - The bag: the outline, named "Bag". While it holds pieces, a haldi badge counts them and the
//   link is named "Bag, 2 pieces". Never a live region: a change to the bag is announced where it
//   was made. A read that fails shows no count.
// - The account: the person outline, named "Sign in". Signed in, the neem disc with the first
//   name's initial, named "Account"; for an account with no first name, the outline with a neem
//   tick where the bag's count sits.
// Both read cookies, so they are a section of their own: the header is drawn first, with an empty
// 44 px place and the empty bag, and the section replaces them when its reads answer. The badges
// sit over the icons, so nothing in the header moves. The place is never the outline, so a
// signed-in shopper is never told they are signed out while the session is read.

/** A badge at an icon's top right, 20 px tall, with a transparent edge that forced colours paint. */
const ICON_BADGE =
  "absolute -top-2 -right-2 inline-flex h-5 min-w-5 items-center justify-center rounded-pill border border-transparent"

/** The account's mark: the person outline signed out; signed in, the initial or a tick. */
export function AccountMark({ account }: { account: HeaderAccount | null }) {
  return account?.initial ? (
    <span
      aria-hidden="true"
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-pill border border-transparent bg-neem text-body leading-none font-bold text-cotton"
    >
      {account.initial}
    </span>
  ) : (
    <span className="relative inline-flex shrink-0">
      <UserRoundIcon size={24} className="size-6" focusable="false" />
      {account ? (
        <span aria-hidden="true" className={`${ICON_BADGE} bg-neem text-cotton`}>
          <CheckIcon size={12} strokeWidth={3} className="size-3" focusable="false" />
        </span>
      ) : null}
    </span>
  )
}

function AccountLink({ account }: { account: HeaderAccount | null }) {
  return (
    <Link
      href={{ pathname: account ? "/account" : "/login" }}
      aria-label={account ? "Account" : "Sign in"}
      className={headerIcon}
    >
      <AccountMark account={account} />
    </Link>
  )
}

function BagLink({ count }: { count: number }) {
  return (
    <Link
      href={{ pathname: "/bag" }}
      aria-label={count > 0 ? `Bag, ${pieces(count)}` : "Bag"}
      className={headerIcon}
    >
      <span className="relative inline-flex">
        <ShoppingBagIcon size={24} className="size-6" focusable="false" />
        {count > 0 ? (
          <span
            aria-hidden="true"
            className={`${ICON_BADGE} bg-haldi px-1 text-label leading-5 text-kajal`}
          >
            {count}
          </span>
        ) : null}
      </span>
    </Link>
  )
}

/** The account link and the bag with its count. Exported for the test, which calls it as the server does. */
export async function SessionLinksContent() {
  // The request first, then the cookies: connection() tells Next.js that this section waits for a
  // shopper's request, so nothing draws it ahead of one, at a build or in a prerender.
  await connection()
  const [bag, account] = await Promise.all([readBagOrNone(), readHeaderAccount()])
  return (
    <>
      <AccountLink account={account} />
      <BagLink count={bag?.count ?? 0} />
    </>
  )
}

/** The header's request-time section, with the same boxes in its place until it arrives. */
export function SessionLinks() {
  return (
    <Suspense
      fallback={
        <>
          <span aria-hidden="true" className={headerIconPlace} />
          <BagLink count={0} />
        </>
      }
    >
      <SessionLinksContent />
    </Suspense>
  )
}
