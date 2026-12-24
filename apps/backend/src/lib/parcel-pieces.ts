import { asValue } from "@medusajs/framework/awilix"
import type {
  Context,
  IInventoryService,
  IOrderModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { WAITS_FOR_CHANGE } from "../modules/logistics/waiting-scans"
import { assertHeld } from "./lease"
import { A_REFUND, openChangeOf } from "./open-changes"
import { standIn, type Method } from "./stand-in"

// What an order's lines and the shelf say of its parcel (ADR 0192). Medusa writes the two beside the
// fulfilment, each by itself, and undoes what it can when one fails. A backend that died in it, or an
// answer that was lost, left an order that read as sent and had no parcel, or a parcel whose order said
// that nothing was sent, and nobody could go on from either. And nothing told whether the pieces had been
// taken off the shelf already, so the next press took them again.
//
// So the store writes the two itself, after the fulfilment and from it (`settlePieces`), and Medusa's own
// workflows run without them (`withoutPieces`). An order's lines say what its standing fulfilments have.
// A piece leaves the shelf in the same write that ends its reservation, and comes back in the one that
// makes it again: one that is still reserved hasn't left. Each write shows whether it was done, so a
// parcel goes on from wherever a run left it, forwards by Create shipment, a courier's scan or Admin's
// marks, and backwards by Admin's Cancel.
//
// A reservation is of a parcel's pieces only when it is older than the parcel. An edit of the order makes
// a new one, and Medusa reserves the line's whole new number then, the pieces that have gone too (2.23.1
// reads their number where it isn't). `settleShelf` puts that right as the edit is confirmed.

type Quantity = "quantity" | "fulfilled_quantity" | "shipped_quantity" | "delivered_quantity"

/** An order's line, as `PIECES_FIELDS` reads it. */
export type PieceLine = Readonly<{
  id: string
  detail?: Partial<Readonly<Record<Quantity, unknown>>> | null
  /** Null once the piece is deleted in Admin. */
  variant?: Readonly<{
    manage_inventory?: boolean | null
    inventory_items?:
      | readonly (Readonly<{ inventory_item_id: string; required_quantity?: unknown }> | null)[]
      | null
  }> | null
}>

/** A fulfilment of an order with its pieces, as `PIECES_FIELDS` reads it. */
export type PieceParcel = Readonly<{
  id: string
  created_at?: string | Date
  canceled_at?: string | Date | null
  items?:
    | readonly (Readonly<{
        line_item_id?: string | null
        inventory_item_id?: string | null
        quantity: unknown
      }> | null)[]
    | null
}>

export type PiecesOrder = Readonly<{
  items?: readonly (PieceLine | null)[] | null
  fulfillments?: readonly (PieceParcel | null)[] | null
}>

/** What the rules here read of an order, for Query. */
export const PIECES_FIELDS = [
  "items.id",
  "items.detail.quantity",
  "items.detail.fulfilled_quantity",
  "items.variant.manage_inventory",
  "items.variant.inventory_items.inventory_item_id",
  "items.variant.inventory_items.required_quantity",
  "fulfillments.id",
  "fulfillments.created_at",
  "fulfillments.canceled_at",
  "fulfillments.items.line_item_id",
  "fulfillments.items.inventory_item_id",
  "fulfillments.items.quantity",
] as const

/** How many of a line there are, how many the line says went, and how many its standing parcels have. */
type LinePieces = Readonly<{
  line: PieceLine
  all: number
  sent: number
  held: number
  /** When its newest parcel was made that isn't cancelled yet, in ms: `Infinity` when there is none. */
  parcelAt: number
}>

const count = ({ detail }: PieceLine, key: Quantity) => Number(detail?.[key] ?? 0)

/** The pieces of an order's lines. A parcel that is `leaving` counts as cancelled already. */
export function piecesOfLines(order: PiecesOrder, leaving?: string): LinePieces[] {
  const booked = (order.fulfillments ?? []).filter(
    (parcel): parcel is PieceParcel => !!parcel && !parcel.canceled_at
  )
  const standing = booked.filter(({ id }) => id !== leaving)
  return (order.items ?? []).flatMap((line) => {
    if (!line) return []
    const own = booked.filter(({ items }) => items?.some((one) => one?.line_item_id === line.id))
    const made = own.flatMap(({ created_at }) => (created_at ? new Date(created_at).getTime() : []))
    const parcelAt = made.length > 0 ? Math.max(...made) : Infinity
    const held = standing.reduce((sum, { items }) => {
      // A piece made of several of a kind has one of these for each, all sent together.
      const item = (items ?? []).find((one) => one?.line_item_id === line.id)
      if (!item) return sum
      const unit = (line.variant?.inventory_items ?? []).find(
        (one) => one?.inventory_item_id === item.inventory_item_id
      )
      return sum + Number(item.quantity) / (Number(unit?.required_quantity) || 1)
    }, 0)
    const [all, sent] = [count(line, "quantity"), count(line, "fulfilled_quantity")]
    return [{ line, all, sent, held, parcelAt }]
  })
}

/** Whether an order's lines say less than its standing parcels have: a run stopped halfway. */
export const isHalfSent = (order: PiecesOrder): boolean =>
  piecesOfLines(order).some(({ sent, held }) => sent < held)

const refuse = (words: string, code?: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, words, code)
}

