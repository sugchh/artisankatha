import {
  findIndianState,
  gstRateBp,
  percentFromRateBp,
  rateAndSupplyOf,
  supplyTypeOf,
  type GstRateClass,
  type GstSupply,
  type IndianState,
  type Paise,
  type PaymentProvider,
  type RateBp,
} from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import {
  ChangeActionType,
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"

import { taxLinesOf, type TaxLineRow } from "../modules/invoicing/source"
import { paiseOf } from "./money"
import { PAYMENT_METHOD_FIELDS, paymentMethodOf } from "./order-view"
import { findWarehouse, type Query } from "./warehouse"

// Another piece in an order that stands, which the operator adds with Edit order (ADR 0208). The order's
// delivery was taxed at the highest rate among its pieces, since it follows the goods that it carries (ADR
// 0117), and an edit leaves its tax lines as they are. So a piece goes in while its own rate is no higher.
// Its rate is that of the day the order was placed, as every other rate of the order is (ADR 0194). A piece
// that can't go in is refused in words, as it is added, when its price changes, and as the edit is confirmed.

/** What the rules here read of a piece. One with no facts has no class and takes no cash (ADR 0111). */
export type PieceFacts = Readonly<{ gst_rate_class: GstRateClass | null; cod_eligible: boolean }>

/** A piece as an open edit adds it, with what one of it costs. */
export type AddedPiece = PieceFacts & Readonly<{ price_paise: Paise }>

/** An order as it says which pieces can join it. */
export type JoinedOrder = Readonly<{
  placed_at: Date
  payment_method: PaymentProvider
  /** What its delivery was charged, the highest rate in the order. Null when it was charged no GST. */
  charged: GstSupply | null
  /** The state that its parcel leaves from, and the one that its address is in now. */
  stock: IndianState
  delivery: IndianState | null
}>

const ON_ITS_OWN = "Have the shopper order it on its own"

/** Medusa works a piece's tax out as it is added, so its hook says this first (gst-tax-context.ts). */
export const NO_RATE_CLASS =
  "This piece has no GST rate class, so the tax in its price can't be told. Pick one in Listing details " +
  "on the piece's page in Admin, then add it again."

/** Why an edit can't add a piece to an order, in the operator's words, or null when it can. */
export function whyNotAdded(piece: AddedPiece, order: JoinedOrder): string | null {
  const { payment_method, charged, stock, delivery } = order
  if (!piece.gst_rate_class) return NO_RATE_CLASS
  if (payment_method === "cod" && !piece.cod_eligible) {
    return `This piece isn't sold with cash on delivery. ${ON_ITS_OWN} and pay online.`
  }
  if (!charged) {
    return `This order was charged no GST, so no invoice could hold a new piece. ${ON_ITS_OWN}.`
  }
  if (!delivery) {
    return `This order has no delivery address in India, so a new piece can't be taxed. ${ON_ITS_OWN}.`
  }
  if (supplyTypeOf(delivery.code, stock.code) !== charged.supply) {
    const [tax, where] =
      charged.supply === "intra_state" ? ["CGST and SGST", "inside"] : ["IGST", "outside"]
    return (
      `This order was charged ${tax}, as a delivery ${where} ${stock.name} is, and its address is in ` +
      `${delivery.name} now, so a new piece would be taxed another way. ${ON_ITS_OWN}.`
    )
  }
  const rate = rateOf(piece.gst_rate_class, piece, order)
  return rate > charged.rate_bp
    ? `This piece is taxed at ${percentFromRateBp(rate)}%, and the order's delivery at ` +
        `${percentFromRateBp(charged.rate_bp)}%. ${ON_ITS_OWN}.`
    : null
}

const rateOf = (rateClass: GstRateClass, { price_paise }: AddedPiece, order: JoinedOrder): RateBp =>
  gstRateBp(rateClass, price_paise, order.placed_at)

/** The facts of these pieces, by their ids. */
export async function factsOfPieces(
  query: Query,
  ids: readonly (string | null)[]
): Promise<(id: string | null) => PieceFacts> {
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "product_details.gst_rate_class", "product_details.cod_eligible"],
    filters: { id: ids.flatMap((id) => id ?? []) },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const pieces = data as unknown as readonly Readonly<{
    id: string
    product_details?: Partial<PieceFacts> | null
  }>[]
  return (id) => {
    const facts = pieces.find((piece) => piece.id === id)?.product_details
    return {
      gst_rate_class: facts?.gst_rate_class ?? null,
      cod_eligible: facts?.cod_eligible ?? false,
    }
  }
}

/** A line of an order as its open edit would leave it, with what the edit does to it. */
type LineAhead = Readonly<{
  id: string
  product_id: string | null
  unit_price: BigNumberInput
  actions?: readonly Readonly<{ action: string }>[]
}>

/** An order as this reads it, beside its way to pay. */
type OrderRow = Parameters<typeof paymentMethodOf>[0] &
  Readonly<{
    shipping_address?: Readonly<{ province?: string | null }> | null
    shipping_methods?: readonly (Readonly<{ tax_lines?: TaxLineRow[] | null }> | null)[] | null
  }>

/**
 * Refuses an open edit that adds a piece which can't go in. Its caller holds the lock that Medusa's
 * workflows of an edit take.
 */
export async function refuseAddedPieces(
  container: MedusaContainer,
  orderId: string
): Promise<void> {
  const { items } = await container.resolve(Modules.ORDER).previewOrderChange(orderId)
  // Medusa hands each line that the edit touches the edit's own actions on it. Its type leaves them out.
  const added = ((items ?? []) as unknown as readonly LineAhead[]).filter(({ actions }) =>
    actions?.some(({ action }) => action === ChangeActionType.ITEM_ADD)
  )
  if (added.length === 0) return
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [order, factsOf] = await Promise.all([
    readJoinedOrder(query, orderId),
    factsOfPieces(
      query,
      added.map(({ product_id }) => product_id)
    ),
  ])
  for (const { product_id, unit_price } of added) {
    const why = whyNotAdded({ ...factsOf(product_id), price_paise: paiseOf(unit_price) }, order)
    if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
  }
}

async function readJoinedOrder(query: Query, orderId: string): Promise<JoinedOrder> {
  const [{ data }, warehouse] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        ...["id", "shipping_address.province"],
        ...["shipping_methods.tax_lines.code", "shipping_methods.tax_lines.rate"],
        ...PAYMENT_METHOD_FIELDS,
      ],
      filters: { id: orderId },
    }),
    findWarehouse(query),
  ])
  const order = data[0] as unknown as OrderRow
  const charged = taxLinesOf(order.shipping_methods?.[0]?.tax_lines)
  return {
    placed_at: new Date(order.created_at),
    payment_method: paymentMethodOf(order),
    charged: charged.length > 0 ? rateAndSupplyOf(charged) : null,
    stock: findIndianState(warehouse?.address.province ?? "")!,
    delivery: findIndianState(order.shipping_address?.province ?? "") ?? null,
  }
}
