import type { NavItem } from "@/components/layout/navigation"

// Which row of the navigation is the page shown, read from the path and the query. An item is the
// page when the path is its own and the query holds each value its link sets, or when the path is
// inside the item's section (a craft's page will be Crafts of India's). Of several, the most
// specific wins: the item's own path over a section, then the item whose link sets more of the
// query, so /shop?price=under-1000 will be Gifts under ₹1,000 and not New in. The header's row and
// the menu run this in the browser, so it imports nothing but a type.

/** The address's query, as the router's read-only search params give it. */
type Search = Pick<URLSearchParams, "getAll">

// A rank above any count of query values a link could set, so the item's own path always outranks
// a section.
const OWN_PATH = 100

/** How closely an item names the page: null for not at all, higher for more specific. */
function rank(item: NavItem, pathname: string, search: Search): number | null {
  const own = pathname === item.href.pathname
  if (!own && !(item.section !== undefined && pathname.startsWith(item.section))) return null
  const query = Object.entries(item.href.query ?? {})
  const held = query.every(([key, value]) => search.getAll(key).includes(String(value)))
  if (!held) return null
  return (own ? OWN_PATH : 0) + query.length
}

/** The item of `items` that the page is, or null when the navigation doesn't name the page. */
export function currentNavItem(
  items: readonly NavItem[],
  pathname: string,
  search: Search
): NavItem | null {
  let best: NavItem | null = null
  let bestRank = -1
  for (const item of items) {
    const itemRank = rank(item, pathname, search)
    if (itemRank !== null && itemRank > bestRank) {
      best = item
      bestRank = itemRank
    }
  }
  return best
}
