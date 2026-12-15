import Link from "next/link"
import type { UrlObject } from "node:url"

import { buttonVariants } from "@/components/ui/button-variants"
import type { EndPanelCopy } from "@/lib/crafts"
import { phoneInset8 } from "@/lib/layout"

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
      <div>
        <p className="text-h3 text-balance text-kajal">{copy.title}</p>
        {copy.line ? <p className="mt-1 max-w-measure text-dust">{copy.line}</p> : null}
      </div>
      <Link href={href} className={buttonVariants({ variant: "outline" })}>
        {copy.action.label}
      </Link>
    </div>
  )
}
