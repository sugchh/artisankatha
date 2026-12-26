import { z } from "zod"

import type { AddressLike } from "../address"
import { ORDER_STAGES, ORDER_STEPS, ORDER_STEP_STATES } from "../order"
import { PAYMENT_PROVIDERS } from "../payment"
import { DeliveryPromise } from "./days"
import { PaiseAmount } from "./paise"

// The order view: GET /store/customers/me/orders/:id answers it to the order's own customer, and
// the order's page renders it (ADR 0101). GET /store/order-links/:token answers the same view
// behind an order link's token (ADR 0145). It holds what the page shows: the order's number, its
// pieces, the address, how it was paid and, for cash on delivery, when the operator recorded the
// buyer's phone confirmation, the sums, the delivery promise frozen on the order, the timeline's
// steps, the parcel and the invoice once they exist, and each refund with the day it started. The
// backend answers the promise, the confirmation, the parcel and the invoice as nothing until the
// slices that make them.

const OrderViewItem = z.object({
  title: z.string(),
  /** The chosen option of a piece with more than one variant, "Size: Large"; null otherwise. */
  option: z.string().nullable(),
  /** The way back to the piece, while the catalogue still shows it. */
  handle: z.string().nullable(),
  quantity: z.number().int().positive(),
  unit_paise: PaiseAmount,
  total_paise: PaiseAmount,
  image: z.object({ url: z.string(), alt: z.string() }).nullable(),
  /** What is included, a sentence each: none until the order view reads the piece's facts (slices 28 to 32). */
  included: z.array(z.string()),
  /** Made after the order, so its packing is its making too. */
  made_to_order: z.boolean(),
  /** May come back for a change of mind within the return window. */
  returnable: z.boolean(),
})

// A step of the timeline: its state, the IST day it was done on once it is done, and the IST days
// it is expected between, from the promise: none for placed and the phone confirmation, nor
// without a promise.
const OrderViewStep = z.object({
  step: z.enum(ORDER_STEPS),
  state: z.enum(ORDER_STEP_STATES),
  done_on: z.iso.date().nullable(),
  expected: z.object({ from: z.iso.date(), to: z.iso.date() }).nullable(),
})

const OrderViewAddress = z.object({
  first_name: z.string(),
  last_name: z.string(),
  address_1: z.string(),
  address_2: z.string(),
  landmark: z.string().nullable(),
  city: z.string(),
  province: z.string(),
  postal_code: z.string(),
  phone: z.string(),
}) satisfies z.ZodType<AddressLike>

// The sums as rows that add up: subtotal less the discount plus delivery is the total, which is
// what the buyer was charged. A refund never lowers it: each is a line of its own. An order that was
// edited since has one amount more, there only while it is one (ADR 0194): what was paid for pieces
// taken out, or what isn't paid yet.
const OrderViewTotals = z.object({
  subtotal_paise: PaiseAmount,
  discount_paise: PaiseAmount,
  delivery_paise: PaiseAmount,
  total_paise: PaiseAmount,
  taken_out_paise: PaiseAmount.refine((paise) => paise > 0).optional(),
  unpaid_paise: PaiseAmount.refine((paise) => paise > 0).optional(),
})

// The delivery promise frozen on the order when it was paid, by the payment attempt (slice 58): the
// day it leaves by, and the days it should arrive between.
const FrozenPromise = z.object({
  ...DeliveryPromise.shape,
  computed_at: z.iso.datetime(),
})

// A refund: what the store sends back, and the IST day Medusa recorded it on the order's payment.
const OrderViewRefund = z.object({
  amount_paise: PaiseAmount.refine((paise) => paise > 0),
  started_on: z.iso.date(),
  /** The operator sent it by UPI, though the order was paid online: the part that was marked as paid. */
  by_upi: z.literal(true).optional(),
})

// The parcel, from the moment the shipment is booked (ADR 0141): its AWB, the courier's tracking
// page, and the courier's last status, null before the first scan (ADR 0143). None once it comes back.
const OrderViewParcel = z.object({
  awb: z.string().min(1),
  // The page links to it, so only a web address: z.url() also takes javascript: and data:.
  tracking_url: z.httpUrl(),
  last_status: z.object({ label: z.string().min(1), at: z.iso.datetime() }).nullable(),
})

// The invoice, once issued (ADR 0140): its number and time, and whether it stands or was
// cancelled with the order in its own IST month (ADR 0144).
const OrderViewInvoice = z.object({
  number: z.string().min(1),
  issued_at: z.iso.datetime(),
  status: z.enum(["issued", "cancelled"]),
})

export const OrderViewResponse = z.object({
  display_id: z.number().int().positive(),
  placed_at: z.iso.datetime(),
  email: z.string(),
  stage: z.enum(ORDER_STAGES),
  payment_method: z.enum(PAYMENT_PROVIDERS),
  /** When the operator recorded the buyer's phone confirmation of a cash order; null before it. */
  cod_confirmed_at: z.iso.datetime().nullable(),
  items: z.array(OrderViewItem).min(1),
  address: OrderViewAddress,
  totals: OrderViewTotals,
  promise: FrozenPromise.nullable(),
  /** The timeline's steps in order: four for an order paid online, five for cash on delivery. */
  steps: z.array(OrderViewStep).min(4),
  parcel: OrderViewParcel.nullable(),
  invoice: OrderViewInvoice.nullable(),
  /** Each refund of the order, the oldest first. */
  refunds: z.array(OrderViewRefund),
  /**
   * What a cancelled order took and hasn't given back yet, which its refunds leave out, or an order paid
   * online whose parcel comes back or is back (ADR 0206). Absent when nothing is owed (ADR 0191).
   */
  refund_owed_paise: PaiseAmount.refine((paise) => paise > 0).optional(),
  /**
   * What had gone back before the order was cancelled (ADR 0205), of `refunds` but for those by UPI of an
   * order paid online and for one that the bank had failed. Absent when nothing had, and for an order that
   * was cancelled before this was kept.
   */
  refund_earlier_paise: PaiseAmount.refine((paise) => paise > 0).optional(),
  /**
   * What the operator still sends back by UPI of a cancelled order, since it had been marked as paid
   * (ADR 0191): its refunds and `refund_owed_paise` leave it out. Nought for an order paid online of
   * which such a part has gone. Absent for an order without one.
   */
  refund_by_upi_paise: PaiseAmount.optional(),
  /**
   * Where the order's confirmation is when it hasn't gone: still to come, or never. Absent for one that
   * went, and while the order is so new that it is on its way (ADR 0193).
   */
  confirmation: z.enum(["soon", "none"]).optional(),
})

export type OrderViewDTO = z.infer<typeof OrderViewResponse>
export type OrderViewItemDTO = z.infer<typeof OrderViewItem>
export type OrderViewStepDTO = z.infer<typeof OrderViewStep>
