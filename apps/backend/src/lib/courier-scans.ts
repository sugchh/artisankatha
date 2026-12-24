import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import type { ShipmentRow } from "../modules/logistics/service"
import { courierStatusFamily, type CourierEvent } from "../modules/logistics/tracking"
import {
  afterFailure,
  isDue,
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
import { openChangeOf } from "./open-changes"
import { underParcelLock } from "./parcel-marks"
import { reportFailure } from "./report"

// The courier's scans of the store's parcels (ADR 0143). Shiprocket tells of a scan once, whatever the
// store answers, so each is kept on its shipment first and let go once it is taken (ADR 0171). One that
// can't be taken stays: the operator has a change of the order open, beside which Medusa writes neither
// a parcel's leaving nor its arrival, or the database, or Shiprocket's tracking, doesn't answer, or the
// backend died. The follow-up job takes it once it can. The operator is told of each once, as
// `courier_event_failed`, and once more when the store gives it up.

const logistics = (container: MedusaContainer) =>
  container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
const loggerOf = (container: MedusaContainer) => container.resolve(ContainerRegistrationKeys.LOGGER)

/** Takes a scan that Shiprocket told of just now, after those of the same parcel that wait. */
export async function takeScan(container: MedusaContainer, event: CourierEvent): Promise<void> {
  const { awb, label, timestamp } = event
  const [row] = await logistics(container).listShipments({ awb })
  if (!row) {
    // A parcel that the store never booked changes nothing.
    const { result } = await applyTrackingEventWorkflow(container).run({ input: event })
    loggerOf(container).info(`courier event ${result.outcome} awb=${awb}`)
    return
  }
  const scan = { label, timestamp, received: now().toISOString() }
  const scans = await change(container, row, (kept) => withScan(kept, scan))
  for (const one of scans) await tryScan(container, row, one)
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
    if (due.length === 0 || (await openChangeOf(container, row.order_id))) continue
    for (const scan of due) {
      if (now().getTime() - at.getTime() > until) return tries
      const outcome = await tryScan(container, row, scan)
      tries.push({ key: `scan:${row.awb}:${scan.label}`, outcome })
    }
  }
  return tries
}

/** Takes a scan, and lets go of it, or keeps it for the job. */
async function tryScan(
  container: MedusaContainer,
  row: ShipmentRow,
  scan: WaitingScan
): Promise<FollowUpTry["outcome"]> {
  const logger = loggerOf(container)
  const awb = row.awb!
  const instead = (left: WaitingScan | null) =>
    change(container, row, (kept) =>
      kept.flatMap((one) => (one.label === scan.label ? (left ?? []) : one))
    )
  try {
    const input = { awb, label: scan.label, timestamp: scan.timestamp, received: scan.received }
    const family = courierStatusFamily(scan.label)
    const { result } = await underParcelLock(container, row.order_id, undefined, async () => {
      // The courier has the parcel, so whatever a run left halfway goes on forwards.
      const went = family !== null && family !== "cancelled"
      const scope = went ? await goOnWithParcel(container, row.order_id) : container
      return applyTrackingEventWorkflow(scope).run({ input })
    })
    logger.info(`courier event ${result.outcome} awb=${awb}`)
    if (result.undelivered) {
      const why = "The courier brought the parcel back to the warehouse after it had said delivered"
      reportFailure(logger, "delivered_then_returned", { order_id: result.order_id, awb }, why)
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
  { id, awb }: ShipmentRow,
  to: (kept: WaitingScan[]) => WaitingScan[]
): Promise<WaitingScan[]> {
  const run = await runUnderLock(
    container,
    `scans:${awb}`,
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
  if (run.held) throw new Error(`the scans of a parcel are held by another run awb=${awb}`)
  return run.answer
}
