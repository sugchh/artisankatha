import { SHIPMENT_STAGES, type OrderOperationsDTO, type Paise } from "@artisankatha/shared"

import {
  EWAY_BILL_THRESHOLD,
  STAGE_LABELS,
  cameBackLineOf,
  cancelledLineOf,
  creditNoteLineOf,
  documentHref,
  failedRefundLineOf,
  orderStateOf,
  receiveReturnPath,
  shipmentBodyOf,
  shipmentFormChanged,
  shipmentFormOf,
  stillToRefundLineOf,
  unsentRefundLineOf,
  whenOf,
} from "../order-operations"

// The old store's test, and cases of the store's own: closing a dialog the operator changed asks
// first, as Admin's other forms do (ADR 0113, ADR 0141), and a credit note's line and each
// document's download, which the old store wrote in its widget (ADR 0144). The dialog shows each
// problem under its own field, as the facts form does, so the two cases that name problems name
// them by field.

const dto = (overrides: Partial<OrderOperationsDTO> = {}): OrderOperationsDTO => ({
  display_id: 1042,
  cancelled_at: null,
  payment: { method: "cod", attempt_id: "pa_1", razorpay_payment_id: null, refunds: [] },
  promise: null,
  cod_confirmed_at: null,
  cod_confirmation_required: true,
  invoice: null,
  credit_notes: [],
  shipment: null,
  fulfilment: null,
  action: "create",
  parcel: { weight_g: 400, length_cm: 30, width_cm: 20, height_cm: null },
  ewaybill_required: false,
  ...overrides,
})

describe("the Order operations widget's words", () => {
  it("name every shipment stage", () => {
    expect(Object.keys(STAGE_LABELS)).toEqual([...SHIPMENT_STAGES])
  })

  it("write the e-way bill threshold from the shared rule", () => {
    expect(EWAY_BILL_THRESHOLD).toBe("₹50,000")
  })

  it("write an instant in IST", () => {
    expect(whenOf("2026-10-06T06:00:00.000Z")).toBe("6\u00A0October 2026, 11:30")
  })

  it("say a cancelled order has nothing to ship, on the day in IST it was cancelled", () => {
    expect(cancelledLineOf(dto({ cancelled_at: "2026-10-31T06:00:00.000Z" }))).toBe(
      "This order was cancelled on 31\u00A0October, so there's nothing to ship."
    )
    // 00:30 on 1 November in India.
    expect(cancelledLineOf(dto({ cancelled_at: "2026-10-31T19:00:00.000Z" }))).toBe(
      "This order was cancelled on 1\u00A0November, so there's nothing to ship."
    )
  })

  it("say nothing of a cancellation for an order that stands", () => {
    expect(cancelledLineOf(dto())).toBeNull()
  })

  it("say what to do about a parcel that came back, and nothing once it is received", () => {
    const cameBack = (pieces: number, method: "cod" | "razorpay", refunded?: Paise) => {
      const refunds = refunded ? [{ amount_paise: refunded, by_upi: false }] : []
      const payment = { ...dto().payment, method, refunds: refunds as never }
      return cameBackLineOf(dto({ came_back: { pieces }, payment, action: null }))
    }
    expect(cameBack(1, "cod")).toBe(
      "The courier brought this parcel back to the warehouse. Receive its piece."
    )
    expect(cameBack(3, "razorpay")).toBe(
      "The courier brought this parcel back to the warehouse. Receive its 3 pieces, then refund the shopper."
    )
    expect(cameBack(1, "razorpay", 10_000 as Paise)).toBe(
      "The courier brought this parcel back to the warehouse. Receive its piece, then refund what the shopper hasn't had back."
    )
    expect(cameBackLineOf(dto())).toBeNull()
  })

  it("say what a cancelled order has still to refund, and to press Refund once the store has stopped trying", () => {
    const owes = { amount_paise: 165_000 as Paise, tries_again: true }
    expect(stillToRefundLineOf(owes)).toBe(
      "₹1,650 still to refund. The store tries again by itself."
    )
    expect(stillToRefundLineOf({ ...owes, tries_again: false })).toBe(
      "₹1,650 still to refund. The store has stopped trying. Press Refund."
    )
  })

  it("say what is still to go of a refund that Razorpay failed, and what may have been for it already", () => {
    const failed = { id: "ref_1", amount_paise: 165_000 as Paise }
    expect(failedRefundLineOf(failed)).toBe(
      "Razorpay took a refund and failed it afterwards, so ₹1,650 is still to go to the shopper. The store doesn't send it by itself."
    )
    expect(failedRefundLineOf({ ...failed, beside_paise: 170_000 as Paise })).toBe(
      "Razorpay took a refund and failed it afterwards, so ₹1,650 is still to go to the shopper. The store doesn't send it by itself. ₹1,700 went back from Razorpay's dashboard as well, which may have been for it too, so send it again only if the ₹1,650 is still to go."
    )
  })

  it("say when the operator dismissed the daily report of one", () => {
    const failed = { id: "ref_1", amount_paise: 165_000 as Paise }
    // 26 December in India already.
    const dismissed_at = "2026-12-25T18:30:00.000Z"
    expect(failedRefundLineOf({ ...failed, dismissed_at })).toBe(
      `${failedRefundLineOf(failed)} Its daily report was dismissed on 26\u00A0December.`
    )
  })

  it("say which refund never reached Razorpay, and what may have been for it already", () => {
    const unsent = {
      ...{ id: "ref_1", amount_paise: 165_000 as Paise },
      asked_at: "2026-12-26T06:00:00.000Z",
    }
    expect(unsentRefundLineOf(unsent)).toBe(
      "The ₹1,650 refund pressed in Admin on 26\u00A0December 2026, 11:30, never reached Razorpay, so nothing went. Press Refund again if it is still to go."
    )
    const beside_paise = [170_000, 10_000] as Paise[]
    expect(unsentRefundLineOf({ ...unsent, beside_paise })).toBe(
      "The ₹1,650 refund pressed in Admin on 26\u00A0December 2026, 11:30, never reached Razorpay. ₹1,700 and ₹100 went back from Razorpay's dashboard since, which may have been for it too, so press Refund for the ₹1,650 only if it is still to go as well."
    )
  })

  it("say why a credit note was issued in words, never RTO, and what it takes back with its paise, as its PDF does", () => {
    const note = {
      number: "AKCN/26-27/00001",
      issued_at: "2026-10-20T06:00:00.000Z",
      reason: "rto",
      total_paise: 141_063 as Paise,
    } as const
    expect(creditNoteLineOf(note)).toBe("Return to origin, ₹1,410.63")
    expect(
      creditNoteLineOf({ ...note, reason: "cancellation", total_paise: 159_800 as Paise })
    ).toBe("Order cancelled, ₹1,598.00")
  })

  it("download the invoice from the document route, and a credit note by its number", () => {
    expect(documentHref("order_1", { kind: "invoice" })).toBe(
      "/admin/orders/order_1/documents/invoice"
    )
    expect(documentHref("order_1", { kind: "credit_note", number: "AKCN/26-27/00001" })).toBe(
      "/admin/orders/order_1/documents/credit_note?number=AKCN%2F26-27%2F00001"
    )
  })
})

