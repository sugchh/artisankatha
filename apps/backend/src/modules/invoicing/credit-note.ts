import { formatINR, paise, splitGstPaise, type Paise, type SupplyType } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import type { CreditNoteLine, CreditNoteSnapshot, EarlierCreditNote } from "./document"
import type { DocumentTotals, InvoiceLine, TaxedLine } from "./snapshot"

// What a credit note takes back of its invoice (ADR 0144): the amount it credits, laid over the
// invoice's own lines, each at its own HSN and rate and split as the invoice split it, so the note
// adds up to the amount and every rupee of it is reported under the goods it corrects; the share
// that closes a line takes what the line has left of its taxable value and tax. What came
// back is credited first, then delivery, then the other pieces: a refund after a return credits the
// returned pieces, and delivery only with what is left; a refund with nothing returned credits the
// pieces, then delivery; a cancellation credits every piece, none of which left, and delivery.
// Within a group the amount is shared in proportion to what each line has left, rounded down, the
// paise left over going one each to the largest remainders. What earlier notes of the invoice took
// back is never taken again.

/** The invoice as a credit note reads it. */
export type CreditedInvoice = Readonly<{
  supply_type: SupplyType
  lines: readonly InvoiceLine[]
  shipping: TaxedLine | null
}>

/** The pieces that came back, by order line, counted over every received return of the order. */
export type ReturnedPieces = Readonly<Record<string, number>>

/**
 * What the note answers: a refund of an amount; the return of pieces nobody paid for (cash on
 * delivery returned to origin), which credits what came back, and delivery too once every piece
 * has; or an order cancelled before its goods left whose invoice stays issued, which credits what
 * the invoice has left, every piece and delivery.
 */
export type CreditRequest =
  | Readonly<{ kind: "refund"; amount_paise: Paise; returned: ReturnedPieces }>
  | Readonly<{ kind: "unpaid_return"; returned: ReturnedPieces }>
  | Readonly<{ kind: "cancellation" }>

/** A line that can take a share, with how much it has left in its group. */
type Slot = Readonly<{ key: string; open: number }>

const SHIPPING = "shipping"

/** The credit note's lines and totals; none when there is nothing left to credit. */
export function creditNoteSnapshot(
  invoice: CreditedInvoice,
  earlier: readonly EarlierCreditNote[],
  request: CreditRequest
): CreditNoteSnapshot | null {
  const earlierLines = (itemId: string) =>
    earlier.flatMap((note) => note.lines).filter((line) => line.item_id === itemId)
  const taken = (itemId: string, key: "line_total_paise" | "quantity") =>
    earlierLines(itemId).reduce((sum, line) => sum + line[key], 0)
  const earlierShipping = earlier.flatMap((note) => (note.shipping ? [note.shipping] : []))
  const shippingLeft = invoice.shipping
    ? invoice.shipping.line_total_paise -
      earlierShipping.reduce((sum, line) => sum + line.line_total_paise, 0)
    : 0

  // A cancellation credits as though every piece came back: none ever left.
  const piecesBack: ReturnedPieces =
    request.kind === "cancellation"
      ? Object.fromEntries(invoice.lines.map((line) => [line.item_id, line.quantity]))
      : request.returned

  const goods = invoice.lines.map((line) => {
    const back = Math.min(piecesBack[line.item_id] ?? 0, line.quantity)
    const credited = taken(line.item_id, "line_total_paise")
    const left = Math.max(line.line_total_paise - credited, 0)
    // What came back is worth its share of the line; what earlier notes credited of the line
    // counts against it first.
    const backValue = Math.round((line.line_total_paise * back) / line.quantity)
    const backOpen = Math.min(Math.max(backValue - credited, 0), left)
    return {
      line,
      left,
      back: Math.max(back - taken(line.item_id, "quantity"), 0),
      backOpen,
      restOpen: left - backOpen,
    }
  })
  const slots = (open: (good: (typeof goods)[number]) => number): Slot[] =>
    goods.flatMap((good) => (open(good) > 0 ? [{ key: good.line.item_id, open: open(good) }] : []))
  const returned = slots((good) => good.backOpen)
  const rest = slots((good) => good.restOpen)
  const delivery: Slot[] = shippingLeft > 0 ? [{ key: SHIPPING, open: shippingLeft }] : []

  // Whether anything came back at all, credited by an earlier note or not: a later refund of the
  // delivery then goes to the delivery.
  const anyBack = goods.some((good) => (piecesBack[good.line.item_id] ?? 0) > 0)
  const everyPieceBack = invoice.lines.every(
    (line) => (piecesBack[line.item_id] ?? 0) >= line.quantity
  )
  const groups =
    request.kind === "refund"
      ? anyBack
        ? [returned, delivery, rest]
        : [rest, delivery]
      : [returned, everyPieceBack ? delivery : []]
  const amount = request.kind === "refund" ? request.amount_paise : sum(groups.flat())
  if (amount <= 0) return null

  const shares = layOver(amount, groups)
  const lines = goods.flatMap(({ line, back, left }): CreditNoteLine[] => {
    const share = shares.get(line.item_id) ?? 0
    return share > 0
      ? [
          {
            item_id: line.item_id,
            description: line.description,
            hsn: line.hsn,
            quantity: back,
            ...parts(
              share,
              line,
              share === left ? earlierLines(line.item_id) : null,
              invoice.supply_type
            ),
          },
        ]
      : []
  })
  const shippingShare = shares.get(SHIPPING) ?? 0
  const shipping: TaxedLine | null =
    invoice.shipping && shippingShare > 0
      ? {
          description: invoice.shipping.description,
          hsn: invoice.shipping.hsn,
          quantity: invoice.shipping.quantity,
          ...parts(
            shippingShare,
            invoice.shipping,
            shippingShare === shippingLeft ? earlierShipping : null,
            invoice.supply_type
          ),
        }
      : null

  const all: TaxedLine[] = [...lines, ...(shipping ? [shipping] : [])]
  const total = (key: keyof Omit<DocumentTotals, "total_paise">) =>
    paise(all.reduce((running, line) => running + line[key], 0))
  return {
    lines,
    shipping,
    totals: {
      taxable_paise: total("taxable_paise"),
      cgst_paise: total("cgst_paise"),
      sgst_paise: total("sgst_paise"),
      igst_paise: total("igst_paise"),
      total_paise: paise(amount),
    },
  }
}

