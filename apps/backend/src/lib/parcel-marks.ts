import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { orderShipmentLock } from "../modules/logistics/shipping"
import { isGivenUp } from "./lease"
import { isUnderWay, workUnderLock, type LockedRun } from "./locks"
import { underRefundLock } from "./order-refunds"

// What moves an order's parcel once it is booked (ADR 0192): the courier's scans, and Admin's Mark as
// shipped, Mark as delivered and cancel of a fulfilment, which are Medusa's routes. Medusa reads the
// order's lines and writes them anew for each, with nothing between two that read at once: a Mark as
// delivered pressed as the courier's Delivered came in wrote every line twice, and a cash order of
// ₹2,998 then came to ₹5,996. A refund writes them anew too. So one at a time moves an order's parcel,
// under the two locks that Create shipment and Cancel order hold, the parcel's and then the refunds',
// and the second reads what the first left.

/** How long one waits for another, and how long a dead one's lock lasts, in seconds. */
const TIMES = { timeout: 30, expire: 60 } as const

/** Moves an order's parcel while nothing else does, or throws when another has it in hand. */
export function underParcelLock<Answer>(
  container: MedusaContainer,
  orderId: string,
  run: LockedRun | undefined,
  job: () => Promise<Answer>
): Promise<Answer> {
  const lock = { key: orderShipmentLock(orderId).key, ...TIMES }
  const work = { name: "parcel", ids: { order_id: orderId } }
  return workUnderLock(container, lock, work, run, () =>
    underRefundLock(container, orderId, run, job)
  )
}

const WORDS = {
  busy: "The store is working on this order's parcel right now. Reload the page in a minute, and press again only if it's still needed.",
  givenUp:
    "The database or a service stopped answering in the middle of this, so it was given up. Reload the order, and press again only if it's still needed.",
} as const

/** Runs one of Admin's routes that move a parcel, or refuses the press in words. */
export async function markParcel(
  container: MedusaContainer,
  orderId: string,
  route: () => Promise<void>
): Promise<void> {
  await underParcelLock(container, orderId, undefined, route).catch((error: unknown) => {
    if (!isUnderWay(error) && !isGivenUp(error)) throw error
    const words = isUnderWay(error) ? WORDS.busy : WORDS.givenUp
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
  })
}

/** A label as Medusa keeps it on a fulfilment. */
export type ParcelLabel = Readonly<{
  tracking_number: string
  tracking_url: string
  label_url: string
}>

/** The rule that the shopper's page and email take a tracking page by. */
const isPage = (url: string) => z.httpUrl().safeParse(url).success
const isLink = (url: string) => z.url({ protocol: /^https?$/ }).safeParse(url).success

/**
 * The labels that Mark as shipped leaves on a fulfilment. Medusa puts what the form sends in place of
 * the ones there, and the form sends "#" for a link that nobody typed, or no label at all. The shopper's
 * page and email would then lose the parcel's tracking page, or refuse the order for a link that is
 * none. So the parcel keeps its own label, unless the form has a number of another parcel; and a link
 * that is no web address is left empty, which reads as none. The page and the email read the first label
 * alone, and the form sends a typed number before the parcel's own: so one with a page comes first.
 */
export function labelsShipped(
  sent: readonly ParcelLabel[],
  own: readonly ParcelLabel[]
): ParcelLabel[] {
  if (sent.length === 0) return [...own]
  const kept = sent.map((label) => {
    const same = own.find(({ tracking_number }) => tracking_number === label.tracking_number.trim())
    if (same && !isPage(label.tracking_url)) return same
    return {
      tracking_number: label.tracking_number.trim(),
      tracking_url: isPage(label.tracking_url) ? label.tracking_url : "",
      label_url: isLink(label.label_url) ? label.label_url : "",
    }
  })
  return [
    ...kept.filter(({ tracking_url }) => tracking_url),
    ...kept.filter(({ tracking_url }) => !tracking_url),
  ]
}

/** The labels of a fulfilment as they stand. */
export async function labelsOf(
  container: MedusaContainer,
  fulfillmentId: string
): Promise<ParcelLabel[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "fulfillment",
    fields: ["labels.tracking_number", "labels.tracking_url", "labels.label_url"],
    filters: { id: fulfillmentId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const [fulfilment] = data as unknown as { labels?: (Partial<ParcelLabel> | null)[] | null }[]
  return (fulfilment?.labels ?? []).flatMap((label) =>
    label
      ? [
          {
            tracking_number: label.tracking_number ?? "",
            tracking_url: label.tracking_url ?? "",
            label_url: label.label_url ?? "",
          },
        ]
      : []
  )
}
