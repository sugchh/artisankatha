import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

import { flushLink } from "@/components/ui/button-variants"
import type { SoldNote } from "@/lib/product"

/**
 * A sold piece's note (DESIGN.md, "A sold piece's page"): under its muted price, a khadi panel at
 * the 16 px corner with one sentence on how many of the craft's pieces can still be bought, and a
 * neem link with its arrow to them. So a visitor from an old link finds a way on in the first
 * screen. The link's 44 px target holds 12 px over and under its words, so it sits 4 px under the
 * sentence and the panel keeps 8 px at its foot.
 */
export function SoldNoteView({ note, path }: { note: SoldNote; path: string }) {
  return (
    <div className="mt-6 flex flex-col items-start rounded-md border border-transparent bg-khadi px-6 pt-5 pb-2">
      <p>{note.text}</p>
      <Link href={{ pathname: path }} className={`${flushLink} mt-1`}>
        {note.link}
        <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
      </Link>
    </div>
  )
}
