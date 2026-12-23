import { BUSINESS, type AddressLike, type Paise, type RateBp } from "@artisankatha/shared"

import type { InvoiceLine, TaxedLine } from "../../invoicing/snapshot"
import type { PrintableInvoice } from "../../invoicing/document"
import type { FoundOrder } from "../../shiprocket/client"
import {
  addressKey,
  anothersOrder,
  courierBookingRefusal,
  courierOrderOf,
  currentShipment,
  fulfilledOutside,
  fulfilmentFacts,
  isBookedFrom,
  isThisBooking,
  parcelPreset,
  shipmentReference,
} from "../shipping"

// The seams are pure: the parcel the dialog starts from, the adhoc order
// Shiprocket is sent, and which shipment row a press of Create shipment
// works on (04 D.4, F.3; ADR-131). The HTTP path and the
// fake are proved by integration-tests/http/shipment.spec.ts.

const paise = (value: number) => value as Paise
const bp = (value: number) => value as RateBp

describe("parcelPreset", () => {
  const measured = { weight: 400, length: 30, width: 20, height: 5 }

  it("stacks the pieces: their weights and heights add up, the parcel as long and wide as the largest", () => {
    expect(
      parcelPreset([
        { quantity: 2, variant: measured },
        { quantity: 1, variant: { weight: 150, length: 35, width: 25, height: 2 } },
      ])
    ).toEqual({ weight_g: 950, length_cm: 35, width_cm: 25, height_cm: 12 })
  })

  it("rounds a fractional measure up to the next whole gram or centimetre", () => {
    expect(
      parcelPreset([
        { quantity: 1, variant: { weight: 99.2, length: 10.1, width: 9, height: 0.4 } },
      ])
    ).toEqual({ weight_g: 100, length_cm: 11, width_cm: 9, height_cm: 1 })
  })

  it("leaves a measure empty when any piece does not state it, for the operator to enter", () => {
    expect(
      parcelPreset([
        { quantity: 1, variant: measured },
        { quantity: 1, variant: { weight: null, length: 30, width: null, height: 4 } },
        { quantity: 1, variant: null },
      ])
    ).toEqual({ weight_g: null, length_cm: null, width_cm: null, height_cm: null })
  })
})

describe("shipmentReference", () => {
  it("is AK-<display id> for an order's first shipment, then -2, -3 for each created again", () => {
    expect(shipmentReference(1042, 0)).toBe("AK-1042")
    expect(shipmentReference(1042, 1)).toBe("AK-1042-2")
    expect(shipmentReference(1042, 2)).toBe("AK-1042-3")
  })
})