describe("the Create shipment form", () => {
  it("opens with the parcel summed from the variants, a measure no variant states left blank", () => {
    expect(shipmentFormOf(dto())).toEqual({
      parcel: { weight_g: "400", length_cm: "30", width_cm: "20", height_cm: "" },
      ewaybill_no: "",
      cod_confirmed: false,
    })
  })

  it("asks a cash-on-delivery order not yet confirmed for Confirmed by phone, and posts it once ticked", () => {
    const form = {
      ...shipmentFormOf(dto()),
      parcel: { ...shipmentFormOf(dto()).parcel, height_cm: "5" },
    }
    expect(shipmentBodyOf(form, dto())).toEqual({
      ok: false,
      problems: {
        cod_confirmed: "Confirm the order with the buyer by phone, then tick Confirmed by phone",
      },
    })
    expect(shipmentBodyOf({ ...form, cod_confirmed: true }, dto())).toEqual({
      ok: true,
      body: {
        parcel: { weight_g: 400, length_cm: 30, width_cm: 20, height_cm: 5 },
        cod_confirmed: true,
      },
    })
  })

  it("posts a prepaid or already confirmed order without the tick, and the e-way bill number when entered", () => {
    const confirmed = dto({
      cod_confirmed_at: "2026-10-06T06:00:00.000Z",
      cod_confirmation_required: false,
    })
    const form = {
      parcel: { weight_g: "400", length_cm: "30", width_cm: "20", height_cm: "5" },
      ewaybill_no: " 331009876543 ",
      cod_confirmed: false,
    }
    expect(shipmentBodyOf(form, confirmed)).toEqual({
      ok: true,
      body: {
        parcel: { weight_g: 400, length_cm: 30, width_cm: 20, height_cm: 5 },
        ewaybill_no: "331009876543",
      },
    })
  })

  it("names each measure that is blank or not a whole number, and a short e-way bill number", () => {
    const result = shipmentBodyOf(
      {
        parcel: { weight_g: "0.5", length_cm: "", width_cm: "20", height_cm: "5" },
        ewaybill_no: "3310098765",
        cod_confirmed: false,
      },
      dto({
        payment: {
          method: "razorpay",
          attempt_id: null,
          razorpay_payment_id: "pay_1",
          refunds: [],
        },
        cod_confirmation_required: false,
      })
    )
    expect(result).toEqual({
      ok: false,
      problems: {
        weight_g: "Weight (g) must be a whole number of at least 1",
        length_cm: "Length (cm) must be a whole number of at least 1",
        ewaybill_no: "The e-way bill number has 12 digits",
      },
    })
  })
})

