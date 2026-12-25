import {
  BUSINESS,
  addressLines,
  findIndianState,
  paise,
  percentFromRateBp,
  rateAndSupplyOf,
  registeredAddressLines,
  shippingGstRateBp,
  splitGstPaise,
  toPaise,
  type AddressLike,
  type GstSupply,
  type IndianState,
  type Paise,
  type PaymentProvider,
  type RateBp,
  type SupplyType,
} from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import { layOver } from "./credit-note"

// What an invoice records of its order, fixed when it is issued (ADR 0140): the seller from the
// business record, the buyer and the delivery address with their state names and GST state codes,
// the place of supply, and each line's tax-inclusive total in paise, split into its taxable value
// and its CGST and SGST or IGST, delivery a line of its own at the rate the `gst` provider charged
// it. Every amount is what the order charged: the rates are the order's own tax lines, never
// worked out again, and the residual of rounding each line goes on the largest line, so the lines
// add up to the paise the order's total charged, which are the payment attempt's (ADR 0137), less
// what was given back before the invoice (ADR 0192). The PDF reads only this.

/** A tax line as the order keeps it: Medusa's code, with its percentage in basis points. */
export type SourceTaxLine = Readonly<{ code: string; rate_bp: RateBp }>

/** One piece of the order, as the invoice reads it. Amounts are Medusa's rupees, taxes included. */
export type InvoiceSourceItem = Readonly<{
  /** The order line's id, which a return names the pieces it brings back by. */
  item_id: string
  description: string
  /** What the buyer receives, a sentence each. */
  included: readonly string[]
  sku: string | null
  hsn: string
  /** The Legal Metrology generic name: the item type. */
  generic_name: string
  net_quantity: string
  quantity: number
  /** The list price of one, taxes included: the declaration's MRP. */
  unit_price: number
  /** The line after its discount, taxes included. It may carry a fraction of a paise. */
  total: number
  tax_lines: readonly SourceTaxLine[]
}>

export type InvoiceSource = Readonly<{
  order_id: string
  display_id: number
  payment_method: PaymentProvider
  /** The order's total in rupees: what was charged, before rounding to paise. */
  total: number
  /**
   * What refunds took off that total before the invoice, in rupees, while the lines kept their own
   * (Medusa's credit lines): money given back for goodwill, or for damage found as it was packed.
   */
  credited?: number
  items: readonly InvoiceSourceItem[]
  /** The tax lines of each piece that an edit took out of the order whole. */
  taken_out?: readonly (readonly SourceTaxLine[])[]
  shipping: Readonly<{ total: number; tax_lines: readonly SourceTaxLine[] }> | null
  billing_address: AddressLike | null
  shipping_address: AddressLike
}>

/** A party as the invoice prints it. */
export type PartySnapshot = Readonly<{
  name: string
  address_lines: readonly string[]
  phone: string | null
  state_name: string
  /** The two-digit GST state code. */
  state_code: string
}>

/** The seller as the invoice prints it, from the business record. */
export type SellerSnapshot = Readonly<{
  legal_name: string
  trade_name: string
  gstin: string
  address_lines: readonly string[]
  state_name: string
  state_code: string
  /** The Legal Metrology maker line of the declaration page. */
  maker_line: string
  support: Readonly<{ email: string; phone: string; hours: string }>
  grievance_officer: Readonly<{ name: string; designation: string; email: string; phone: string }>
}>

/** A taxed line in paise: its parts always add up to `line_total_paise`. */
export type TaxedLine = Readonly<{
  description: string
  hsn: string
  quantity: number
  line_total_paise: Paise
  taxable_paise: Paise
  rate_bp: RateBp
  cgst_paise: Paise
  sgst_paise: Paise
  igst_paise: Paise
}>

/** A piece's line, with the order line it states and what the parcel's declaration page states of it. */
export type InvoiceLine = TaxedLine &
  Readonly<{
    item_id: string
    included: readonly string[]
    sku: string | null
    generic_name: string
    net_quantity: string
    mrp_paise: Paise
  }>

/** A tax document's sums in paise: an invoice's, or what a credit note takes back. */
export type DocumentTotals = Readonly<{
  taxable_paise: Paise
  cgst_paise: Paise
  sgst_paise: Paise
  igst_paise: Paise
  total_paise: Paise
}>

export type InvoiceSnapshot = Readonly<{
  order_display_id: number
  payment_method: PaymentProvider
  seller: SellerSnapshot
  buyer: PartySnapshot
  /** Only when it isn't the buyer as the invoice prints them, by `sameParty`. */
  delivery_address: PartySnapshot | null
  /** The GST state code of the delivery state. */
  place_of_supply_code: string
  supply_type: SupplyType
  reverse_charge: false
  lines: readonly InvoiceLine[]
  shipping: TaxedLine | null
  totals: DocumentTotals
}>

const DELIVERY = "Delivery"

