import { describe, expect, it } from "vitest"

import {
  OrderDocumentKind,
  OrderDocumentQuery,
  OrderOperationsResponse,
  RefundDismissedResponse,
  RefundSentAgainResponse,
  SHIPMENT_STAGES,
  ShipmentBody,
} from "./order-operations"

describe("OrderDocumentKind", () => {
  it("names an order's invoice and its credit notes, and nothing else, such as the courier's label", () => {
    expect(OrderDocumentKind.options).toEqual(["invoice", "credit_note"])
    expect(OrderDocumentKind.safeParse("label").success).toBe(false)
  })
})

describe("OrderDocumentQuery", () => {
  it("names one of an order's documents by its number, trimmed, or none for the latest", () => {
    expect(OrderDocumentQuery.parse({ number: " AKCN/26-27/00007 " })).toEqual({
      number: "AKCN/26-27/00007",
    })
    expect(OrderDocumentQuery.parse({})).toEqual({})
    expect(OrderDocumentQuery.safeParse({ number: "" }).success).toBe(false)
    expect(OrderDocumentQuery.safeParse({ number: ["a", "b"] }).success).toBe(false)
  })
})

const parcel = { weight_g: 450, length_cm: 32, width_cm: 22, height_cm: 6 }

describe("ShipmentBody", () => {
  it("takes the packed parcel in whole grams and centimetres, and nothing else is required", () => {
    expect(ShipmentBody.parse({ parcel })).toEqual({ parcel })
  })

  it("refuses a parcel side or weight Shiprocket would refuse: zero, fractional or missing", () => {
    for (const broken of [
      { ...parcel, weight_g: 0 },
      { ...parcel, length_cm: 0 },
      { ...parcel, height_cm: 2.5 },
      { weight_g: 450, length_cm: 32, width_cm: 22 },
    ]) {
      expect(ShipmentBody.safeParse({ parcel: broken }).success).toBe(false)
    }
  })

  it("takes a 12-digit e-way bill number, trimmed, and refuses any other shape", () => {
    expect(ShipmentBody.parse({ parcel, ewaybill_no: " 331009876543 " }).ewaybill_no).toBe(
      "331009876543"
    )
    for (const ewaybill_no of ["33100987654", "3310098765431", "K92373490", ""]) {
      expect(ShipmentBody.safeParse({ parcel, ewaybill_no }).success).toBe(false)
    }
  })

  it("carries the operator's Confirmed by phone tick as a boolean", () => {
    expect(ShipmentBody.parse({ parcel, cod_confirmed: true }).cod_confirmed).toBe(true)
    expect(ShipmentBody.safeParse({ parcel, cod_confirmed: "yes" }).success).toBe(false)
  })
})

