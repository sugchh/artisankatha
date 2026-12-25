import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import type { ShipmentRow } from "../modules/logistics/service"
import { courierStatusFamily, type CourierEvent } from "../modules/logistics/tracking"
import {
  afterFailure,
  isDue,
  isSameScan,
  waitingScans,
  withScan,
  type WaitingScan,
} from "../modules/logistics/waiting-scans"
import { applyTrackingEventWorkflow } from "../workflows/logistics/apply-tracking-event"
import { now } from "./clock"
import { goOnWithParcel } from "./courier-booking"
import { causeOf } from "./errors"
import type { FollowUpTry } from "./finish-follow-ups"
import { isUnderWay, runUnderLock } from "./locks"
import {
  awbOfScan,
  shipmentByOrder,
  tellOfAnotherAwb,
  tellOfOwnParcel,
  type NoShipment,
} from "./new-awb"
import { isEmptyReceive, openChanges } from "./open-changes"
import { underParcelLock } from "./parcel-marks"
import { reportFailure } from "./report"

// The courier's scans of the store's parcels (ADR 0143). Shiprocket tells of a scan once, whatever the
// store answers, so each is kept on its shipment first and let go once it is taken (ADR 0192). While the
// database is away the store tries that again for half a minute, and says so when it couldn't. One that
// can't be taken stays: the operator has a change of the order open, beside which Medusa writes neither
// a parcel's leaving nor its arrival, or the database, or Shiprocket's tracking, doesn't answer, or the
// backend died. The follow-up job takes it once it can. The operator is told of each once, as
// `courier_event_failed`, and once more when the store gives it up. What a scan is whose AWB no shipment
// has, lib/new-awb.ts says.

const logistics = (container: MedusaContainer) =>
  container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
const loggerOf = (container: MedusaContainer) => container.resolve(ContainerRegistrationKeys.LOGGER)

/**
 * How long the store waits before each further try to keep a scan, in ms: 35 seconds in all, longer than
 * Postgres is away for when it is restarted. Shiprocket hangs up after 5, and reads no answer.
 */
const KEEP_AGAIN_MS = [500, 1_500, 3_000, 5_000, 10_000, 15_000]

/** Takes a scan that Shiprocket told of just now, after those of the same parcel that wait. */
export async function takeScan(
  container: MedusaContainer,
  event: CourierEvent,
  waits: readonly number[] = KEEP_AGAIN_MS
): Promise<void> {
  const kept = await keep(container, event, waits)
  if (typeof kept === "string") {
    loggerOf(container).info(`courier event ${kept} awb=${event.awb}`)
    if (kept === "unknown_awb") await tellOfOwnParcel(container, event)
    return
  }
  for (const one of kept.scans) await tryScan(container, kept.row, one)
}

/**
 * Keeps a scan on its shipment, which its AWB names, or else its order at Shiprocket, for a parcel that
 * another courier took (ADR 0207). Any other is kept nowhere, and the answer says why.
 */
async function keep(
  container: MedusaContainer,
  { awb, label, timestamp, order }: CourierEvent,
  [wait, ...later]: readonly number[],
  received = now().toISOString()
): Promise<{ row: ShipmentRow; scans: WaitingScan[] } | NoShipment> {
  try {
    const [own] = await logistics(container).listShipments({ awb })
    const row = own ?? (await shipmentByOrder(container, awb, order))
    if (typeof row === "string") return row
    const scan = { label, timestamp, received, ...(own ? {} : { awb }) }
    return { row, scans: await change(container, row, (kept) => withScan(kept, scan)) }
  } catch (cause) {
    if (wait === undefined) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `The store couldn't keep this scan, and Shiprocket tells of it once, so nothing takes it later. Look at the parcel in Shiprocket, and press Mark as shipped or Mark as delivered on its order. ${causeOf(cause)}`
      )
    }
    await new Promise((resolve) => setTimeout(resolve, wait))
    return keep(container, { awb, label, timestamp, order }, later, received)
  }
}

