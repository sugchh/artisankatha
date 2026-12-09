import { describe, expect, it } from "vitest"

import { isOrderId, toOrder } from "./order"

// An order as Medusa's list answers it, with the fields that readOrder asks for.
const answered = {
  display_id: 7,
  status: "pending",
  payment_status: "authorized",
  item_total: 1500,
  shipping_total: 99,
  total: 1599,
  items: [
    {
      id: "ordli_1",
      title: "Default",
      product_title: "Sky Blue Floral Diary",
      quantity: 2,
      total: 1500,
    },
  ],
  shipping_address: {
    first_name: "Asha",
    last_name: "Rao",
    phone: "+919876543210",
    address_1: "Flat 4B, Rosewood Apartments",
    address_2: "12 Lake Road",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700019",
  },
  shipping_methods: [{ name: "Standard delivery" }],
  payment_collections: [{ payments: [{ provider_id: "pp_system_default" }] }],
}

describe("toOrder", () => {
  it("shows the number, the pieces, Medusa's sums in paise, and how the shopper pays", () => {
    expect(toOrder(answered)).toMatchObject({
      number: 7,
      money: "due",
      lines: [{ id: "ordli_1", title: "Sky Blue Floral Diary", quantity: 2, total: 150000 }],
      count: 2,
      subtotal: 150000,
      delivery: { name: "Standard delivery", fee: 9900 },
      total: 159900,
      payment: "Cash on delivery",
    })
  })

  it("writes the address as a label does, with the state's name and the phone in groups", () => {
    expect(toOrder(answered).address).toEqual([
      "Asha Rao",
      "Flat 4B, Rosewood Apartments",
      "12 Lake Road",
      "Kolkata, West Bengal 700019",
      "+91 98765 43210",
    ])
  })

  it("puts the landmark that the address keeps after its second line", () => {
    const landmark = { metadata: { landmark: "Opposite the lake" } }
    const shipping_address = { ...answered.shipping_address, ...landmark }
    expect(toOrder({ ...answered, shipping_address }).address).toEqual([
      "Asha Rao",
      "Flat 4B, Rosewood Apartments",
      "12 Lake Road",
      "Opposite the lake",
      "Kolkata, West Bengal 700019",
      "+91 98765 43210",
    ])
  })

  it.each(["captured", "refunded"])("is paid when Medusa says %s", (payment_status) => {
    expect(toOrder({ ...answered, payment_status }).money).toBe("paid")
  })

  it("is paid online when Razorpay holds the money, captured or not", () => {
    const payment_collections = [{ payments: [{ provider_id: "pp_razorpay_razorpay" }] }]
    const order = toOrder({ ...answered, payment_collections })
    expect(order).toMatchObject({ money: "online", payment: "Paid online" })
  })

  it("owes nothing once it is cancelled", () => {
    expect(toOrder({ ...answered, status: "canceled" }).money).toBe("cancelled")
  })

  it("stops when the read left a part out", () => {
    expect(() => toOrder({ ...answered, items: undefined })).toThrow("must ask for items")
  })
})

describe("isOrderId", () => {
  it("takes an order's id, and no other text", () => {
    expect(isOrderId("order_01M893B4REXNBPYY93K2HTHQB5")).toBe(true)
    for (const text of ["", "7", "cart_01M893B4REXNBPYY93K2HTHQB5", "order_01M8\u0000", "order_"]) {
      expect(isOrderId(text)).toBe(false)
    }
  })
})