describe("OrderOperationsResponse", () => {
  const answer = {
    display_id: 1042,
    payment: {
      method: "razorpay",
      attempt_id: "pa_1",
      razorpay_payment_id: "pay_1",
      refunds: [{ amount_paise: 49900, status: "processed", utr_or_arn: "ARN123" }],
    },
    promise: null,
    cod_confirmed_at: null,
    cod_confirmation_required: false,
    invoice: { number: "AK/26-27/000001", issued_at: "2026-10-06T06:00:00.000Z", status: "issued" },
    credit_notes: [
      {
        number: "AKCN/26-27/00001",
        issued_at: "2026-10-20T06:00:00.000Z",
        reason: "rto",
        total_paise: 159800,
      },
    ],
    shipment: {
      stage: "label_ready",
      reference: "AK-1042",
      awb: "700000000001",
      ewaybill_no: null,
      last_error: null,
      last_status: null,
    },
    fulfilment: {
      awb: "700000000001",
      tracking_url: "https://shiprocket.co/tracking/700000000001",
      label_url: "https://labels.example/1.pdf",
      shipped_at: null,
      delivered_at: null,
    },
    action: null,
    parcel: { weight_g: 450, length_cm: 32, width_cm: 22, height_cm: null },
    ewaybill_required: false,
  }

  it("parses what the widget reads, with a parcel side the variants do not state left empty", () => {
    expect(OrderOperationsResponse.parse({ ...answer, cancelled_at: null })).toEqual({
      ...answer,
      cancelled_at: null,
    })
  })

  it("carries when a cancelled order was cancelled, and refuses an answer that leaves it out", () => {
    const cancelled = { ...answer, cancelled_at: "2026-10-31T06:00:00.000Z" }
    expect(OrderOperationsResponse.parse(cancelled)).toEqual(cancelled)
    expect(OrderOperationsResponse.safeParse(answer).success).toBe(false)
  })

  it("has what a cancelled order has still to refund and whether the store tries that again, or leaves it out", () => {
    const still_to_refund = { amount_paise: 165_000, tries_again: true }
    const owes = { ...answer, cancelled_at: "2026-10-31T06:00:00.000Z", still_to_refund }
    expect(OrderOperationsResponse.parse(owes)).toEqual(owes)
    const broken = { ...owes, still_to_refund: { amount_paise: 165_000 } }
    expect(OrderOperationsResponse.safeParse(broken).success).toBe(false)
  })

  it("has the refunds that wait for the operator's press, or leaves them out", () => {
    const failed_refunds = [
      { id: "ref_1", amount_paise: 165_000 },
      { id: "ref_2", amount_paise: 50_000, beside_paise: 70_000 },
    ]
    const failed = { ...answer, cancelled_at: null, failed_refunds }
    expect(OrderOperationsResponse.parse(failed)).toEqual(failed)
    const broken = { ...failed, failed_refunds: [{ id: "ref_1", amount_paise: 1650.5 }] }
    expect(OrderOperationsResponse.safeParse(broken).success).toBe(false)
  })

  it("has when the operator dismissed a refund that waits for their press", () => {
    const dismissed_at = "2026-12-26T06:00:00.000Z"
    const failed_refunds = [{ id: "ref_1", amount_paise: 165_000, dismissed_at }]
    const dismissed = { ...answer, cancelled_at: null, failed_refunds }
    expect(OrderOperationsResponse.parse(dismissed)).toEqual(dismissed)
  })

  it("has the refunds that never reached Razorpay, or leaves them out", () => {
    const asked_at = "2026-12-26T06:00:00.000Z"
    const unsent_refunds = [
      { id: "ref_1", amount_paise: 165_000, asked_at },
      { id: "ref_2", amount_paise: 50_000, asked_at, beside_paise: [70_000, 10_000] },
    ]
    const unsent = { ...answer, cancelled_at: null, unsent_refunds }
    expect(OrderOperationsResponse.parse(unsent)).toEqual(unsent)
    const broken = { ...unsent, unsent_refunds: [{ id: "ref_1", amount_paise: 165_000 }] }
    expect(OrderOperationsResponse.safeParse(broken).success).toBe(false)
  })

  it("names the stages before the fulfilment exists, pickup among them, and the two courier outcomes", () => {
    expect(SHIPMENT_STAGES).toEqual([
      "draft",
      "order_created",
      "awb_assigned",
      "pickup_requested",
      "label_ready",
      "rto",
      "cancelled",
    ])
  })
})

describe("RefundSentAgainResponse", () => {
  it("has what was sent, in whole paise", () => {
    expect(RefundSentAgainResponse.parse({ amount_paise: 50_000 })).toEqual({
      amount_paise: 50_000,
    })
    expect(RefundSentAgainResponse.safeParse({ amount_paise: 500.5 }).success).toBe(false)
  })
})

describe("RefundDismissedResponse", () => {
  it("names the refund that was dismissed", () => {
    expect(RefundDismissedResponse.parse({ id: "ref_1" })).toEqual({ id: "ref_1" })
    expect(RefundDismissedResponse.safeParse({}).success).toBe(false)
  })
})
