import {
  includedSentences,
  netQuantity,
  optionLine,
  productDetailsFor,
  rateBpFromPercent,
  resolveFacts,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import {
  PAYMENT_METHOD_FIELDS,
  addressFields,
  orderAddress,
  paymentMethodOf,
} from "../../lib/order-view"
import { readListingValues } from "../catalog/listing-values"
import { specWords } from "../catalog/shape"
import type { InvoiceSource, InvoiceSourceItem, SourceTaxLine } from "./snapshot"

// What the invoice reads of its order (ADR 0140), in one Query read that follows each line to its
// piece and its variant, as the sales count does: the order's own lines, amounts, tax lines and
// addresses, which are what was bought, and of each piece what the declaration states that the
// order line doesn't keep (its HSN, its net quantity and what is included) as they stand when the
// invoice is issued. The listing values are another read, for the facts' own words, and the pieces that
// an edit took out are a third, for the rate that the delivery was charged at. The order's address and
// way to pay are read as the order view reads them.

const ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "is_draft_order",
  "total",
  "credit_lines.amount",
  "items.id",
  "items.title",
  "items.product_title",
  "items.variant_sku",
  "items.product_type",
  "items.quantity",
  "items.unit_price",
  "items.total",
  "items.tax_lines.code",
  "items.tax_lines.rate",
  "items.product.hs_code",
  "items.product.type.value",
  "items.product.variants.id",
  "items.product.product_details.*",
  "items.variant.options.value",
  "items.variant.options.option.title",
  "shipping_methods.total",
  "shipping_methods.tax_lines.code",
  "shipping_methods.tax_lines.rate",
  ...addressFields("shipping_address"),
  ...addressFields("billing_address"),
  ...PAYMENT_METHOD_FIELDS,
] as const

/** An order line as ORDER_FIELDS reads it, with its piece and its variant through their links. */
type LineRow = Readonly<{
  id: string
  title: string
  product_title?: string | null
  variant_sku?: string | null
  product_type?: string | null
  quantity: unknown
  unit_price: unknown
  total: unknown
  tax_lines?: readonly ({ code?: string | null; rate?: unknown } | null)[] | null
  product?: Readonly<{
    hs_code?: string | null
    type?: Readonly<{ value: string }> | null
    variants?: readonly unknown[] | null
    product_details?: unknown
  }> | null
  variant?: Readonly<{
    options?:
      readonly ({ value: string; option?: Readonly<{ title: string }> | null } | null)[] | null
  }> | null
}>

/** A delivery method as ORDER_FIELDS reads it. */
type MethodRow = Readonly<{
  total: unknown
  tax_lines?: readonly ({ code?: string | null; rate?: unknown } | null)[] | null
}>

/**
 * The order, ready for the snapshot. Refuses an order that a truthful invoice can't be written for:
 * a cancelled or a draft order before anything else is read, then one without a delivery address,
 * a piece without its HSN code, item type or facts, or more than one delivery.
 */
