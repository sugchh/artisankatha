import { formatINR, toPaise } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

// GET /store/customers/me/orders/:id/receipt: an order as a few lines of plain text, for a shopper
// who wants to print it or keep it with their papers. Medusa's own authenticate("customer") stands
// in front of every route under /store/customers/me, so a request without a customer's token
// answers 401 before this runs, and an id that names no order answers 404.

const RECEIPT_FIELDS = [
  "display_id",
  "created_at",
  "items.title",
  "items.quantity",
  "items.total",
  "total",
] as const

// Query hands an order line's quantity and amounts as Medusa's BigNumber.
type ReceiptRow = Readonly<{
  display_id: number
  created_at: string | Date
  items: readonly Readonly<{ title: string; quantity: unknown; total: unknown }>[] | null
  total: unknown
}>

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { id } = req.params
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [...RECEIPT_FIELDS],
    filters: { id, is_draft_order: false },
  })
  const order = data[0] as ReceiptRow | undefined
  if (!order)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order with id: ${id} was not found`)

  const lines = [
    `ArtisanKatha, order #${order.display_id}`,
    `Placed ${new Date(order.created_at).toISOString().slice(0, 10)}`,
    "",
    ...(order.items ?? []).map(
      (item) =>
        `${Number(item.quantity)} × ${item.title}  ${formatINR(toPaise(Number(item.total)))}`
    ),
    "",
    `Total  ${formatINR(toPaise(Number(order.total)))}`,
  ]
  res.type("text/plain").send(`${lines.join("\n")}\n`)
}