describe("currentShipment", () => {
  const row = (id: string, more: Record<string, unknown> = {}) => ({
    id,
    stage: "draft" as const,
    fulfillment_id: null as string | null,
    awb: null as string | null,
    created_at: `2026-10-06T0${id}:00:00.000Z`,
    ...more,
  })
  const live = (id: string, awb: string | null = null) => ({ id, canceled_at: null, awb })
  const cancelled = (id: string, awb: string | null = null) => ({
    id,
    canceled_at: "2026-10-06T09:00:00.000Z",
    awb,
  })

  it("is the newest row still in its steps, with no fulfilment yet", () => {
    expect(currentShipment([row("1"), row("2")], [])).toEqual({
      row: row("2"),
      fulfillment_id: null,
      unrecorded: false,
      outcome: null,
    })
  })

  it("is shipped on the live fulfilment the row recorded", () => {
    const shipped = row("1", { stage: "label_ready", fulfillment_id: "ful_1", awb: "700000000001" })
    expect(currentShipment([shipped], [live("ful_1", "700000000001")])).toEqual({
      row: shipped,
      fulfillment_id: "ful_1",
      unrecorded: false,
      outcome: null,
    })
  })

  it("is shipped on a live fulfilment holding the row's AWB that the row never recorded", () => {
    const labelled = row("2", { stage: "label_ready", awb: "700000000001" })
    expect(currentShipment([labelled], [live("ful_9", "700000000001")])).toEqual({
      row: labelled,
      fulfillment_id: "ful_9",
      unrecorded: true,
      outcome: null,
    })
  })

  it("is over once the row's fulfilment was cancelled, by the operator or by a failed run's compensation, with its Shiprocket order", () => {
    const recorded = row("1", {
      stage: "label_ready",
      fulfillment_id: "ful_1",
      awb: "700000000001",
    })
    expect(currentShipment([recorded], [cancelled("ful_1", "700000000001")]).row).toBeNull()
    const unrecorded = row("1", { stage: "label_ready", awb: "700000000001" })
    expect(currentShipment([unrecorded], [cancelled("ful_1", "700000000001")])).toEqual({
      row: null,
      fulfillment_id: null,
      unrecorded: false,
      outcome: null,
    })
  })

  it("names the courier's outcome, and resumes nothing, once the courier cancelled or returned the newest row", () => {
    for (const stage of ["cancelled", "rto"] as const) {
      const ended = row("1", { stage })
      expect(currentShipment([ended], [])).toEqual({
        row: null,
        fulfillment_id: null,
        unrecorded: false,
        outcome: ended,
      })
    }
  })

  it("finds a live fulfilment no row owns, as one made in Admin before Create shipment, and none once a row owns it or it was cancelled", () => {
    expect(fulfilledOutside([], [live("ful_manual")])).toBe(true)
    expect(fulfilledOutside([], [cancelled("ful_manual")])).toBe(false)
    expect(fulfilledOutside([], [])).toBe(false)
    const shipped = row("1", { stage: "label_ready", fulfillment_id: "ful_1", awb: "700000000001" })
    expect(fulfilledOutside([shipped], [live("ful_1", "700000000001")])).toBe(false)
    const unrecorded = row("2", { stage: "label_ready", awb: "700000000002" })
    expect(fulfilledOutside([unrecorded], [live("ful_9", "700000000002")])).toBe(false)
    expect(fulfilledOutside([shipped], [live("ful_1", "700000000001"), live("ful_manual")])).toBe(
      true
    )
  })

  it("reads a fulfilment's AWB from the data the provider stored", () => {
    expect(
      fulfilmentFacts({
        id: "ful_1",
        canceled_at: null,
        data: { awb: "700000000001", id: "standard" },
      })
    ).toEqual({ id: "ful_1", canceled_at: null, awb: "700000000001" })
    expect(fulfilmentFacts({ id: "ful_2", data: null })).toEqual({
      id: "ful_2",
      canceled_at: null,
      awb: null,
    })
  })
})

