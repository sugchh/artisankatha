import type { ReactNode } from "react"

// A note beside an order (DESIGN.md, Order note): a jute edge at the 16 px radius around a 20 px
// kajal icon and two lines, the first in Body bold kajal, the second in Small dust. The
// payment-confirming page's "The email goes to …" draws it. With the text enlarged the lines go
// under the icon when they can't have 7rem beside it.
export function OrderNote({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex max-w-measure flex-wrap gap-3 rounded-md border border-jute p-4">
      <span className="mt-0.5 shrink-0 text-kajal [&_svg]:size-5">{icon}</span>
      <p className="min-w-0 grow basis-28 text-small text-dust">
        <span className="block text-body font-bold wrap-break-word text-kajal">{title}</span>
        {children}
      </p>
    </div>
  )
}