/** An order with what the rules here read of it, or null when there is nothing to send of it any more. */
async function readPieces(container: MedusaContainer, orderId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "display_id", "status", ...PIECES_FIELDS],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as
    (PiecesOrder & Readonly<{ display_id: unknown; status: string }>) | undefined
  if (!order || order.status === "canceled") return null
  assertHeld()
  return order
}

/**
 * Has the shelf and the reservations say what went of an order's lines, as far as the lines say it. Before
 * an edit of the order is confirmed, since it makes the reservations anew that would show what a dead run
 * left on the shelf, and after it, since Medusa reserves the pieces that have gone once more.
 */
export async function settleShelf(container: MedusaContainer, orderId: string): Promise<void> {
  const order = await readPieces(container, orderId)
  const went = piecesOfLines(order ?? {}).filter(({ sent, held }) => held > 0 && sent >= held)
  await moveStock(container, went, "out")
}

/**
 * Has an order's lines and the shelf say what its standing parcels have, and writes nothing when they
 * do. A parcel that is `leaving` is about to be cancelled, so its pieces come back. Whoever runs this
 * holds the lock of the order's parcel, and that of its refunds.
 */
export async function settlePieces(
  container: MedusaContainer,
  orderId: string,
  leaving?: string
): Promise<void> {
  const order = await readPieces(container, orderId)
  if (!order) return

  const name = `Order #${Number(order.display_id)}`
  const lines = piecesOfLines(order, leaving)
  const back = lines.filter(({ sent, held }) => sent > held)
  const more = lines.filter(({ sent, held }) => sent < held)
  if (more.some(({ all, held }) => held > all)) {
    refuse(
      `${name} was changed after its parcel was booked, and the parcel has more pieces than the order. Cancel its fulfilment, then press Create shipment again.`
    )
  }
  const open = back.length + more.length > 0 && (await openChangeOf(container, orderId))
  if (open) {
    const then =
      open === A_REFUND
        ? "The store finishes that by itself within a few minutes."
        : "Confirm it or cancel it in Admin first."
    refuse(
      `${name} has ${open} that isn't finished, so its parcel can't go on. ${then}`,
      WAITS_FOR_CHANGE
    )
  }

  const orders = container.resolve(Modules.ORDER)
  const parcel = (order.fulfillments ?? []).find((one) => one && !one.canceled_at)
  const change = (of: readonly LinePieces[], reference_id: string | undefined) => ({
    order_id: orderId,
    reference: Modules.FULFILLMENT,
    reference_id,
    items: of.map(({ line, sent, held }) => ({ id: line.id, quantity: Math.abs(held - sent) })),
  })
  // Back on the shelf first, and off it last: a piece is reserved whenever its order may still lose it.
  if (back.length > 0) {
    await moveStock(container, back, "back")
    await orders.cancelFulfillment(change(back, leaving))
  }
  if (more.length > 0) await orders.registerFulfillment(change(more, parcel?.id))
  await moveStock(
    container,
    lines.filter(({ held }) => held > 0),
    "out"
  )
}