describe("courierOrderOf", () => {
  const address: AddressLike = {
    first_name: "Asha",
    last_name: "Sen",
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    landmark: "Opposite the lake",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    phone: "+919876543210",
  }
  const line = (more: Partial<InvoiceLine>): InvoiceLine => ({
    item_id: "ordli_1",
    description: "Kantha saree",
    hsn: "5208",
    quantity: 1,
    line_total_paise: paise(249_900),
    taxable_paise: paise(238_000),
    rate_bp: bp(500),
    cgst_paise: paise(5_950),
    sgst_paise: paise(5_950),
    igst_paise: paise(0),
    included: [],
    sku: "KANTHA-SAR-001",
    generic_name: "Saree",
    net_quantity: "1 N",
    mrp_paise: paise(249_900),
    ...more,
  })
  const shipping: TaxedLine = {
    description: "Delivery",
    hsn: "5208",
    quantity: 1,
    line_total_paise: paise(9_900),
    taxable_paise: paise(9_429),
    rate_bp: bp(500),
    cgst_paise: paise(235),
    sgst_paise: paise(236),
    igst_paise: paise(0),
  }
  const input = {
    reference: "AK-1042",
    placed_at: "2026-10-06T06:00:00.000Z",
    email: "asha@example.com",
    address,
    payment_method: "cod" as const,
    invoice: { number: "AK/26-27/000007", lines: [line({})], shipping: null },
    parcel: { weight_g: 450, length_cm: 32, width_cm: 22, height_cm: 6 },
    ewaybill_no: null,
  }

  it("sends the delivery address as the billing one, the invoice's lines and number, and the parcel in kilograms", () => {
    expect(courierOrderOf(input)).toEqual({
      order_id: "AK-1042",
      order_date: "2026-10-06 11:30",
      pickup_location: BUSINESS.shiprocket_pickup_location,
      billing_customer_name: "Asha",
      billing_last_name: "Sen",
      billing_address: "12 Lake Road",
      billing_address_2: "Southern Avenue, Opposite the lake",
      billing_city: "Kolkata",
      billing_pincode: "700029",
      billing_state: "West Bengal",
      billing_country: "India",
      billing_email: "asha@example.com",
      billing_phone: "9876543210",
      shipping_is_billing: true,
      order_items: [
        {
          name: "Kantha saree",
          sku: "KANTHA-SAR-001",
          units: 1,
          selling_price: 2499,
          tax: 5,
          hsn: "5208",
        },
      ],
      payment_method: "COD",
      shipping_charges: 0,
      sub_total: 2499,
      length: 32,
      breadth: 22,
      height: 6,
      weight: 0.45,
      invoice_number: "AK/26-27/000007",
    })
  })

  it("prices each unit after its discount, charges delivery apart, and adds the e-way bill number once there is one", () => {
    const order = courierOrderOf({
      ...input,
      payment_method: "razorpay",
      invoice: {
        number: "AK/26-27/000008",
        lines: [
          line({ quantity: 3, line_total_paise: paise(100_000), sku: null }),
          line({
            description: "Dokra elephant",
            line_total_paise: paise(131_163),
            rate_bp: bp(1200),
          }),
        ],
        shipping,
      },
      ewaybill_no: "331009876543",
    })
    expect(order).toMatchObject({
      payment_method: "Prepaid",
      order_items: [
        // ₹1,000 over three: ₹333.33 each; no SKU on the line, so the reference stands in.
        { name: "Kantha saree", sku: "AK-1042-1", units: 3, selling_price: 333.33, tax: 5 },
        { name: "Dokra elephant", units: 1, selling_price: 1311.63, tax: 12 },
      ],
      shipping_charges: 99,
      sub_total: 2311.63,
      ewaybill_no: "331009876543",
    })
  })

  it("cuts a city past Shiprocket's 30 characters", () => {
    const order = courierOrderOf({
      ...input,
      address: { ...address, city: "Thiruvananthapuram Corporation Area" },
    })
    expect(order.billing_city).toBe("Thiruvananthapuram Corporation")
  })

  // The store's own cases (ADR 0171).
  describe("beside an order that Shiprocket holds under the same reference", () => {
    const sent = courierOrderOf({
      ...{ ...input, invoice: { ...input.invoice, shipping } },
    })
    const OURS = "order_01MAHH7VWVXSEEZB5QG4ZMARJJ"
    const ANOTHERS = "order_01MAHMZR5C64BA1K5G9TX1S9SN"
    const found: FoundOrder = {
      ...{ orderId: "9", shipmentId: "8", awb: null, pickupBooked: false },
      ...{ paymentMethod: "COD", total: 2598, pincode: "700029" },
      ...{ name: "Asha Sen", phone: "9876543210", placedAt: "2026-10-06 11:30" },
    }

    it("is that order when its way to pay, its total with the delivery, its PIN code and its buyer are this one's", () => {
      expect(isThisBooking(found, sent)).toBe(true)
      expect(isThisBooking({ ...found, awb: "321055706540" }, sent)).toBe(true)
      const written = { name: " ASHA  Sen", phone: "+91 98765 43210", placedAt: undefined }
      expect(isThisBooking({ ...found, ...written }, sent)).toBe(true)
    })

    it("is told by the order's own id alone, when Shiprocket's order names one", () => {
      const booked = { ...sent, comment: OURS }
      const masked = { name: undefined, phone: "xxxxxxxxxx", pincode: undefined }
      expect(isThisBooking({ ...found, ...masked, madeFor: OURS }, booked)).toBe(true)
      expect(isThisBooking({ ...found, madeFor: ANOTHERS }, booked)).toBe(false)
      // This order's, sent before the store was brought back from a dump, for something else.
      for (const other of [{ total: 2499 }, { paymentMethod: "Prepaid" }, { pincode: "700028" }]) {
        expect(isThisBooking({ ...found, madeFor: OURS, ...other } as FoundOrder, booked)).toBe(
          false
        )
      }
    })

    it("is not when one of them is another's, by a paisa or by a digit, or isn't said", () => {
      for (const other of [
        { paymentMethod: "Prepaid" },
        { paymentMethod: undefined },
        { total: 2598.01 },
        { total: 2499 },
        { total: undefined },
        { pincode: "700028" },
        { pincode: undefined },
        { name: "Asha Roy" },
        { name: undefined },
        { phone: "9876543211" },
        { phone: undefined },
        // The same shopper's order of another minute, which a restore lost.
        { placedAt: "2026-10-06 11:31" },
      ] as const) {
        expect(isThisBooking({ ...found, ...other }, sent)).toBe(false)
      }
    })

    it("is known by the invoice it was sent from, once the order itself has changed", () => {
      const party = {
        name: "Asha Sen",
        address_lines: ["12 Lake Road", "Kolkata, West Bengal 700029"],
        phone: "+91 98765 43210",
      }
      const invoice = {
        ...{ payment_method: "cod", totals: { total_paise: 259_800 }, buyer: party },
        delivery_address: null,
      } as unknown as PrintableInvoice
      const isFrom = (more: object = {}, other: object = {}) =>
        isBookedFrom(
          { ...found, ...other },
          { ...invoice, ...more },
          { id: OURS, placed_at: input.placed_at }
        )
      expect(isFrom()).toBe(true)
      const elsewhere = {
        ...party,
        address_lines: ["4 Marine Drive", "Mumbai, Maharashtra 400001"],
      }
      expect(isFrom({ delivery_address: elsewhere }, { pincode: "400001" })).toBe(true)
      expect(isFrom({ delivery_address: elsewhere })).toBe(false)
      expect(isFrom({ payment_method: "razorpay" })).toBe(false)
      expect(isFrom({ totals: { total_paise: 259_900 } })).toBe(false)
      expect(isFrom({}, { phone: "9811111111" })).toBe(false)
      expect(isFrom({}, { placedAt: "2026-10-05 11:30" })).toBe(false)
      // Its own id names it whatever it was booked for, and another's never does.
      expect(isFrom({ totals: { total_paise: 259_900 } }, { madeFor: OURS })).toBe(true)
      expect(isFrom({}, { madeFor: ANOTHERS })).toBe(false)
    })

    it("says what is known of another's order, and the reference this one is booked under next", () => {
      const rest =
        "so this one wasn't booked. Look at that order in Shiprocket, then press Create shipment to book this one as AK-1042-2"
      expect(anothersOrder(found, "AK-1042", "AK-1042-2")).toBe(
        `Shiprocket already has another order AK-1042 (COD, ₹2,598, to PIN code 700029), ${rest}`
      )
      expect(anothersOrder({ ...found, cancelled: true }, "AK-1042", "AK-1042-2")).toBe(
        `Shiprocket already has another order AK-1042 (cancelled, COD, ₹2,598, to PIN code 700029), ${rest}`
      )
      const { orderId, shipmentId, awb, pickupBooked } = found
      const bare = { orderId, shipmentId, awb, pickupBooked }
      expect(anothersOrder(bare, "AK-1042", "AK-1042-2")).toBe(
        `Shiprocket already has another order AK-1042, ${rest}`
      )
    })
  })
})

