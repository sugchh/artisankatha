import { listingSearch } from "@artisankatha/shared"

import { ChalkAside } from "@/components/editorial/chalk-aside"
import { Showcase } from "@/components/editorial/showcase"
import { CRUMBS, NEW_IN, craftCrumb } from "@/components/layout/navigation"
import type { HomePlate } from "@/lib/home"

// The plate (DESIGN.md, "The plate"): the head of the home, a showcase with its one h1. With an
// arrival batch it shows the newest batch in its own photographs, joined to its words by the thread
// of its craft: the home's one chalk aside, the headline, its line, and "See the new batch", the
// page's one haldi button, to the shop listing the batch. While the batch's craft has pieces beyond
// it, the craft's own link with its count follows. With no batch, the plate keeps the store's own
// headline, line and way into the shop. The headline is the owner's, chosen on 30 November 2026:
// how the four crafts of the line are made.
const HEADING = "Stitched, cast, woven and painted"
const LINE = "Kantha, dokra, sabai and pattachitra from West Bengal."
const PLACE = { id: "plate-heading", head: true, className: "mt-6 lg:mt-10" } as const

/** The head of the home: the newest batch with its photographs, or the store's own words. */
export function Plate({ plate }: { plate: HomePlate }) {
  if (plate.kind === "store") {
    return (
      <Showcase
        {...PLACE}
        heading={HEADING}
        lead={LINE}
        action={{ label: "Shop all pieces", href: NEW_IN.href }}
        photos={[]}
        craft={null}
      />
    )
  }
  const { batch, heading, lead, photos, craft, line } = plate
  return (
    <Showcase
      {...PLACE}
      aside={<ChalkAside state="homeNewestBatch" />}
      heading={heading}
      lead={lead}
      action={{
        label: "See the new batch",
        href: { pathname: CRUMBS.shop.path, search: listingSearch({ batch }) },
      }}
      // Always more pieces than the batch's, so never one.
      more={
        craft && {
          label: `All ${craft.count} ${craft.name} pieces`,
          href: { pathname: craftCrumb(craft).path },
        }
      }
      photos={photos}
      craft={line}
    />
  )
}
