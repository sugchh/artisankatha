import { InfoIcon } from "lucide-react"

import { Notice } from "@/components/ui/notice"

// The card under the bag's summary while a piece in the bag takes cash on delivery off it (ADR
// 0114): DESIGN.md's information notice, khadi with kajal words, its title in Body 700 over the
// reason in Small. Made to order is a fact, never a warning, so it takes no warning's wash.
export function CashCard({ reason }: { reason: string }) {
  return (
    <div className="mt-6">
      <Notice kind="info">
        <InfoIcon aria-hidden="true" focusable="false" />
        <div>
          <p className="font-bold">Cash on delivery isn&apos;t offered for this bag</p>
          <p className="mt-1 text-small">{reason}</p>
        </div>
      </Notice>
    </div>
  )
}
