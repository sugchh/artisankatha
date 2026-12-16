import { CameraIcon, HandIcon, PackageIcon, type LucideIcon } from "lucide-react"

import type { StallStatement } from "@/lib/content"
import { pageContainer, phoneInset8 } from "@/lib/layout"
import { cn } from "@/lib/utils"

// "How the stall works" (DESIGN.md, The home's sections): a neem band with three statements from
// About's content file, each a haldi disc with its icon over a title and a sentence or two, three
// across from 1,024 px in 9 of the 12 columns, beside the heading in 3, and stacked under it below
// that. The home shows each in
// short, and About in full where the file has a fuller wording. The owner has confirmed all three,
// and the file says when.
const ICONS: Readonly<Record<StallStatement["key"], LucideIcon>> = {
  sourcing: HandIcon,
  photography: CameraIcon,
  packing: PackageIcon,
}

export function StallStatements({
  statements,
  inFull = false,
  className,
}: {
  statements: readonly StallStatement[]
  inFull?: boolean
  className: string
}) {
  return (
    <section aria-labelledby="stall-heading" className={cn(pageContainer, className)}>
      <div
        className={`rounded-lg border border-transparent bg-neem bg-clip-padding p-8 text-cotton lg:grid lg:grid-cols-12 lg:gap-x-6 lg:p-12 ${phoneInset8}`}
      >
        <h2 id="stall-heading" className="text-h2 lg:col-span-3">
          How the stall works
        </h2>
        <ul
          role="list"
          className="mt-8 grid gap-8 lg:col-span-9 lg:mt-0 lg:grid-cols-3 lg:gap-x-10"
        >
          {statements.map(({ key, title, statement, in_full }) => {
            const Icon = ICONS[key]
            return (
              <li key={key}>
                <span className="flex size-11 items-center justify-center rounded-pill bg-haldi text-kajal">
                  <Icon size={24} className="size-6" aria-hidden="true" focusable="false" />
                </span>
                <h3 className="mt-3 text-lead font-bold">{title}</h3>
                <p className="mt-2 text-body">{inFull ? (in_full ?? statement) : statement}</p>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