export async function readInvoiceSource(
  container: MedusaContainer,
  orderId: string
): Promise<InvoiceSource> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: [...ORDER_FIELDS],
    filters: { id: orderId },
  })
  const order = orders[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} was not found`)
  if (order.status === "canceled") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order #${order.display_id} is cancelled, and a cancelled order is never invoiced`
    )
  }
  // An order the operator drafts in Admin isn't a sale until it is placed.
  if (order.is_draft_order) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order #${order.display_id} is a draft, and a draft order is never invoiced`
    )
  }
  if (!order.shipping_address) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order ${orderId} has no delivery address`
    )
  }

  // Query's answer is typed only where Medusa generated its types, which a fresh clone and the
  // check don't have, so the order's lines and delivery methods name what they read.
  const methods = (
    (order.shipping_methods ?? []) as unknown as readonly (MethodRow | null)[]
  ).flatMap((method) => (method ? [method] : []))
  if (methods.length > 1) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order ${orderId} has ${methods.length} delivery methods; an invoice states one`
    )
  }
  const [method] = methods

  const values = await readListingValues(query)
  const schema = productDetailsFor(values)
  const items = ((order.items ?? []) as unknown as readonly (LineRow | null)[]).flatMap((item) =>
    item ? [item] : []
  )

  return {
    order_id: order.id,
    display_id: Number(order.display_id),
    payment_method: paymentMethodOf(order),
    // Query hands an order's amounts as Medusa's BigNumber. The snapshot takes plain numbers and
    // rounds each to paise once.
    total: Number(order.total),
    credited: creditedOff(order),
    items: items.map((item): InvoiceSourceItem => {
      const { product } = item
      const title = item.product_title ?? item.title
      const saved = schema.safeParse(product?.product_details)
      const hsn = product?.hs_code
      const genericName = item.product_type ?? product?.type?.value
      if (!product || !hsn || !genericName || !saved.success) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `${title} in order ${orderId} has no HSN code, item type or listing details to invoice; complete it in Admin first`
        )
      }
      const facts = resolveFacts(saved.data, values)
      // The ordered variant's options as they stand, since Medusa leaves the line's
      // `variant_option_values` empty: the option the bag named the line by.
      const option = optionLine(
        { variants: product.variants ?? [] },
        {
          options: (item.variant?.options ?? []).flatMap((value) =>
            value?.option ? [{ title: value.option.title, value: value.value }] : []
          ),
        }
      )
      return {
        item_id: item.id,
        description: option ? `${title}, ${option}` : title,
        included: includedSentences(saved.data),
        sku: item.variant_sku ?? null,
        hsn,
        generic_name: genericName,
        net_quantity: netQuantity({
          whats_included: facts.whats_included,
          specs: specWords(facts.specs),
        }),
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price),
        total: Number(item.total),
        tax_lines: taxLinesOf(item.tax_lines),
      }
    }),
    taken_out: await readTakenOut(
      container,
      orderId,
      items.map(({ id }) => id)
    ),
    shipping: method
      ? { total: Number(method.total), tax_lines: taxLinesOf(method.tax_lines) }
      : null,
    billing_address: order.billing_address ? orderAddress(order.billing_address) : null,
    shipping_address: orderAddress(order.shipping_address),
  }
}

/** An order's line in one of its versions, as Medusa's order module keeps it. Its type leaves it out. */
type VersionedLine = Readonly<{
  item: Readonly<{ id: string; tax_lines?: LineRow["tax_lines"] }> | null
}>

/** The tax lines of each line that the order had once and has no more: Query reads the last version alone. */
async function readTakenOut(
  container: MedusaContainer,
  orderId: string,
  standing: readonly string[]
): Promise<SourceTaxLine[][]> {
  const orders = container.resolve(Modules.ORDER) as unknown as Readonly<{
    listOrderItems: (filters: object, config: object) => Promise<VersionedLine[]>
  }>
  const lines = await orders.listOrderItems(
    { order_id: orderId },
    { relations: ["item", "item.tax_lines"], take: null }
  )
  const gone = new Map(
    lines.flatMap(({ item }) => (item && !standing.includes(item.id) ? [[item.id, item]] : []))
  )
  return [...gone.values()].map(({ tax_lines }) => taxLinesOf(tax_lines))
}

/** An order's credit lines as Query reads them. */
type CreditLines = Readonly<{
  credit_lines?: readonly (Readonly<{ amount?: unknown }> | null)[] | null
}>

/**
 * What refunds took off an order's total that nothing was owed for, in rupees. Medusa writes a credit
 * line for each, and leaves the order's lines at their own amounts.
 */
export function creditedOff(order: unknown): number {
  const { credit_lines } = order as CreditLines
  return (credit_lines ?? []).reduce((sum, line) => sum + Number(line?.amount ?? 0), 0)
}

/** A tax line as Medusa keeps it. */
export type TaxLineRow = Readonly<{ code?: string | null; rate?: unknown }> | null | undefined

/** A line's tax lines as Medusa keeps them, their percentages in basis points. */
export function taxLinesOf(lines: readonly TaxLineRow[] | null | undefined): SourceTaxLine[] {
  return (lines ?? []).flatMap((line) =>
    line?.code ? [{ code: line.code, rate_bp: rateBpFromPercent(Number(line.rate)) }] : []
  )
}
