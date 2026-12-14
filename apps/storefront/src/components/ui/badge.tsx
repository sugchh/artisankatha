import type { BadgeKind } from "@artisankatha/shared"

// A badge (DESIGN.md, "Badges"): a static label, text only and never a link, at least 24 px tall,
// 8 px inline padding, the 8 px corner, in the Label role's capitals: typed in sentence case,
// capitalised by the style. One look for each kind the shared badge rule chooses: an edge on cotton
// states stock or a fact, a wash marks what is unique or held, and an arrival is a card's one rani
// fill. Each kind keeps the 1.5 px edge, clear on a fill, so all six are one size, and forced
// colours draw every edge. It keeps to one line while it fits, and wraps only when its words are
// wider than the card, as "Temporarily reserved" is on a 360 px phone's card; with the text
// enlarged a word wider than the card breaks inside the badge, as a heading's does.
const BASE =
  "inline-flex min-h-6 max-w-full shrink-0 items-center rounded-sm border px-2 text-label uppercase wrap-anywhere"

const LOOKS: Record<BadgeKind, string> = {
  sold_out: "border-kajal bg-cotton text-kajal",
  temporarily_reserved: "border-transparent bg-haldi-soft text-kajal",
  one_of_a_kind: "border-transparent bg-neem-soft text-neem",
  assorted: "border-jute bg-cotton text-kajal",
  made_to_order: "border-neem bg-cotton text-neem",
  arrived: "border-transparent bg-rani text-cotton",
}

/** One badge, in its kind's look. */
export function Badge({ kind, children }: { kind: BadgeKind; children: string }) {
  return (
    <span data-slot="badge" className={`${BASE} ${LOOKS[kind]}`}>
      {children}
    </span>
  )
}
