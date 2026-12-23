import { CameraIcon, HandIcon, PackageIcon, type LucideIcon } from "lucide-react"

import { pageContainer, phoneInset8 } from "@/lib/layout"
import { cn } from "@/lib/utils"

// "How the stall works" (DESIGN.md, The home's sections): a neem band with three statements, each a
// haldi disc with its icon over a title and a sentence or two, three across from 1,024 px in 9 of
// the 12 columns, beside the heading in 3, and stacked under it below that. A statement that can't
// have 10rem beside another, as with the text enlarged, goes under it. The home's are three short
// ones from its content file, which says when the owner confirmed them. About's are the operator's,
// under a heading of their own (ADR 0175). The icons go by place: how the stall buys, photographs
// and packs.
const ICONS = [HandIcon, CameraIcon, PackageIcon] as const satisfies readonly LucideIcon[]

type Statement = Readonly<{ title: string; statement: string }>

export function StallStatements({
  heading,
  statements,
  className,
}: {
  heading: string
  statements: readonly Statement[]
  className: string
}) {
  return (
    <section aria-labelledby="stall-heading" className={cn(pageContainer, className)}>
      <div
        className={`rounded-lg border border-transparent bg-neem bg-clip-padding p-8 text-cotton lg:grid lg:grid-cols-12 lg:gap-x-6 lg:p-12 ${phoneInset8}`}
      >
        <h2 id="stall-heading" className="text-h2 lg:col-span-3">
          {heading}
        </h2>
        <ul
          role="list"
          className="mt-8 grid gap-8 lg:col-span-9 lg:mt-0 lg:grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))] lg:gap-x-10"
        >
          {ICONS.map((Icon, at) => {
            const said = statements[at]
            return said ? (
              <li key={at}>
                <span className="flex size-11 items-center justify-center rounded-pill bg-haldi text-kajal">
                  <Icon size={24} className="size-6" aria-hidden="true" focusable="false" />
                </span>
                <h3 className="mt-3 text-lead font-bold">{said.title}</h3>
                <p className="mt-2 text-body">{said.statement}</p>
              </li>
            ) : null
          })}
        </ul>
      </div>
    </section>
  )
}
