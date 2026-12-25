import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ChangeActionType,
  ContainerRegistrationKeys,
  MedusaError,
  OrderChangeStatus,
  OrderChangeType,
  ReturnStatus,
} from "@medusajs/framework/utils"

// Medusa's Receive items, begun on a return that is in already (ADR 0192). Medusa takes the receive and
// refuses its pieces, so a change of the order stays open that Admin has no button for, and Refund and
// Cancel order refuse the order for good.
//
// It is the same while only some of a return's pieces are in (ADR 0197). Just after Save, Admin's page
// begins the next receive by itself and fills in every piece that was asked back, which is more than there
// is left, so Medusa refuses them. That receive may be begun, and one with no piece in it is nobody's work:
// whatever has to write on the order closes it first (open-changes.ts).

type Many<Row> = readonly (Row | null)[] | null
type ReturnRow = Readonly<{
  status: string
  canceled_at?: string | Date | null
  items?: Many<Readonly<{ quantity: unknown }>>
}>
/** A go of a return, as Medusa keeps it: the change of the order that its receipt confirmed. */
export type ReceiptRow = Readonly<{
  actions?: Many<Readonly<{ action: string; details?: Readonly<{ quantity?: unknown }> | null }>>
}>

/** What a receipt took in, whole or damaged. */
const RECEIVES: readonly string[] = [
  ChangeActionType.RECEIVE_RETURN_ITEM,
  ChangeActionType.RECEIVE_DAMAGED_RETURN_ITEM,
]

/** What some receives have of pieces, line by line. */
const takenIn = (receipts: readonly ReceiptRow[]) =>
  receipts
    .flatMap(({ actions }) => actions ?? [])
    .flatMap((one) => (one && RECEIVES.includes(one.action) ? [one.details ?? null] : []))

const piecesOf = (rows: readonly (Readonly<{ quantity?: unknown }> | null)[]) =>
  rows.reduce((sum, row) => sum + Number(row?.quantity ?? 0), 0)

/**
 * Whether every piece of a return is in. Its status alone doesn't tell: Medusa writes the last go of a
 * return over those before it (2.23.1), so one that came in two goes reads as partly received for good.
 * Each go is a change of the order, so those are added up.
 *
 * One that reads as asked for has a go that a run died in, after the order had its pieces and before the
 * return's own row said so. It isn't in: receiving it once more ends it, and gives its credit note.
 */
export function isAllIn(
  { status, items }: Pick<ReturnRow, "status" | "items">,
  receipts: readonly ReceiptRow[]
): boolean {
  if (status === ReturnStatus.RECEIVED) return true
  if (status === ReturnStatus.REQUESTED) return false
  return piecesOf(takenIn(receipts)) >= piecesOf(items ?? [])
}

/** Whether nothing is typed into a receive, neither a piece that came whole nor a damaged one. */
export const isEmpty = (receive: ReceiptRow): boolean => takenIn([receive]).length === 0

/**
 * Refuses to begin a receive that nothing is left for. Its caller holds the lock of the order's refunds,
 * and so does the confirm of a receive, which this then sees.
 */
export async function refuseReceived(container: MedusaContainer, returnId: string): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: returns }, { data: receipts }] = await Promise.all([
    query.graph({
      entity: "return",
      fields: ["status", "canceled_at", "items.quantity"],
      filters: { id: returnId },
    }),
    query.graph({
      entity: "order_change",
      fields: ["actions.action", "actions.details"],
      filters: {
        return_id: returnId,
        change_type: OrderChangeType.RETURN_RECEIVE,
        status: OrderChangeStatus.CONFIRMED,
      },
    }),
  ])
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const row = returns[0] as unknown as ReturnRow | undefined
  // One that is gone or cancelled is Medusa's to refuse.
  if (!row || row.canceled_at || !isAllIn(row, receipts as unknown as ReceiptRow[])) return
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    "This return is received already. Nothing is left to do for it."
  )
}

/**
 * Refuses a piece typed into a receive that is over, such as one that the store closed. Medusa's own
 * words name a change of the order, which the page shows nowhere. Its caller holds the lock of the
 * order's refunds, as whoever closes one does.
 */
export async function refuseClosed(container: MedusaContainer, returnId: string): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order_change",
    fields: ["id"],
    filters: {
      return_id: returnId,
      change_type: OrderChangeType.RETURN_RECEIVE,
      status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
    },
  })
  if (data.length > 0) return
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    "This receive isn't open any more, so nothing was typed into it. The store closes one with no pieces in it when a refund, a cancellation or a parcel of the order goes on. Reload the page, and type the pieces again."
  )
}