/** A reservation as Medusa's inventory keeps it, deleted or not. */
type PieceReservation = Readonly<{
  id: string
  line_item_id?: string | null
  inventory_item_id: string
  location_id: string
  quantity: unknown
  created_at: string | Date
  deleted_at?: unknown
}>

/** What one line has to have changed of one thing on the shelf. */
type StockMove = Readonly<{
  line_item_id: string
  inventory_item_id: string
  location_id: string
  /** What the shelf gets, below nothing when it goes: nothing when only the reservation is over. */
  shelf: number
  /** What is reserved for the line from then on, by which of its reservations, and the rest of those. */
  reserved: number
  by: PieceReservation | null
  over: readonly string[]
}>

/**
 * What is left to move for the parcels of these lines: off the shelf with what they have, or back on it
 * with what the lines say more. `reservations` are the lines' own, the newest first, deleted ones too.
 * What a reservation from before the parcel says of its pieces is so: they are on the shelf while it has
 * them. One from after it is an edit's and says nothing, but for a line that doesn't say yet that its
 * pieces went, since they leave the shelf last. The two disagree only when a run died that sent such a line
 * after an edit: its pieces then stay on the count. Taken off, every order that was edited after its parcel
 * would lose them twice, which happens without a crash.
 */
export function stockMoves(
  lines: readonly LinePieces[],
  reservations: readonly PieceReservation[],
  way: "out" | "back"
): StockMove[] {
  return lines.flatMap(({ line, all, sent, held, parcelAt }) =>
    (line.variant?.manage_inventory ? (line.variant.inventory_items ?? []) : []).flatMap((unit) => {
      const own = reservations.filter(
        (row) => row.line_item_id === line.id && row.inventory_item_id === unit?.inventory_item_id
      )
      // Nothing was ever reserved of it, so Medusa took nothing off the shelf for it either.
      if (!unit || !own[0]) return []
      const live = own.filter(({ deleted_at }) => !deleted_at)
      const older = own.filter(({ created_at }) => new Date(created_at).getTime() < parcelAt)
      const sum = (rows: readonly PieceReservation[]) =>
        rows.reduce((total, { quantity }) => total + Number(quantity), 0)
      const kept = sum(live.filter((row) => older.includes(row)))
      const each = Number(unit.required_quantity) || 1
      const rest = (all - held) * each
      const move = (shelf: number, reserved: number, by: PieceReservation | null) => ({
        ...{ line_item_id: line.id, inventory_item_id: unit.inventory_item_id },
        ...{ location_id: own[0]!.location_id, shelf, reserved, by },
        over: live.flatMap(({ id }) => (id === by?.id ? [] : [id])),
      })
      if (way === "back") {
        // On the reservation from before the parcel again, which shows that they came back.
        const pieces = (sent - held) * each
        const reserved = Math.min(rest, sum(live) + pieces)
        return kept < rest ? [move(pieces, reserved, older[0] ?? null)] : []
      }
      if (sum(live) <= rest) return []
      const gone = sent >= held && kept - rest < held * each
      return [move(gone ? 0 : -held * each, rest, rest > 0 ? live[0]! : null)]
    })
  )
}

