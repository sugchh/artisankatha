import {
  paise,
  type OrderViewDTO,
  type OrderViewStepDTO,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"

// An order as the order view answers it (packages/shared/src/contracts/
// order-view.ts), for the tests of the order's words and of its pages: paid
// online, placed on Saturday 3 October, a stole and two baskets with a
// discount, the promise of dispatch by Monday 5 October and delivery
// between 7 and 11 October, so packing is the current step; the same order
// by cash on delivery before the phone confirmation and after it; and the
// same order once packed, on its way with the courier and delivered, as the
// order link's page follows it (ADR-176).

const orderStep = (
  step: OrderViewStepDTO["step"],
  state: OrderViewStepDTO["state"],
  doneOn: string | null,
  expected: OrderViewStepDTO["expected"] = null
): OrderViewStepDTO => ({ step, state, done_on: doneOn, expected })

const DISPATCH = { from: "2026-10-05", to: "2026-10-05" }
const WINDOW = { from: "2026-10-07", to: "2026-10-11" }

export const orderView = (over: Partial<OrderViewDTO> = {}): OrderViewDTO => ({
  display_id: 1042,
  placed_at: "2026-10-03T09:02:00.000Z",
  email: "asha@example.com",
  stage: "placed",
  payment_method: "razorpay",
  cod_confirmed_at: null,
  items: [
    {
      title: "Kantha stole, indigo",
      option: null,
      handle: "kantha-stole-indigo",
      quantity: 1,
      unit_paise: 320_000 as never,
      total_paise: 320_000 as never,
      image: { url: "https://media.example/stole.webp", alt: "The stole spread out" },
      included: ["One stole. Blouse piece not included."],
      made_to_order: false,
      returnable: true,
    },
    {
      title: "Sabai basket with lid",
      option: "Size: Large",
      handle: null,
      quantity: 2,
      unit_paise: 95_000 as never,
      total_paise: 190_000 as never,
      image: null,
      included: [],
      made_to_order: false,
      returnable: true,
    },
  ],
  address: {
    first_name: "Asha",
    last_name: "Sen",
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    landmark: "Opposite the lake",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    phone: "+919876543210",
  },
  totals: {
    subtotal_paise: 510_000 as never,
    discount_paise: 18_737 as never,
    delivery_paise: 0 as never,
    total_paise: 491_263 as never,
  },
  promise: {
    dispatch_by: "2026-10-05",
    window_start: "2026-10-07",
    window_end: "2026-10-11",
    computed_at: "2026-10-03T09:00:00.000Z",
  },
  steps: [
    orderStep("placed", "done", "2026-10-03"),
    orderStep("packed", "current", null, DISPATCH),
    orderStep("shipped", "upcoming", null, DISPATCH),
    orderStep("delivered", "upcoming", null, WINDOW),
  ],
  parcel: null,
  invoice: null,
  refunds: [],
  ...over,
})

const PARCEL = {
  awb: "123456789012",
  tracking_url: "https://shiprocket.co/tracking/123456789012",
  last_status: null,
}
const INVOICE = {
  number: "AK/26-27/000123",
  issued_at: "2026-10-05T04:30:00.000Z",
  status: "issued",
}

/** The order once the operator has pressed Create shipment, on Monday 5 October: packed, with the parcel booked and the invoice issued. */
export const packedOrderView = (over: Partial<OrderViewDTO> = {}): OrderViewDTO =>
  orderView({
    stage: "packed",
    steps: [
      orderStep("placed", "done", "2026-10-03"),
      orderStep("packed", "done", "2026-10-05"),
      orderStep("shipped", "current", null, DISPATCH),
      orderStep("delivered", "upcoming", null, WINDOW),
    ],
    parcel: PARCEL,
    invoice: INVOICE as OrderViewDTO["invoice"],
    ...over,
  })

/** The order once the courier has picked the parcel up, on Monday 5 October, and scanned it in transit the day after. */
export const shippedOrderView = (over: Partial<OrderViewDTO> = {}): OrderViewDTO =>
  packedOrderView({
    stage: "shipped",
    steps: [
      orderStep("placed", "done", "2026-10-03"),
      orderStep("packed", "done", "2026-10-05"),
      orderStep("shipped", "done", "2026-10-05"),
      orderStep("delivered", "current", null, WINDOW),
    ],
    parcel: { ...PARCEL, last_status: { label: "IN TRANSIT", at: "2026-10-06T03:10:00.000Z" } },
    ...over,
  })

/** The order once delivered, on Sunday 11 October. */
export const deliveredOrderView = (over: Partial<OrderViewDTO> = {}): OrderViewDTO =>
  shippedOrderView({
    stage: "delivered",
    steps: [
      orderStep("placed", "done", "2026-10-03"),
      orderStep("packed", "done", "2026-10-05"),
      orderStep("shipped", "done", "2026-10-05"),
      orderStep("delivered", "done", "2026-10-11"),
    ],
    parcel: { ...PARCEL, last_status: { label: "DELIVERED", at: "2026-10-11T09:15:00.000Z" } },
    ...over,
  })

/** The order once the courier couldn't deliver it: on its way back, all of ₹4,912.63 still to refund. */
export const returningOrderView = (over: Partial<OrderViewDTO> = {}): OrderViewDTO =>
  shippedOrderView({
    stage: "returning",
    parcel: null,
    refund_owed_paise: 491_263 as never,
    ...over,
  })

/**
 * The order by cash on delivery: the phone confirmation current until the
 * operator records it, then done on its day with packing current. The
 * instant given falls on the same day in India as in UTC.
 */
export const codOrderView = (confirmedAt: string | null): OrderViewDTO =>
  orderView({
    payment_method: "cod",
    cod_confirmed_at: confirmedAt,
    steps: [
      orderStep("placed", "done", "2026-10-03"),
      orderStep("confirmed", confirmedAt ? "done" : "current", confirmedAt?.slice(0, 10) ?? null),
      orderStep("packed", confirmedAt ? "current" : "upcoming", null, DISPATCH),
      orderStep("shipped", "upcoming", null, DISPATCH),
      orderStep("delivered", "upcoming", null, WINDOW),
    ],
  })

/**
 * A payment attempt as the backend answers it (packages/shared/src/contracts/payment-attempt.ts),
 * for the tests of the payment-confirming page: a ₹1,349 payment online for the bag cart_1, being
 * settled, with no order yet. Pass what a case needs to differ.
 */
export const attemptAnswer = (over: Partial<PaymentAttemptDTO> = {}): PaymentAttemptDTO => ({
  attempt_id: "pa_1",
  cart_id: "cart_1",
  provider: "razorpay",
  status: "settling",
  end_reason: null,
  expires_at: "2026-10-03T09:12:00.000Z",
  amount_paise: paise(134_900),
  late: false,
  razorpay: null,
  order: null,
  ...over,
})
