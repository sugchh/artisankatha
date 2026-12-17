import { LogOutIcon, MapPinIcon, ShoppingBagIcon, UserRoundIcon } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"

import { pillLink } from "@/components/ui/button-variants"
import { signOut } from "@/lib/actions/account"
import { pageFrame } from "@/lib/layout"

// The account's frame (ADR 0136; DESIGN.md "The account's frame"): the account nav and the page.
// Below 1,440 px the nav is a row of pills over the page, wrapping rather than scrolling so no
// focus ring is cut, the current pill edged in kajal. From 1,440 px it is a sidebar of pill-shaped
// links with their icons, the current one on khadi, and under a 1 px jute rule Sign out, drawn as
// they are with its own icon. Below 1,440 px Sign out is the last section of Your details, so no
// page ends with it and every width offers it once. The current pill is the page itself on the
// nav's own pages, and on an order's page or an address's form the section the page is in.
// Everything here is in the static shell: each page reads the session in its own section.

const ACCOUNT_NAV = [
  { key: "orders", label: "Orders", href: "/account", Icon: ShoppingBagIcon },
  { key: "addresses", label: "Addresses", href: "/account/addresses", Icon: MapPinIcon },
  { key: "details", label: "Your details", href: "/account/details", Icon: UserRoundIcon },
] as const

type AccountPage = (typeof ACCOUNT_NAV)[number]["key"]

const NAV_LINK = `${pillLink} shrink-0 aria-[current]:border-kajal aria-[current]:font-bold xl:min-h-12 xl:w-full xl:gap-3 xl:border-transparent xl:px-5 xl:aria-[current]:border-transparent xl:aria-[current]:bg-khadi`

/**
 * Sign out: a form that posts, so it works before any script runs. The sidebar and Your details
 * each give it their look, and the sidebar its 20 px icon, as its links have theirs.
 */
export function SignOut({
  className,
  icon = false,
}: Readonly<{ className: string; icon?: boolean }>) {
  return (
    <form action={signOut}>
      <button type="submit" className={className}>
        {icon ? (
          <LogOutIcon size={20} className="hidden size-5 xl:block" aria-hidden="true" />
        ) : null}
        Sign out
      </button>
    </form>
  )
}

export function AccountShell({
  current,
  within = false,
  children,
}: Readonly<{
  current: AccountPage
  /** The page is one inside the current section, an order's or an address's, not the nav's own. */
  within?: boolean
  children: ReactNode
}>) {
  return (
    <div className={pageFrame}>
      <div className="flex flex-col gap-8 xl:flex-row xl:items-start xl:gap-16">
        <div className="xl:w-64 xl:shrink-0 xl:pt-6">
          <nav aria-label="Your account">
            <ul className="flex flex-wrap gap-2 xl:flex-col xl:gap-1">
              {ACCOUNT_NAV.map(({ key, label, href, Icon }) => (
                <li key={key} className="flex">
                  <Link
                    href={href}
                    aria-current={key === current ? (within ? "true" : "page") : undefined}
                    className={NAV_LINK}
                  >
                    <Icon size={20} className="hidden size-5 xl:block" aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-3 hidden border-t-1 border-jute pt-3 xl:block">
            <SignOut className={NAV_LINK} icon />
          </div>
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  )
}
