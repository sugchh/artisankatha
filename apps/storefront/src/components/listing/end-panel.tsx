import Link from "next/link"
import type { UrlObject } from "node:url"

import { buttonVariants } from "@/components/ui/button-variants"
import { phoneInset8 } from "@/lib/layout"
import type { EndPanelCopy } from "@/lib/listing"
import { cn } from "@/lib/utils"

/**
 * The end panel (DESIGN.md): after a listing's last card, a 1.5 px dashed jute outline at the 24 px
 * corner with no fill. It says the listing has ended and what waits elsewhere, and its one action
 * leads there: beside the words from 768 px, and under them on a phone. Its title looks like a
 * heading and isn't one, since it closes the listing and opens no section.
 */
export function EndPanel({ copy, href }: { copy: EndPanelCopy; href: UrlObject }) {
  return (
    <div
      className={`mt-12 flex flex-col items-start gap-6 rounded-lg border border-dashed border-jute px-8 py-7 md:flex-row md:items-center md:justify-between ${phoneInset8}`}
    >
      <div className="min-w-0">
        <p className="text-h3 text-balance wrap-anywhere text-kajal">{copy.title}</p>
        {copy.line ? (
          <p className="mt-1 max-w-measure wrap-anywhere text-dust">{copy.line}</p>
        ) : null}
      </div>
      {/* A search's label quotes its term, however long, so it wraps inside half the row. */}
      <Link
        href={href}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "max-w-full shrink wrap-anywhere md:max-w-1/2"
        )}
      >
        {copy.action.label}
      </Link>
    </div>
  )
}
