import { ClockIcon, TruckIcon } from "lucide-react"

import type { DispatchLine } from "@/lib/product"

// The dispatch line, 12 px under the stock line: a 20 px truck while the piece is ready to ship,
// a clock while it is made after the order, then the line in Body kajal. Made to order is a fact,
// never a warning (DESIGN.md), so it takes no notice's colour. The words carry it all, so the icon
// is hidden from screen readers.
export function DispatchLineView({ line }: { line: DispatchLine }) {
  const icon = { size: 20, className: "mt-0.5 size-5 shrink-0", "aria-hidden": true } as const
  return (
    <p className="mt-3 flex items-start gap-2 text-body wrap-anywhere text-kajal">
      {line.icon === "truck" ? (
        <TruckIcon {...icon} focusable="false" />
      ) : (
        <ClockIcon {...icon} focusable="false" />
      )}
      <span>{`${line.lead} ${line.rest}`}</span>
    </p>
  )
}