const sum = (slots: readonly Slot[]) => slots.reduce((total, slot) => total + slot.open, 0)

/**
 * Lays the amount over the groups in turn: a group with less left than the amount still to place
 * is taken whole, and the group that holds the rest shares it in proportion. More than every group
 * holds is refused.
 */
export function layOver(amount: number, groups: readonly (readonly Slot[])[]): Map<string, number> {
  const shares = new Map<string, number>()
  let remaining = amount
  for (const group of groups) {
    if (remaining === 0) break
    const open = sum(group)
    if (open === 0) continue
    const placed = remaining >= open ? wholeGroup(group) : proportional(remaining, group)
    for (const [key, share] of placed) shares.set(key, (shares.get(key) ?? 0) + share)
    remaining -= Math.min(remaining, open)
  }
  if (remaining > 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The credit note would take back ${formatINR(paise(remaining))} more than its invoice has left`
    )
  }
  return shares
}

function wholeGroup(group: readonly Slot[]): [string, number][] {
  return group.map((slot) => [slot.key, slot.open])
}

/** The amount shared over the group by what each slot has left: rounded down, then a paisa each to the largest remainders, the first of equals. */
function proportional(amount: number, group: readonly Slot[]): [string, number][] {
  const open = sum(group)
  const exact = group.map((slot) => (amount * slot.open) / open)
  const shares = exact.map(Math.floor)
  let left = amount - shares.reduce((total, share) => total + share, 0)
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index)
  for (const { index } of order) {
    if (left === 0) break
    shares[index]! += 1
    left -= 1
  }
  return group.map((slot, index) => [slot.key, shares[index]!])
}

const TAX_PARTS = ["taxable_paise", "cgst_paise", "sgst_paise", "igst_paise"] as const

/**
 * A share of an invoice line, as its taxable value and its tax. A share is split as the invoice
 * split its line, but the share that closes the line (`earlier` given: what earlier notes took of
 * it) takes the line's own parts less what those notes took of each. A line credited over several
 * notes then adds back to the invoice's taxable value and tax to the paisa, where splitting each
 * share afresh can leave one over. A closing share that would leave a part below nought, which the
 * roundings of many small notes can, is split afresh instead.
 */
function parts(
  share: number,
  line: TaxedLine,
  earlier: readonly TaxedLine[] | null,
  supply: SupplyType
) {
  const line_total_paise = paise(share)
  const left = (key: (typeof TAX_PARTS)[number]) =>
    line[key] - (earlier ?? []).reduce((taken, note) => taken + note[key], 0)
  const closes = earlier !== null && TAX_PARTS.every((key) => left(key) >= 0)
  const { taxable_paise, cgst_paise, sgst_paise, igst_paise } = closes
    ? {
        taxable_paise: paise(left("taxable_paise")),
        cgst_paise: paise(left("cgst_paise")),
        sgst_paise: paise(left("sgst_paise")),
        igst_paise: paise(left("igst_paise")),
      }
    : splitGstPaise(line_total_paise, line.rate_bp, supply)
  return {
    line_total_paise,
    taxable_paise,
    rate_bp: line.rate_bp,
    cgst_paise,
    sgst_paise,
    igst_paise,
  }
}
