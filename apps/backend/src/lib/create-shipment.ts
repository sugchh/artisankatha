import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { orderShipmentLock } from "../modules/logistics/shipping"
import {
  prepareShipmentWorkflow,
  type PrepareShipmentInput,
} from "../workflows/logistics/prepare-shipment"
import { resumeParcel } from "./courier-booking"
import { causeOf } from "./errors"
import { isGivenUp } from "./lease"
import { isUnderWay, workUnderLock } from "./locks"
import { closeEmptyReceive } from "./open-changes"
import { finishRefunds, underRefundLock } from "./order-refunds"
import { tellOfOutgrownParcel } from "./parcel-outgrown"
import { settlePieces, withoutPieces } from "./parcel-pieces"
import { NOTES_TO_ISSUE, REFUNDS_TO_WRITE } from "./shipment-refusals"
import { correctEveryTaxDocument } from "./tax-corrections"

// A press of Create shipment or Resume shipment (ADR 0141), and everything it throws is what Admin
// shows. It holds two locks of the order for as long as it runs, in the order that lib/locks.ts has:
// its parcel's, so that one press runs at a time and none beside Cancel order, and its refunds', so
// that no money goes back while the courier is told what to collect, and no refund has a change of the
// order open when Medusa writes the fulfilment (ADR 0192).
//
// A press that finds money gone back that the order doesn't show books nothing, and has it written on the
// order as the follow-up job does (ADR 0191), once the refunds' lock is free for that. One whose invoice
// can't be replaced any more has the credit notes issued that are missing, and looks again.

/** How long a dead press's lock lasts. */
const DEAD_AFTER_S = 60

const WORDS = {
  booking:
    "Another press of Create shipment, or a cancellation, was under way for this order, so nothing was booked now. Reload the order, and press again if it's still needed.",
  refunding:
    "A refund of this order was under way, so nothing was booked now. Reload the order, and press again if the parcel should still go.",
  written: "The order shows it now. If the parcel should still go, press Create shipment again.",
  // The refunds' own report says what failed: the writing, or a refund that Razorpay had failed before.
  notSettled:
    "Something of this order's refunds couldn't be finished just now, and Sentry says what. Try again in a few minutes.",
  notCredited:
    "The credit note of a refund of this order couldn't be issued just now, so nothing was booked. Try again in a few minutes.",
  notWritten:
    "The courier's part is done, but the order couldn't be written just now. Reload it in a minute, and press Resume shipment if it's there.",
  givenUp:
    "The database or a service stopped answering in the middle of this, so it was given up. Reload the order, and press again if its parcel isn't booked: the store finds what the courier has of it already.",
} as const

const refused = (words: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, words)

/** Books the parcel under the lock of the order's refunds, and does what the plan says is missing. */
async function book(
  container: MedusaContainer,
  input: PrepareShipmentInput,
  isSecondLook = false
): Promise<void> {
  const { order_id } = input
  try {
    await underRefundLock(container, order_id, undefined, async () => {
      await closeEmptyReceive(container, order_id)
      await resumeParcel(container, order_id)
      await prepareShipmentWorkflow(withoutPieces(container)).run({ input })
      await writeSent(container, order_id)
    })
  } catch (error) {
    // A workflow rejects with a plain copy of its error, which keeps the code.
    const { code, message } = error as Readonly<{ code?: string; message: string }>
    if (code === REFUNDS_TO_WRITE) {
      const outcome = await finishRefunds(container, order_id).then(
        ({ inDoubt }) => (inDoubt ? WORDS.notSettled : WORDS.written),
        () => WORDS.notSettled
      )
      throw refused(`${message} ${outcome}`)
    }
    if (code !== NOTES_TO_ISSUE || isSecondLook) throw error
    await correctEveryTaxDocument(container, order_id).catch(() => {
      throw refused(WORDS.notCredited)
    })
    await book(container, input, true)
  }
}

/**
 * Writes on the order that its pieces went, and takes them off the shelf. The courier is booked by now,
 * so nothing is undone: a write whose answer was lost shows, and the second go does what is left.
 * Whatever stays undone is done by the next press, or by the courier's first scan.
 */
async function writeSent(container: MedusaContainer, orderId: string): Promise<void> {
  const write = () => settlePieces(container, orderId)
  await write()
    .catch(write)
    .catch((error: unknown) => {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.warn(`a parcel isn't written on its order order_id=${orderId}: ${causeOf(error)}`)
      throw refused(WORDS.notWritten)
    })
}

export async function pressCreateShipment(
  container: MedusaContainer,
  input: PrepareShipmentInput
): Promise<void> {
  const { order_id } = input
  const inWords = (words: string) => (error: unknown) => {
    if (isGivenUp(error)) throw refused(WORDS.givenUp)
    throw isUnderWay(error) ? refused(words) : error
  }
  const lock = { ...orderShipmentLock(order_id), expire: DEAD_AFTER_S }
  const work = { name: "shipment", ids: { order_id } }
  await workUnderLock(container, lock, work, undefined, () =>
    book(container, input).catch(inWords(WORDS.refunding))
  ).catch(inWords(WORDS.booking))
  // The parcel is booked, whatever comes of this: the operator can have corrected the address while the
  // courier was being booked for the old one.
  await tellOfOutgrownParcel(container, order_id).catch((error: unknown) => {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(
      `tellOfOutgrownParcel failed after a shipment order_id=${order_id}: ${causeOf(error)}`
    )
  })
}
