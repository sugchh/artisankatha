import { BUSINESS, codUpTo, formatINR } from "@artisankatha/shared"
import { CheckIcon, XIcon } from "lucide-react"

import type { ContentBlock } from "@/lib/business-settings"
import { phoneInset5, phoneInset6 } from "@/lib/layout"
import { PICKUP_PRICE } from "@/lib/seller"
import { cn } from "@/lib/utils"

// The parts of a policy that the store draws from the business record, where the file has
// `::delivery-fees` or `::return-kinds` on a line of its own (DESIGN.md, Policy prose). The fees
// are a khadi panel of 52 px rows, each amount in 700 at the right and "Free" in neem. When a row
// can't keep 9rem for its label beside the amount, as with the text enlarged on a phone, the amount
// goes under it, still at the right. What can be returned is a panel with a jute edge: a 28 px disc
// with a neem check or a dust cross, which a screen reader hears as a word, beside a title and its
// line.
const { shipping, cod, returns } = BUSINESS

const FEES = [
  {
    label: `Bags under ${formatINR(shipping.free_threshold_paise)}`,
    amount: formatINR(shipping.flat_fee_paise),
    free: false,
  },
  {
    label: `Bags of ${formatINR(shipping.free_threshold_paise)} and more`,
    amount: "Free",
    free: true,
  },
  ...(cod.enabled ? [{ label: codUpTo(cod), amount: "No extra fee", free: false }] : []),
]

function DeliveryFees() {
  return (
    <dl className={`mt-4 max-w-measure rounded-md bg-khadi px-6 py-2 first:mt-0 ${phoneInset6}`}>
      {FEES.map(({ label, amount, free }) => (
        <div key={label} className="flex min-h-13 flex-wrap items-center gap-x-4 py-2">
          <dt className="grow basis-36 text-body text-kajal">{label}</dt>
          <dd
            className={cn(
              "ml-auto text-right text-body font-bold",
              free ? "text-neem" : "text-kajal"
            )}
          >
            {amount}
          </dd>
        </div>
      ))}
    </dl>
  )
}

const RETURN_KINDS = [
  {
    returnable: true,
    title: "Ready-to-send pieces",
    line: `Within ${returns.window_days} days of delivery, with a ${PICKUP_PRICE} pickup, unless the piece's page says otherwise.`,
  },
  {
    returnable: true,
    title: "A damaged or wrong piece",
    line: `Within ${returns.window_days} days of delivery, whatever the piece. The same goes for one that isn't as described or arrives late.`,
  },
  {
    returnable: false,
    title: "Made-to-order pieces",
    line: "Made for you after you order, so they can't come back for a change of mind.",
  },
]

function ReturnKinds() {
  return (
    <ul
      role="list"
      className={`mt-4 flex max-w-measure flex-col gap-4 rounded-md border border-jute p-5 first:mt-0 ${phoneInset5}`}
    >
      {RETURN_KINDS.map(({ returnable, title, line }) => {
        const Mark = returnable ? CheckIcon : XIcon
        return (
          <li key={title} className="flex items-start gap-3">
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-pill border border-transparent",
                returnable ? "bg-neem-soft text-neem" : "bg-khadi text-dust"
              )}
            >
              <Mark size={16} className="size-4" aria-hidden="true" focusable="false" />
            </span>
            <p className="min-w-0">
              <span className="block text-body font-bold text-kajal">
                <span className="sr-only">{returnable ? "Returnable: " : "Not returnable: "}</span>
                {title}
              </span>
              <span className="block text-small text-dust">{line}</span>
            </p>
          </li>
        )
      })}
    </ul>
  )
}

export function PolicyBlock({ block }: { block: ContentBlock }) {
  return block === "delivery-fees" ? <DeliveryFees /> : <ReturnKinds />
}