describe("closing the Create shipment dialog", () => {
  it("asks first once a field or the tick differs from how the dialog opened, and not before", () => {
    const opened = dto({
      shipment: {
        stage: "draft",
        reference: "AK-1042",
        awb: null,
        ewaybill_no: "331009876543",
        last_error: null,
        last_status: null,
      },
    })
    const form = shipmentFormOf(opened)
    expect(shipmentFormChanged(form, opened)).toBe(false)
    expect(
      shipmentFormChanged({ ...form, parcel: { ...form.parcel, height_cm: "5" } }, opened)
    ).toBe(true)
    expect(shipmentFormChanged({ ...form, ewaybill_no: "" }, opened)).toBe(true)
    expect(shipmentFormChanged({ ...form, cod_confirmed: true }, opened)).toBe(true)
  })
})

describe("what the widget reads again on", () => {
  // An order as Medusa's order page loads it (its DEFAULT_FIELDS): the
  // status and cancel day, every fulfilment and every refund, and never
  // the order's updated_at.
  const fulfilment = {
    id: "ful_1",
    created_at: "2026-10-06T06:00:00.000Z",
    updated_at: "2026-10-06T06:00:00.000Z",
    packed_at: "2026-10-06T06:00:00.000Z",
    shipped_at: null,
    delivered_at: null,
    canceled_at: null,
  }
  const loaded = {
    id: "order_1",
    status: "pending",
    canceled_at: null,
    email: "asha@example.com",
    fulfillments: [fulfilment],
    payment_collections: [{ id: "paycol_1", payments: [{ id: "pay_1", refunds: [] }] }],
  }
  const at = "2026-10-07T09:00:00.000Z"

  it("changes when the operator cancels a fulfilment on the page", () => {
    expect(
      orderStateOf({ ...loaded, fulfillments: [{ ...fulfilment, canceled_at: at }] })
    ).not.toEqual(orderStateOf(loaded))
  })

  it("changes when the operator marks a fulfilment as delivered, or Medusa records it shipped", () => {
    expect(
      orderStateOf({ ...loaded, fulfillments: [{ ...fulfilment, delivered_at: at }] })
    ).not.toEqual(orderStateOf(loaded))
    expect(
      orderStateOf({ ...loaded, fulfillments: [{ ...fulfilment, shipped_at: at }] })
    ).not.toEqual(orderStateOf(loaded))
  })

  it("changes when the operator cancels the order", () => {
    expect(orderStateOf({ ...loaded, status: "canceled", canceled_at: at })).not.toEqual(
      orderStateOf(loaded)
    )
  })

  it("changes when a fulfilment is created, and when a refund is made on the order's payment", () => {
    expect(
      orderStateOf({ ...loaded, fulfillments: [fulfilment, { ...fulfilment, id: "ful_2" }] })
    ).not.toEqual(orderStateOf(loaded))
    const refunded = {
      ...loaded,
      payment_collections: [
        { id: "paycol_1", payments: [{ id: "pay_1", refunds: [{ id: "ref_1", amount: 500 }] }] },
      ],
    }
    expect(orderStateOf(refunded)).not.toEqual(orderStateOf(loaded))
  })

  it("changes when a return is opened for its pieces, and when they are received, whole or damaged", () => {
    const withPieces = (detail: object) => ({ ...loaded, items: [{ detail }] })
    const states = [
      {},
      { return_requested_quantity: 1 },
      { return_received_quantity: 1 },
      { return_dismissed_quantity: 1 },
    ].map((detail) => JSON.stringify(orderStateOf(withPieces(detail))))
    expect(new Set(states).size).toBe(4)
  })

  it("stays the same when nothing the widget shows has changed, the dates read as text or as dates", () => {
    const edited = {
      ...loaded,
      email: "asha.sen@example.com",
      fulfillments: [{ ...fulfilment, updated_at: at }],
    }
    expect(orderStateOf(edited)).toEqual(orderStateOf(loaded))
    const cancelled = { ...loaded, status: "canceled", canceled_at: at }
    expect(orderStateOf({ ...cancelled, canceled_at: new Date(at) })).toEqual(
      orderStateOf(cancelled)
    )
  })

  it("reads an order loaded without its fulfilments or payments", () => {
    expect(orderStateOf({ status: "pending" })).toEqual(
      orderStateOf({ status: "pending", fulfillments: [], payment_collections: [] })
    )
  })
})

describe("the page that receives a return", () => {
  it("is the order's own, wherever Admin is served and whatever drawer is open", () => {
    const page = "/app/orders/order_1/returns/return_1/receive"
    expect(receiveReturnPath("/app/orders/order_1", "order_1", "return_1")).toBe(page)
    expect(receiveReturnPath("/app/orders/order_1/", "order_1", "return_1")).toBe(page)
    expect(receiveReturnPath("/app/orders/order_1/refund", "order_1", "return_1")).toBe(page)
  })
})
