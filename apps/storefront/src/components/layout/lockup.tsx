import Link from "next/link"

import { Mark } from "@/components/layout/mark"

// The lockup (05 §7.39; ADR-242, ADR-249): the mark (mark.tsx) and the wordmark in one link home
// named "artisankatha, home", at least 44px square with the mark at its start: below 768px the mark
// alone, in the header, the menu and the footer, since a phone's header has room for nothing more;
// from 768px the mark, then "artisankatha" in text-h3 at 700, lowercase as written. The mark is
// hidden from assistive technology, since the link's name says it all. The mark is 32px in the phone
// header and 40px from 768px, 10px from the wordmark (ADR-259); the footer's is 40px on a phone and
// 44px from 768px, 12px from the wordmark; the menu's is 32px at every width, 8px from it. Where
// enlarged text leaves the lockup's place too narrow for one line, the wordmark wraps under the mark
// (ADR-182).

// The mark's size and its gap to the wordmark, by where the lockup sits.
const PLACES = {
  header: { mark: "size-8 md:size-10", gap: "md:gap-2.5" },
  footer: { mark: "size-10 md:size-11", gap: "md:gap-3" },
  menu: { mark: "size-8", gap: "gap-2" },
} as const

export function Lockup({ place }: { place: keyof typeof PLACES }) {
  return (
    <Link
      href="/"
      aria-label="artisankatha, home"
      className={`inline-flex min-h-11 min-w-[min(2.75rem,20vw)] flex-wrap items-center text-h3 font-bold text-kajal no-underline hover:underline ${PLACES[place].gap}`}
    >
      <Mark className={PLACES[place].mark} />
      <span className="hidden md:inline">artisankatha</span>
    </Link>
  )
}