export function invoiceSnapshot(source: InvoiceSource): InvoiceSnapshot {
  const delivery = stateOf(source.shipping_address.province, "the delivery address")
  const goesTo = partyOf(source.shipping_address, delivery)
  const billing = source.billing_address ?? source.shipping_address
  const buyer = partyOf(billing, stateOf(billing.province, "the billing address"))

  // Every line states the rate and supply type its tax lines charged. A line without them, or with
  // lines no GST supply has, is refused, since the store sells nothing at 0% (rateAndSupplyOf).
  const taxedItems = source.items.map((item) => ({
    item,
    ...rateAndSupplyOf(chargedTaxLines(source.display_id, item.description, item.tax_lines)),
  }))
  const shipping = source.shipping && source.shipping.total !== 0 ? source.shipping : null
  const chargedShipping = shipping
    ? rateAndSupplyOf(chargedTaxLines(source.display_id, "The delivery", shipping.tax_lines))
    : null
  const shippingTax = chargedShipping && deliveryTax(chargedShipping, taxedItems, source.taken_out)
  const supply = oneSupply([...taxedItems, ...(shippingTax ? [shippingTax] : [])])
  const seller = sellerSnapshot()
  const elsewhere = otherSupply(source.display_id, supply, seller, delivery)
  if (elsewhere) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, elsewhere)

  // Each line rounded to paise once, less its share of what was given back. The residual against the
  // order's paise goes on the largest line, the first of equals.
  const totals = lessCredited(
    taxedItems.map(({ item }) => toPaise(item.total)),
    shipping ? [toPaise(shipping.total)] : [],
    toPaise(source.credited ?? 0)
  )
  if (source.credited && totals.slice(0, taxedItems.length).every((total) => total === 0)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order #${source.display_id} was refunded, and a refunded order is never invoiced`
    )
  }
  const charged = toPaise(source.total)
  const residual = charged - totals.reduce((sum, total) => sum + total, 0)
  // Each rounding moves a line by half a paise at most, and the total by as much again: anything
  // more is a discount or a charge outside the lines.
  if (Math.abs(residual) > totals.length) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order ${source.order_id}'s lines do not add up to its total: ${residual} paise apart`
    )
  }
  const largest = totals.indexOf(paise(Math.max(...totals)))
  totals[largest] = paise(totals[largest]! + residual)

  const lines = taxedItems.map(({ item, rate_bp }, index): InvoiceLine => ({
    item_id: item.item_id,
    description: item.description,
    hsn: item.hsn,
    quantity: item.quantity,
    ...splitLine(totals[index]!, rate_bp, supply),
    included: [...item.included],
    sku: item.sku,
    generic_name: item.generic_name,
    net_quantity: item.net_quantity,
    mrp_paise: toPaise(item.unit_price),
  }))
  const shippingLine: TaxedLine | null =
    shipping && shippingTax
      ? {
          description: DELIVERY,
          // Delivery follows the goods it carries (a composite supply): the HSN of the piece at
          // the rate delivery was charged.
          hsn: principalHsn(taxedItems, shippingTax.rate_bp, source.order_id),
          quantity: 1,
          ...splitLine(totals[totals.length - 1]!, shippingTax.rate_bp, supply),
        }
      : null

  const all: TaxedLine[] = [...lines, ...(shippingLine ? [shippingLine] : [])]
  const sum = (key: keyof Omit<DocumentTotals, "total_paise">) =>
    paise(all.reduce((total, line) => total + line[key], 0))

  return {
    order_display_id: source.display_id,
    payment_method: source.payment_method,
    seller,
    buyer,
    delivery_address: sameParty(buyer, goesTo) ? null : goesTo,
    place_of_supply_code: delivery.gstCode,
    supply_type: supply,
    reverse_charge: false,
    lines,
    shipping: shippingLine,
    totals: {
      taxable_paise: sum("taxable_paise"),
      cgst_paise: sum("cgst_paise"),
      sgst_paise: sum("sgst_paise"),
      igst_paise: sum("igst_paise"),
      total_paise: charged,
    },
  }
}

/**
 * The lines' totals, the pieces' and then the delivery's, less what refunds took off the order before
 * its invoice (ADR 0192). It comes off the pieces first, in proportion, and then off the delivery, as
 * the credit note of a refund after the invoice would take it, so the register says the same of both.
 */
function lessCredited(
  pieces: readonly Paise[],
  delivery: readonly Paise[],
  credited: Paise
): Paise[] {
  const slots = (totals: readonly Paise[], from: number) =>
    totals.map((open, index) => ({ key: String(from + index), open }))
  const shares = layOver(credited, [slots(pieces, 0), slots(delivery, pieces.length)])
  return [...pieces, ...delivery].map((total, index) =>
    paise(total - (shares.get(String(index)) ?? 0))
  )
}

function splitLine(total: Paise, rateBp: RateBp, supply: SupplyType) {
  const { taxable_paise, cgst_paise, sgst_paise, igst_paise } = splitGstPaise(total, rateBp, supply)
  return {
    line_total_paise: total,
    taxable_paise,
    rate_bp: rateBp,
    cgst_paise,
    sgst_paise,
    igst_paise,
  }
}