// The store's own case (ADR 0171): the operator can correct the address in Admin after the courier was
// told of it.
describe("addressKey", () => {
  const address = {
    ...{ first_name: "Asha", last_name: "Sen", phone: "+919876543210" },
    ...{ address_1: "12 Lake Road", address_2: "Southern Avenue", landmark: null },
    ...{ city: "Kolkata", province: "in-wb", postal_code: "700029" },
  }

  it("is the same for the same address, and another for any field that changed", () => {
    expect(addressKey({ ...address })).toBe(addressKey(address))
    const changes = [
      ...[{ first_name: "Asha Rani" }, { last_name: "Roy" }, { phone: "+919876543211" }],
      ...[{ address_1: "12 Lake Rd" }, { address_2: "" }, { landmark: "Opposite the lake" }],
      ...[{ city: "Howrah" }, { province: "in-mh" }, { postal_code: "700028" }],
    ]
    const keys = changes.map((change) => addressKey({ ...address, ...change }))
    expect(new Set([addressKey(address), ...keys]).size).toBe(changes.length + 1)
  })
})

// The store's own cases (ADR 0141): outside production, Create shipment books only with the
// Shiprocket that SHIPROCKET_API_BASE_URL names, never the real, paid one.
describe("courierBookingRefusal", () => {
  const FAKE = "http://127.0.0.1:9/shiprocket"

  it("books in production with Shiprocket's own address, and anywhere with the address of a stand-in", () => {
    expect(courierBookingRefusal("production", undefined)).toBeNull()
    expect(courierBookingRefusal("development", FAKE)).toBeNull()
    expect(courierBookingRefusal("test", FAKE)).toBeNull()
  })

  it("refuses in development and in the tests with Shiprocket's own address, saying how to try it", () => {
    for (const appEnv of ["development", "test"] as const) {
      expect(courierBookingRefusal(appEnv, undefined)).toBe(
        "This store books parcels with the real Shiprocket only in production. To try Create shipment here, point SHIPROCKET_API_BASE_URL at the fake Shiprocket."
      )
    }
  })
})
