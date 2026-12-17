import { ShoppingBagIcon } from "lucide-react"

import { BuyBar } from "@/components/commerce/buy-bar"
import { STOCK_LINE_ID } from "@/components/piece/stock-line"
import { TermsLine } from "@/components/piece/terms-line"
import { rowButton } from "@/components/ui/button-variants"
import type { TonedLine } from "@/lib/product"

/**
 * The buy row of a variant whose last pieces other shoppers are paying for (ADR 0137), as in the
 * old store: Add to bag turned off, still focusable and tied to the stock line that says why, then
 * the service line and the pause notice as the row has them; below 768 px the bar's one button
 * turned off too, reading "Temporarily reserved" (DESIGN.md, Buy bar). Nothing here posts and no
 * script is needed: the piece comes back if their payment doesn't go through, and Check again, by
 * the stock line, reads it afresh.
 */
export function ReservedRow({
  terms,
  pauseNotice,
}: {
  terms: TonedLine
  pauseNotice: string | null
}) {
  return (
    <div className="mt-6 max-w-measure">
      <button
        type="button"
        aria-disabled="true"
        aria-describedby={STOCK_LINE_ID}
        className={rowButton()}
      >
        <ShoppingBagIcon size={20} aria-hidden="true" focusable="false" />
        Add to bag
      </button>
      <TermsLine terms={terms} pauseNotice={pauseNotice} />
      <BuyBar>
        <button
          type="button"
          aria-disabled="true"
          aria-describedby={STOCK_LINE_ID}
          className={rowButton()}
        >
          Temporarily reserved
        </button>
      </BuyBar>
    </div>
  )
}