/**
 * What the delivery is invoiced at: the rate it was charged, unless that was the rate of a piece that
 * an edit has taken out of the order since. Delivery follows the goods it carries (ADR 0117), so it then
 * takes the highest rate among the pieces that are left. What the shopper paid for it stays the same.
 */
function deliveryTax(
  charged: GstSupply,
  pieces: readonly GstSupply[],
  takenOut: InvoiceSource["taken_out"] = []
): GstSupply {
  const isRateOf = ({ rate_bp }: GstSupply) => rate_bp === charged.rate_bp
  if (pieces.some(isRateOf) || !takenOut.some((lines) => isRateOf(rateAndSupplyOf(lines)))) {
    return charged
  }
  return { ...charged, rate_bp: shippingGstRateBp(pieces.map(({ rate_bp }) => rate_bp)) }
}

const GUIDE = "“An order that Create shipment refuses” in deploy/README.md says what to do."

/**
 * Why the order's GST isn't that of the place it goes to, in the operator's words, or null when it is.
 * Its tax was charged for the address of its payment: CGST and SGST inside the seller's state, IGST
 * outside it (ADR 0117). An address that Admin has moved across that line since leaves the two apart,
 * and an invoice that states both is wrong whichever is right.
 */
function otherSupply(
  displayId: number,
  charged: SupplyType,
  seller: SellerSnapshot,
  delivery: IndianState
): string | null {
  const inside = delivery.gstCode === seller.state_code
  if (inside === (charged === "intra_state")) return null
  const [tax, where] = charged === "intra_state" ? ["CGST and SGST", "inside"] : ["IGST", "outside"]
  return `Order #${displayId} was charged ${tax}, as a delivery ${where} ${seller.state_name} is, and its address is in ${delivery.name} now. No invoice could state both, so it isn't shipped. ${GUIDE}`
}

/** The one supply type of every line. Lines taxed as two are refused. */
function oneSupply(lines: readonly Readonly<{ supply: SupplyType }>[]): SupplyType {
  const [first, ...rest] = lines
  if (!first || rest.some((line) => line.supply !== first.supply)) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The order's lines are taxed under two different supply types"
    )
  }
  return first.supply
}

/** The HSN of the first piece at delivery's rate. Delivery taxed at no piece's rate is refused. */
function principalHsn(
  lines: readonly { item: InvoiceSourceItem; rate_bp: RateBp }[],
  rateBp: RateBp,
  orderId: string
): string {
  const principal = lines.find((line) => line.rate_bp === rateBp)
  if (!principal) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order ${orderId}'s delivery was taxed at ${percentFromRateBp(rateBp)}%, the rate of none of its pieces`
    )
  }
  return principal.item.hsn
}

function stateOf(province: string, where: string): IndianState {
  const state = findIndianState(province)
  if (!state)
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `The state of ${where} is not an Indian state: ${province}`
    )
  return state
}

/** Where the goods go, as an invoice of the order would print it. */
export const deliveryParty = (address: AddressLike): PartySnapshot =>
  partyOf(address, stateOf(address.province, "the delivery address"))

/** A party as the shared address lines read it (the recipient, the lines, the phone), with its state's GST code. */
function partyOf(address: AddressLike, state: IndianState): PartySnapshot {
  const [name = "", ...rest] = addressLines(address)
  const phone = rest.pop() ?? ""
  return {
    name,
    address_lines: rest.filter((line) => line !== ""),
    phone: phone === "" ? null : phone,
    state_name: state.name,
    state_code: state.gstCode,
  }
}

/**
 * Whether two parties print the same, the phone with the name and the address. It decides both whether
 * an invoice names the delivery's party beside the buyer, and whether the invoice still says where the
 * goods go (standing.ts), so a new invoice always stands for the address it was written for (ADR 0207).
 */
export function sameParty(a: PartySnapshot, b: PartySnapshot): boolean {
  const printed = ({ name, address_lines, phone, state_code }: PartySnapshot) =>
    [name, ...address_lines, phone, state_code].join("\n")
  return printed(a) === printed(b)
}

function sellerSnapshot(): SellerSnapshot {
  const address = BUSINESS.registered_address
  const state = stateOf(address.state_code, "the registered address")
  return {
    legal_name: BUSINESS.legal_name,
    trade_name: BUSINESS.trade_name,
    gstin: BUSINESS.gstin,
    address_lines: registeredAddressLines(address),
    state_name: state.name,
    state_code: state.gstCode,
    maker_line: BUSINESS.legal_maker_line,
    support: {
      email: BUSINESS.support.email,
      phone: BUSINESS.support.phone,
      hours: BUSINESS.support.hours,
    },
    grievance_officer: { ...BUSINESS.grievance_officer },
  }
}

/**
 * A line's tax lines, or a refusal the operator can act on when it has none: an order placed
 * before the store charged GST (ADR 0117) carries no tax lines, and was charged no GST to state.
 */
function chargedTaxLines<Line>(
  displayId: number,
  what: string,
  lines: readonly Line[]
): readonly Line[] {
  if (lines.length > 0) return lines
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    `${what} in order #${displayId} has no tax lines: the order was charged no GST, as one placed before the store charged GST was, so it has no invoice to write`
  )
}
