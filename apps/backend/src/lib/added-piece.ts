import {
  findIndianState,
  gstRateBp,
  gstTaxLines,
  percentFromRateBp,
  rateAndSupplyOf,
  supplyTypeOf,
  type GstRateClass,
  type GstSupply,
  type GstTaxLine,
  type IndianState,
  type Paise,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import {
  ChangeActionType,
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"

import GstTaxProvider from "../modules/gst/service"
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

const refuse = (words: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
}

/** A piece's GST rate class. One without any is refused in the operator's words. */
export function rateClassOf({ gst_rate_class }: PieceFacts): GstRateClass {
  return (
    gst_rate_class ??
    refuse(
      "This piece has no GST rate class, so the tax in its price can't be told. Pick one in Listing " +
        "details on the piece's page in Admin, then add it again."
    )
  )
}

/** What a piece costs that an edit adds, in paise. Medusa takes a price under nought too. */
export function addedPricePaise(unit_price: BigNumberInput): Paise {
  const price = paiseOf(unit_price)
  return price < 0 ? refuse("A piece can't cost less than ₹0. Nothing was saved.") : price
}

/** The tax lines of a piece that joins an order. One that can't is refused in the operator's words. */
export function taxOfAddedPiece(piece: AddedPiece, order: JoinedOrder): readonly GstTaxLine[] {
  const rateClass = rateClassOf(piece)
  if (order.payment_method === "cod" && !piece.cod_eligible) {
    return refuse(`This piece isn't sold with cash on delivery. ${ON_ITS_OWN} and pay online.`)
  }
  const { charged, stock, delivery } = order
  if (!charged) {
    return refuse(
      `This order was charged no GST, so no invoice could hold a new piece. ${ON_ITS_OWN}.`
    )
  }
  if (!delivery) {
    return refuse(
      `This order has no delivery address in India, so a new piece can't be taxed. ${ON_ITS_OWN}.`
    )
  }
  if (supplyTypeOf(delivery.code, stock.code) !== charged.supply) {
    const [tax, where] =
      charged.supply === "intra_state" ? ["CGST and SGST", "inside"] : ["IGST", "outside"]
    return refuse(
      `This order was charged ${tax}, as a delivery ${where} ${stock.name} is, and its address is in ` +
        `${delivery.name} now, so a new piece would be taxed another way. ${ON_ITS_OWN}.`
    )
  }
  const rate = gstRateBp(rateClass, piece.price_paise, order.placed_at)
  if (rate > charged.rate_bp) {
    return refuse(
      `This piece is taxed at ${percentFromRateBp(rate)}%, and the order's delivery at ` +
        `${percentFromRateBp(charged.rate_bp)}%. ${ON_ITS_OWN}.`
    )
  }
  return gstTaxLines(rate, charged.supply)
}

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

/** A tax line of an order's line, as Medusa keeps it. */
type TaxLineOfItem = Readonly<{
  code: string
  rate: number
  description?: string | null
  provider_id?: string | null
}>

/** A line of an order with the tax lines it has, or is to have. */
export type TaxedItem = Readonly<{ item_id: string; tax_lines: readonly TaxLineOfItem[] }>

/** A line of an order as its open edit would leave it, with what the edit does to it. */
type LineAhead = Readonly<{
  id: string
  product_id: string | null
  unit_price: BigNumberInput
  tax_lines?: readonly TaxLineOfItem[]
  actions?: readonly Readonly<{ action: string }>[]
}>

/** An order as this reads it, beside its way to pay. */
type OrderRow = Parameters<typeof paymentMethodOf>[0] &
  Readonly<{
    shipping_address?: Readonly<{ province?: string | null }> | null
    shipping_methods?: readonly (Readonly<{ tax_lines?: TaxLineRow[] | null }> | null)[] | null
  }>

/**
 * Looks at each piece that an open edit adds, at the price that the edit gives it: refuses one that can't
 * go in, and puts the others' tax lines right. Medusa writes those once, as the piece is added and at the
 * shop's own price, so a new price could leave another rate on them. Answers the lines whose tax it wrote,
 * with what they had. Its caller holds the lock that Medusa's workflows of an edit take.
 */
export async function settleAddedPieces(
  container: MedusaContainer,
  orderId: string
): Promise<TaxedItem[]> {
  const { items } = await container.resolve(Modules.ORDER).previewOrderChange(orderId)
  // Medusa hands each line that the edit touches the edit's own actions on it. Its type leaves them out.
  const added = ((items ?? []) as unknown as readonly LineAhead[]).filter(({ actions }) =>
    actions?.some(({ action }) => action === ChangeActionType.ITEM_ADD)
  )
  if (added.length === 0) return []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [order, factsOf] = await Promise.all([
    readJoinedOrder(query, orderId),
    factsOfPieces(
      query,
      added.map(({ product_id }) => product_id)
    ),
  ])
  const wrong = added.flatMap(({ id, product_id, unit_price, tax_lines = [] }) => {
    const piece = { ...factsOf(product_id), price_paise: addedPricePaise(unit_price) }
    const right = taxOfAddedPiece(piece, order)
    const now = taxLinesOf(tax_lines)
    const isRight =
      now.length === right.length &&
      right.every(({ code, rate_bp }) =>
        now.some((line) => line.code === code && line.rate_bp === rate_bp)
      )
    return isRight ? [] : [{ item_id: id, now: tax_lines, right }]
  })
  await writeTaxLines(
    container,
    wrong.map(({ item_id, right }) => ({
      item_id,
      tax_lines: right.map(({ code, rate_bp }) => ({
        ...{ code, rate: percentFromRateBp(rate_bp) },
        ...{ description: code, provider_id: GstTaxProvider.identifier },
      })),
    }))
  )
  return wrong.map(({ item_id, now }) => ({ item_id, tax_lines: now }))
}

/** Medusa's order module as it runs: it deletes by what it finds too, which its type leaves out. */
type TaxLineWrites = Readonly<{
  deleteOrderLineItemTaxLines: (found: Readonly<{ item_id: string[] }>) => Promise<void>
  createOrderLineItemTaxLines: (
    rows: (TaxLineOfItem & Readonly<{ item_id: string }>)[]
  ) => Promise<unknown>
}>

/** Gives each of these lines these tax lines, in place of whatever it has. */
export async function writeTaxLines(
  container: MedusaContainer,
  items: readonly TaxedItem[]
): Promise<void> {
  if (items.length === 0) return
  const orders = container.resolve(Modules.ORDER) as unknown as TaxLineWrites
  await orders.deleteOrderLineItemTaxLines({ item_id: items.map(({ item_id }) => item_id) })
  await orders.createOrderLineItemTaxLines(
    items.flatMap(({ item_id, tax_lines }) =>
      tax_lines.map(({ code, rate, description, provider_id }) => ({
        ...{ item_id, code, rate, description, provider_id },
      }))
    )
  )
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
