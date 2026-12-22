import { StartAtTop } from "@/components/feedback/start-at-top"
import { Mark } from "@/components/layout/mark"

// The loader (DESIGN.md, "The loader and empty states"; ADR 0159): what every page shows until all
// of it is ready, drawn by the loading.tsx files under app/. The mark at 72 px, its ring sewing
// itself round, alone in the middle of what the screen has left under the header, with the header
// and the footer staying so a shopper can go elsewhere.
//
// The header is about 7rem tall on a phone, 11rem from 768 px and 10.5rem from 1,024 px, and the
// checkout's 3.5rem and 4.25rem. A first visit draws the top folder's loader before the checkout's
// own, so the height follows the checkout's marker as the header does (lib/layout.ts), and the two
// stand in one place.
const PLACE =
  "h-[calc(100svh-7rem)] md:h-[calc(100svh-11rem)] lg:h-[calc(100svh-10.5rem)] group-has-[[data-checkout]:not([style*=none])]/page:h-[calc(100svh-3.5rem)] md:group-has-[[data-checkout]:not([style*=none])]/page:h-[calc(100svh-4.25rem)]"

// React hides a page the shopper leaves, but not a part of it that streams in after the press, so a
// press before a first page was ready left that page under the loader. The page on the screen comes
// first in its place, and the loader is all it shows, so whatever comes after it is a page left.
const HIDE_THE_PAGE_LEFT = "[&:not([style*=none])~*]:hidden"

/** `checkout` carries the checkout's marker, which reduces the header at once. */
export function PageLoader({ checkout = false }: { checkout?: boolean }) {
  return (
    <div
      role="status"
      data-checkout={checkout || undefined}
      className={`flex items-center justify-center ${PLACE} ${HIDE_THE_PAGE_LEFT}`}
    >
      <span className="sr-only">Loading</span>
      <Mark sewing className="size-18" />
      <StartAtTop />
    </div>
  )
}
