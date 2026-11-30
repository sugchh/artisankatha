import Link from "next/link"

import { NEW_IN } from "@/components/layout/navigation"
import { buttonVariants } from "@/components/ui/button-variants"
import { pageContainer } from "@/lib/layout"

// The plate: the head of the home, with its one h1. The old store heads it with the newest
// arrival batch, in the batch's own photographs and words. This store has no batch until slice
// 28, so the plate shows what the old one shows without one: the store's headline, the line from
// the old content/home.md, and one way into the shop. It reads nothing from Medusa. The headline
// is the owner's, chosen on 30 November 2026: how the four crafts of the line are made, in order.
const HEADING = "Stitched, cast, woven and painted"
const LINE = "Kantha, dokra, sabai and pattachitra from West Bengal."

/** The head of the home: the headline in Display, its line, and Shop all pieces. */
export function Plate() {
  return (
    <section aria-labelledby="plate-heading" className={`${pageContainer} mt-6 lg:mt-10`}>
      <div className="flex flex-col items-start gap-6">
        <h1 id="plate-heading" className="text-display text-balance text-kajal">
          {HEADING}
        </h1>
        <p className="max-w-measure text-lead text-kajal">{LINE}</p>
        {/* The page's one haldi button: the column's width on a phone, its words' from 640 px. */}
        <Link href={NEW_IN.href} className={`${buttonVariants({ size: "lg" })} mt-2 max-sm:w-full`}>
          Shop all pieces
        </Link>
      </div>
    </section>
  )
}