/** Takes the pieces of these lines off the shelf, or puts them back on it, unless that was done. */
async function moveStock(
  container: MedusaContainer,
  lines: readonly LinePieces[],
  way: "out" | "back"
): Promise<void> {
  const inventory = container.resolve(Modules.INVENTORY)
  const kinds = lines.flatMap(({ line }) =>
    (line.variant?.inventory_items ?? []).flatMap((unit) => unit?.inventory_item_id ?? [])
  )
  if (kinds.length === 0) return
  // The lock that Medusa's own steps move a piece under.
  await container.resolve(Modules.LOCKING).execute([...new Set(kinds)], async () => {
    const reservations = await inventory.listReservationItems(
      { line_item_id: lines.map(({ line }) => line.id) },
      { withDeleted: true, order: { created_at: "DESC" }, take: null as never }
    )
    for (const move of stockMoves(lines, reservations as PieceReservation[], way)) {
      const { line_item_id, inventory_item_id, location_id, shelf, reserved, by, over } = move
      await inOneWrite(inventory, async (context) => {
        if (shelf !== 0) {
          await inventory.adjustInventory(inventory_item_id, location_id, shelf, context)
        }
        if (over.length > 0) await inventory.softDeleteReservationItems([...over], {}, context)
        if (reserved === 0) return
        // What comes back is kept for its order, whatever else the shelf is short of.
        const kept = { quantity: reserved, ...(shelf > 0 && { allow_backorder: true }) }
        if (!by) {
          const row = { line_item_id, inventory_item_id, location_id }
          return void (await inventory.createReservationItems([{ ...row, ...kept }], context))
        }
        if (by.deleted_at) await inventory.restoreReservationItems([by.id], {}, context)
        await inventory.updateReservationItems([{ id: by.id, ...kept }], context)
      })
    }
  })
}

/** Makes several writes of Medusa's inventory one: all of them are saved, or none. */
async function inOneWrite(
  inventory: IInventoryService,
  write: (context: Context) => Promise<void>
): Promise<void> {
  const { baseRepository_ } = inventory as unknown as {
    baseRepository_: { transaction: (task: (manager: unknown) => Promise<void>) => Promise<void> }
  }
  await baseRepository_.transaction((transactionManager) => write({ transactionManager }))
}

/**
 * The container that Medusa's own workflows of a parcel run in: they write the fulfilment, and the store
 * the rest (`settlePieces`). They read the inventory and change nothing in it. Of the order's lines they
 * write what left and what arrived, but for what the lines say already: the answer to such a write was
 * lost once, and Medusa undid the fulfilment's part alone.
 */
export function withoutPieces(container: MedusaContainer): MedusaContainer {
  const orders = container.resolve(Modules.ORDER)
  let wrote = false
  const unlessWritten =
    (key: Quantity, method: "registerShipment" | "registerDelivery") =>
    async (data: Parameters<IOrderModuleService["registerDelivery"]>[0], context?: Context) => {
      const { data: rows } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order",
        fields: ["items.id", "items.detail.fulfilled_quantity", `items.detail.${key}`],
        filters: { id: data.order_id },
      })
      const lines = (rows[0] as unknown as PiecesOrder | undefined)?.items ?? []
      const items = (data.items ?? []).filter(({ id, quantity }) => {
        const line = lines.find((one) => one?.id === id)
        return !line || count(line, key) + Number(quantity) <= count(line, "fulfilled_quantity")
      })
      if (items.length === 0) return
      wrote = true
      await orders[method]({ ...data, items }, context)
    }
  const nothing = async () => {}
  const held: Partial<Record<string | symbol, Method>> = {
    registerFulfillment: nothing,
    cancelFulfillment: nothing,
    registerShipment: unlessWritten("shipped_quantity", "registerShipment"),
    registerDelivery: unlessWritten("delivered_quantity", "registerDelivery"),
    // Takes the order's last change back, which is another's when the workflow made none.
    revertLastVersion: async (orderId: string, context?: Context) => {
      if (wrote) await orders.revertLastVersion(orderId, context)
    },
  }
  const scope = container.createScope()
  const inventory = container.resolve(Modules.INVENTORY)
  scope.register(Modules.ORDER, asValue(standIn(orders, (key) => held[key])))
  scope.register(
    Modules.INVENTORY,
    asValue(
      standIn(inventory, (key) => (/^(list|retrieve)/.test(String(key)) ? null : async () => []))
    )
  )
  return scope as MedusaContainer
}