/** The follow-up job's part: takes every scan that waits and whose turn it is. What it took up. */
export async function takeWaitingScans(
  container: MedusaContainer,
  at: Date,
  until: number
): Promise<FollowUpTry[]> {
  const tries: FollowUpTry[] = []
  const waiting = { scans_waiting: { $ne: null } } as object
  for (const row of await logistics(container).listShipments(waiting)) {
    const due = waitingScans(row.scans_waiting).filter((scan) => isDue(scan, at))
    if (due.length === 0 || (await waitsForChange(container, row.order_id))) continue
    for (const scan of due) {
      if (now().getTime() - at.getTime() > until) return tries
      const outcome = await tryScan(container, row, scan)
      tries.push({ key: `scan:${scan.awb ?? row.awb}:${scan.label}`, outcome })
    }
  }
  return tries
}

/** Whether an order has a change open that its scans wait for: any but a receive with no piece in it. */
const waitsForChange = async (container: MedusaContainer, orderId: string): Promise<boolean> =>
  (await openChanges(container, orderId)).some((change) => !isEmptyReceive(change))

/** Takes a scan, and lets go of it, or keeps it for the job. */
async function tryScan(
  container: MedusaContainer,
  row: ShipmentRow,
  scan: WaitingScan
): Promise<FollowUpTry["outcome"]> {
  const logger = loggerOf(container)
  const awb = scan.awb ?? row.awb!
  const instead = (left: WaitingScan | null) =>
    change(container, row, (kept) =>
      kept.flatMap((one) => (isSameScan(one, scan) ? (left ?? []) : one))
    )
  try {
    const { label, timestamp, received } = scan
    const family = courierStatusFamily(label)
    const { parcel, result } = await underParcelLock(
      container,
      row.order_id,
      undefined,
      async () => {
        // Read again: another scan can have changed the parcel's AWB since this one was kept.
        const parcel = await awbOfScan(container, row.id, scan.awb)
        if (parcel.is !== "own") return { parcel, result: null }
        // The courier has the parcel, so whatever a run left halfway goes on forwards.
        const went = family !== null && family !== "cancelled"
        const scope = went ? await goOnWithParcel(container, row.order_id) : container
        const input = { awb: parcel.awb, label, timestamp, received }
        const { result } = await applyTrackingEventWorkflow(scope).run({ input })
        return { parcel, result }
      }
    )
    logger.info(`courier event ${result?.outcome ?? `${parcel.is}_awb`} awb=${awb}`)
    if (parcel.is === "another") {
      await tellOfAnotherAwb(container, row, { awb, label }, parcel.has)
    }
    if (result?.undelivered) {
      const why = "The courier brought the parcel back to the warehouse after it had said delivered"
      reportFailure(logger, "delivered_then_returned", { order_id: row.order_id, awb }, why)
    }
  } catch (cause) {
    if (isUnderWay(cause)) return "under_way"
    const left = afterFailure(scan, (cause as { code?: string }).code, now())
    await instead(left)
    const ids = { awb, courier_status: scan.label }
    if (!scan.told) reportFailure(logger, "courier_event_failed", ids, cause)
    else if (!left) {
      const why = `The store has tried to take this scan for 3 days, and gives it up. ${causeOf(cause)}`
      reportFailure(logger, "courier_event_failed", ids, cause, why)
    }
    return "failed"
  }
  await instead(null)
  return "done"
}

/**
 * Changes the scans that a shipment keeps, one run at a time, and answers them. Under a lock of its own,
 * which nothing holds but this read and write: the lock of the AWB is held for as long as a scan is
 * applied, and by a backend that died in it, and the next scan would be lost before it was kept.
 */
async function change(
  container: MedusaContainer,
  { id }: ShipmentRow,
  to: (kept: WaitingScan[]) => WaitingScan[]
): Promise<WaitingScan[]> {
  const run = await runUnderLock(
    container,
    `scans:${id}`,
    { timeout: 30, expire: 60 },
    async () => {
      const { scans_waiting } = await logistics(container).retrieveShipment(id)
      const scans = to(waitingScans(scans_waiting))
      await logistics(container).updateShipments({
        id,
        scans_waiting: (scans.length > 0 ? scans : null) as never,
      })
      return scans
    }
  )
  if (run.held) throw new Error(`the scans of a parcel are held by another run shipment=${id}`)
  return run.answer
}
