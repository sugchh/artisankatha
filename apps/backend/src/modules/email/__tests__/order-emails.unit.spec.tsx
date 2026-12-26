import { pretty } from "react-email"

import { EMAIL_TEMPLATES } from "../templates"
import type { EmailFrame } from "../templates/layout"
import { orderCancelled } from "../templates/order-cancelled"
import { orderConfirmed } from "../templates/order-confirmed"
import { orderShipped } from "../templates/order-shipped"
import { ownerNewOrder } from "../templates/owner-new-order"
import { renderEmail } from "../templates/render"

// The order emails (04 D.9, 03 §5.4, §5.5; ADR-248): composed from the
// order's facts as the subscriber stores them, rendered through the shared
// frame, in the words of the email boards. The confirmation carries the
// pieces with what is included and the sums in the khadi panel, the delivery
// window and address, the payment, what happens next, and the 7-day link as
// its pill; the owner's alert carries the same order with the Admin link and
// the cash-on-delivery reminder; the shipped email carries the courier's
// tracking link as its pill and the number, the window, the cash to keep
// ready, the pieces in the parcel, and the order page with its invoice; the
// cancelled email carries the pieces that will not be sent and the refund
// the cancel started, or that there is nothing to pay; the delivered email
// carries the day the order arrived, the account's order page as its pill
// to review the pieces, the pieces in the parcel, and the last day to ask
// for a return of those that can come back. Hostile data renders as text.
//
// The old file whole (ADR 0139). The confirmation, the shipped email (ADR 0143) and the cancelled
// email (ADR 0144) greet the account's first name, their own field, where the old ones greeted the
// delivery address's. Their order link is the order's signed link (ADR 0145), with the 7-day line
// under it. The delivered email waits for reviews (slice 73), whose page its pill opens. The
// store's own cases at the end keep each email whole, as the frame's test keeps its own.

// @ts-expect-error slice 73: the delivered email comes with reviews
const { "order-delivered": orderDelivered } = EMAIL_TEMPLATES

const FRAME: EmailFrame = {
  business: {
    trade_name: "ArtisanKatha",
    support: {
      email: "help@artisankatha.example",
      whatsapp: "+919876543210",
      hours: "8 am to 8 pm IST, every day",
    },
  },
  markUrl: "https://artisankatha.example/email/mark.png",
}

const order = {
  display_id: 1042,
  email: "asha@example.com",
  items: [
    {
      title: "Kantha stole, indigo",
      option: null,
      quantity: 1,
      total_paise: 320_000,
      image_url: "https://media.example/stole.webp",
      included: ["One stole.", "You receive one of the designs shown."],
    },
    {
      title: "Sabai basket with lid",
      option: "Size: Large",
      quantity: 2,
      total_paise: 190_000,
      image_url: null,
      included: ["Two baskets with lids. Cloth not included."],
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
  payment_method: "razorpay" as const,
  totals: {
    subtotal_paise: 510_000,
    discount_paise: 18_737,
    delivery_paise: 0,
    total_paise: 491_263,
  },
  promise: { dispatch_by: "2026-10-05", window_start: "2026-10-07", window_end: "2026-10-11" },
}

/** The khadi panels' cells, where the pieces and the sums sit, each to its own closing tag past the cells nested in it. */
function panels(html: string): string[] {
  return [...html.matchAll(/<td class="panel"/g)].map(({ index: start }) => {
    let depth = 0
    for (const tag of html.slice(start).matchAll(/<(\/?)td\b/g)) {
      depth += tag[1] ? -1 : 1
      if (depth === 0) return html.slice(start, start + tag.index)
    }
    throw new Error("a panel without its closing tag")
  })
}

/** The haldi pills: React Email's Button links, by their words. */
function pills(html: string): string[] {
  return [
    ...html.matchAll(
      /<a href="([^"]+)"[^>]*background-color:#F2B035[^>]*>[\s\S]*?<span[^>]*mso-text-raise[^>]*>([^<]+)<\/span>/g
    ),
  ].map(([, href, words]) => `${words} ${href}`)
}

describe("order-confirmed", () => {
  const data = {
    ...order,
    first_name: "Asha",
    order_url: "https://artisankatha.example/order/tok.sig",
  }

  it("thanks the shopper for the order, with its pieces and sums in the panel, delivery, payment, what happens next and the order link as its one pill", async () => {
    const content = orderConfirmed.compose(orderConfirmed.data.parse(data))
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("We've got your order AK-1042")
    expect(content.preheader).toBe("Order AK-1042: 3 pieces, arriving by Sunday 11 October.")
    expect(content.heading).toBe("Thank you, Asha")
    expect(pills(email.html)).toEqual(["See your order https://artisankatha.example/order/tok.sig"])
    const [panel] = panels(email.html)
    for (const fact of [
      "Kantha stole, indigo",
      "Size: Large",
      "₹3,200",
      "Subtotal",
      "−₹187.37",
      "₹4,912.63",
      "Prices include taxes.",
    ]) {
      expect(panel).toContain(fact)
    }
    expect(panel).toContain('src="https://media.example/stole.webp"')
    expect(email.text).toMatchSnapshot("text")
  })

  it("asks a cash-on-delivery shopper to pay the courier, and says the date follows when there is no promise", async () => {
    const content = orderConfirmed.compose(
      orderConfirmed.data.parse({ ...data, payment_method: "cod", promise: null })
    )
    const email = await renderEmail(content, FRAME)

    expect(content.preheader).toBe("Order AK-1042: 3 pieces, delivery date to follow.")
    expect(email.text).toContain(
      "Cash on delivery. Pay ₹4,912.63 to the courier when your order arrives. We'll call you to confirm your order before it leaves."
    )
    expect(email.text).toContain("We'll email you the delivery date once your order is packed.")
  })

  it("names one piece in the preheader, leaves the discount row out when there is none, and says a one-day window as its day", async () => {
    const content = orderConfirmed.compose(
      orderConfirmed.data.parse({
        ...data,
        items: [data.items[0]],
        totals: {
          subtotal_paise: 320_000,
          discount_paise: 0,
          delivery_paise: 9_900,
          total_paise: 329_900,
        },
        promise: {
          dispatch_by: "2026-10-05",
          window_start: "2026-10-07",
          window_end: "2026-10-07",
        },
      })
    )
    const email = await renderEmail(content, FRAME)

    expect(content.preheader).toBe(
      "Order AK-1042: Kantha stole, indigo, arriving by Wednesday 7 October."
    )
    expect(email.text).not.toContain("Discount")
    expect(email.text).toContain("₹99")
    expect(email.text).toContain(
      "We'll send it out by Monday 5 October, and it should reach you on Wednesday 7 October."
    )
  })

  it("renders hostile values as text", async () => {
    const hostile = `<script>alert("x")</script>`
    const email = await renderEmail(
      orderConfirmed.compose(
        orderConfirmed.data.parse({
          ...data,
          items: [{ ...data.items[0], title: hostile, included: [hostile] }],
          first_name: hostile,
          address: { ...data.address, first_name: hostile },
        })
      ),
      FRAME
    )

    expect(email.html).not.toMatch(/<script/i)
    expect(email.text).toContain(hostile)
  })

  it("refuses data off its shape", () => {
    expect(orderConfirmed.data.safeParse({ ...data, items: [] }).success).toBe(false)
    expect(orderConfirmed.data.safeParse({ ...data, order_url: "not a url" }).success).toBe(false)
    expect(
      orderConfirmed.data.safeParse({ ...data, totals: { ...data.totals, total_paise: 12.5 } })
        .success
    ).toBe(false)
  })

  it("still reads a notification stored before the footer carried the WhatsApp number", () => {
    expect(
      orderConfirmed.data.safeParse({ ...data, support_whatsapp: "+91 98765 43210" }).success
    ).toBe(true)
  })
})

describe("owner-new-order", () => {
  const data = { ...order, admin_url: "https://admin.artisankatha.example/app/orders/order_01" }

  it("alerts the owner with the order, the address, the payment, and the Admin link as its pill", async () => {
    const content = ownerNewOrder.compose(ownerNewOrder.data.parse(data))
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("New order AK-1042: ₹4,912.63 to Kolkata")
    expect(content.preheader).toBe("3 pieces, online payment.")
    expect(content.heading).toBe("New order AK-1042")
    expect(email.text).toContain("Online payment, ₹4,912.63. The payment is captured.")
    expect(panels(email.html)[0]).toContain("Kantha stole, indigo")
    expect(panels(email.html)[0]).toContain("Size: Large")
    expect(email.text).toContain("Kolkata, West Bengal 700029")
    expect(email.text).toContain("asha@example.com")
    expect(pills(email.html)).toEqual([
      "Open the order in Admin https://admin.artisankatha.example/app/orders/order_01",
    ])
  })

  it("reminds the owner to confirm a cash-on-delivery order by phone before the shipment", async () => {
    const email = await renderEmail(
      ownerNewOrder.compose(ownerNewOrder.data.parse({ ...data, payment_method: "cod" })),
      FRAME
    )

    expect(email.text).toContain(
      "Cash on delivery, ₹4,912.63. Confirm the order by phone before you create the shipment."
    )
  })
})

describe("order-shipped", () => {
  const data = {
    ...order,
    first_name: "Asha",
    awb: "700305931972",
    tracking_url: "https://shiprocket.co/tracking/700305931972",
    order_url: "https://artisankatha.example/order/tok.sig",
  }

  it("tells the shopper the parcel is with the courier, the tracking link its pill, with the window, the pieces and the order page", async () => {
    const content = orderShipped.compose(orderShipped.data.parse(data))
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("Your order AK-1042 is on its way")
    expect(content.preheader).toBe(
      "Order AK-1042: 3 pieces with the courier, arriving by Sunday 11 October."
    )
    expect(content.heading).toBe("On its way, Asha")
    expect(pills(email.html)).toEqual([
      "Track your parcel https://shiprocket.co/tracking/700305931972",
    ])
    expect(email.html).toContain('href="https://artisankatha.example/order/tok.sig"')
    expect(panels(email.html)[0]).toContain("Sabai basket with lid")
    expect(email.text).not.toContain("Pay ₹")
    expect(email.text).toMatchSnapshot("text")
  })

  it("asks a cash-on-delivery shopper to keep the amount ready, and points to the courier's page when there is no promise", async () => {
    const content = orderShipped.compose(
      orderShipped.data.parse({
        ...data,
        payment_method: "cod",
        promise: null,
        items: [data.items[0]],
      })
    )
    const email = await renderEmail(content, FRAME)

    expect(content.preheader).toBe(
      "Order AK-1042: Kantha stole, indigo with the courier, the date is on the tracking page."
    )
    expect(email.text).toContain(
      "Cash on delivery. Please keep ₹4,912.63 ready for the courier when the parcel arrives."
    )
    expect(email.text).toContain("The courier's tracking page shows when it should reach you.")
  })

  it("renders hostile values as text, and refuses data off its shape", async () => {
    const hostile = `<script>alert("x")</script>`
    const email = await renderEmail(
      orderShipped.compose(
        orderShipped.data.parse({
          ...data,
          awb: hostile,
          items: [{ ...data.items[0], title: hostile }],
        })
      ),
      FRAME
    )
    expect(email.html).not.toMatch(/<script/i)
    expect(email.text).toContain(hostile)

    expect(orderShipped.data.safeParse({ ...data, tracking_url: "not a url" }).success).toBe(false)
    expect(orderShipped.data.safeParse({ ...data, awb: "" }).success).toBe(false)
  })
})

describe("order-cancelled", () => {
  const data = {
    ...order,
    first_name: "Asha",
    refund_paise: 491_263,
    order_url: "https://artisankatha.example/order/tok.sig",
  }

  it("tells the shopper the order is cancelled, with the pieces, that everything paid is being refunded and when it arrives, and the order link as its pill", async () => {
    const content = orderCancelled.compose(orderCancelled.data.parse(data))
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("We've cancelled your order AK-1042")
    expect(content.preheader).toBe(
      "Nothing will be sent. Your ₹4,912.63 goes back to the account you paid from."
    )
    expect(content.heading).toBe("Your order is cancelled, Asha")
    expect(pills(email.html)).toEqual(["See your order https://artisankatha.example/order/tok.sig"])
    expect(panels(email.html)[0]).toContain("Kantha stole, indigo")
    expect(email.text).not.toMatch(/instant/i)
    expect(email.text).toMatchSnapshot("text")
  })

  it("tells a cash-on-delivery shopper there is nothing to pay", async () => {
    const content = orderCancelled.compose(
      orderCancelled.data.parse({ ...data, payment_method: "cod", refund_paise: 0 })
    )
    const email = await renderEmail(content, FRAME)

    expect(content.preheader).toBe("Nothing will be sent, and there's nothing to pay.")
    expect(email.text).toContain(
      "We've cancelled order AK-1042, so nothing will be sent. There's nothing to pay."
    )
    expect(email.text).not.toContain("refund")
  })

  // The store's own (ADR 0191): Razorpay didn't take the refund, and the store sends it by itself.
  it("says that a refund hasn't started while Razorpay hasn't taken it, in whole or in part, and never that there is nothing to pay", async () => {
    const written = async (given: object) => {
      const content = orderCancelled.compose(orderCancelled.data.parse({ ...data, ...given }))
      const { text } = await renderEmail(content, FRAME)
      return { preheader: content.preheader, text: text.replace(/\s+/g, " ") }
    }
    const all = await written({ refund_paise: 0, owed_paise: 491_263 })
    expect(all.preheader).toBe(
      "Nothing will be sent. Your ₹4,912.63 goes back to the account you paid from."
    )
    expect(all.text).toContain(
      "We've cancelled order AK-1042, so nothing will be sent. You paid ₹4,912.63, and all of it goes back to the account you paid from. The refund hasn't started yet: we'll email you as soon as it has."
    )
    expect(all.text).not.toMatch(/nothing to pay|working days/)

    const part = await written({ refund_paise: 91_263, owed_paise: 400_000 })
    expect(part.preheader).toBe(all.preheader)
    expect(part.text).toContain(
      "We've started a refund of ₹912.63. The other ₹4,000 you paid goes back to the account you paid from too: that refund hasn't started yet, and we'll email you as soon as it has."
    )
  })

  // The store's own (ADR 0191), in the owner's words of 23 December 2026.
  it("tells the refund to the account from the part the shopper had sent by UPI, in its preview line too", async () => {
    const written = async (given: object) => {
      const content = orderCancelled.compose(orderCancelled.data.parse({ ...data, ...given }))
      const { text } = await renderEmail(content, FRAME)
      return [content.preheader, text.replace(/\s+/g, " ")] as const
    }
    const both =
      "Nothing will be sent. Your ₹1,598 goes back to the account you paid from, and ₹1,499 to you by UPI."
    const [started, text] = await written({ refund_paise: 159_800, by_upi_paise: 149_900 })
    expect(started).toBe(both)
    expect(text).toContain(
      "We've cancelled order AK-1042, so nothing will be sent. We've started a refund of ₹1,598 back to the account you paid from. We'll send the other ₹1,499 to you by UPI."
    )
    expect(text).not.toMatch(/everything you paid|3,097/)

    const waits = { refund_paise: 0, owed_paise: 159_800, by_upi_paise: 149_900 }
    const [waiting, owed] = await written(waits)
    expect(waiting).toBe(both)
    expect(owed).toContain(
      "You paid ₹1,598, and all of it goes back to the account you paid from. The refund hasn't started yet: we'll email you as soon as it has. We'll send the other ₹1,499 to you by UPI."
    )

    // The part by UPI had gone before the cancellation, with an email of its own.
    const [alone, went] = await written({ refund_paise: 159_800, by_upi_paise: 0 })
    expect(alone).toBe("Nothing will be sent. Your ₹1,598 goes back to the account you paid from.")
    expect(went).toContain("We've started a refund of ₹1,598 back to the account you paid from.")
    expect(went).not.toMatch(/everything you paid|by UPI/)
  })

  // The store's own (ADR 0205): ₹250 of an order of ₹1,598 had gone back before it was cancelled.
  it("names what went back earlier and what goes back now in its words and its preview line, and never that all of it is on its way", async () => {
    const paid = { ...data.totals, total_paise: 159_800 }
    const written = async (given: object) => {
      const content = orderCancelled.compose(
        orderCancelled.data.parse({ ...data, totals: paid, ...given })
      )
      const { subject, text, html } = await renderEmail(content, FRAME)
      expect(`${subject} ${content.preheader} ${text} ${html}`).not.toMatch(/₹1,598|nothing to pay/)
      return [content.preheader, text.replace(/\s+/g, " ")] as const
    }
    const both =
      "Nothing will be sent. We sent back ₹250 earlier, and the other ₹1,348 goes back to the account you paid from."
    const [started, went] = await written({ refund_paise: 159_800, earlier_paise: 25_000 })
    expect(started).toBe(both)
    expect(went).toContain(
      "We've cancelled order AK-1042, so nothing will be sent. We sent back ₹250 earlier. We've started a refund of the other ₹1,348, back to the account you paid from. It should reach you within 5 to 7 working days."
    )

    const refused = { refund_paise: 25_000, earlier_paise: 25_000, owed_paise: 134_800 }
    const [waiting, waits] = await written(refused)
    expect(waiting).toBe(both)
    expect(waits).toContain(
      "We sent back ₹250 earlier. The refund of the other ₹1,348 hasn't started yet. It goes to the account you paid from. We'll email you as soon as it has started."
    )

    const [alone, only] = await written({ refund_paise: 25_000, earlier_paise: 25_000 })
    expect(alone).toBe("Nothing will be sent. We sent back ₹250 earlier.")
    expect(only).toContain("so nothing will be sent. We sent back ₹250 earlier.")
  })

  // An email's data stays on its row, and it can be sent again after a release (ADR 0139).
  it("draws one whose data is from before it said what went earlier or what is owed, in the words of then", async () => {
    for (const later of ["earlier_paise", "owed_paise", "by_upi_paise"]) {
      expect(data).not.toHaveProperty(later)
    }
    const content = orderCancelled.compose(orderCancelled.data.parse(data))
    expect(content.preheader).toBe(
      "Nothing will be sent. Your ₹4,912.63 goes back to the account you paid from."
    )
    const { text } = await renderEmail(content, FRAME)
    expect(text.replace(/\s+/g, " ")).toContain(
      "We've started a refund of everything you paid, ₹4,912.63, back to the account you paid from. It should reach you within 5 to 7 working days."
    )
  })

  it("speaks of UPI to a shopper who paid in cash", async () => {
    const written = async (given: object) => {
      const cash = { ...data, payment_method: "cod", ...given }
      const content = orderCancelled.compose(orderCancelled.data.parse(cash))
      const { text } = await renderEmail(content, FRAME)
      return [content.preheader, text.replace(/\s+/g, " ")]
    }
    const [preheader, owed] = await written({ refund_paise: 0, owed_paise: 159_800 })
    expect(preheader).toBe("Nothing will be sent. Your ₹1,598 goes back to you by UPI.")
    expect(owed).toContain("You paid ₹1,598, and all of it goes back to you by UPI.")
    const [, sent] = await written({ refund_paise: 159_800 })
    expect(sent).toContain("We've sent everything you paid, ₹1,598, back to you by UPI.")
    expect(sent).not.toContain("the account you paid from")
  })

  it("names no refund of nothing in its preview line when Razorpay never took the online part", async () => {
    const given = { refund_paise: 0, owed_paise: 0, by_upi_paise: 149_900 }
    const { preheader } = orderCancelled.compose(orderCancelled.data.parse({ ...data, ...given }))
    expect(preheader).toBe("Nothing will be sent. Your ₹1,499 goes back to you by UPI.")
  })

  // Medusa's cancellation of what was marked as paid sends nobody anything (ADR 0191).
  it("never says that a cash order's money went when it was marked as paid and nobody has sent it back", async () => {
    const given = { payment_method: "cod", refund_paise: 0, by_upi_paise: 115_000 }
    const content = orderCancelled.compose(orderCancelled.data.parse({ ...data, ...given }))
    const text = (await renderEmail(content, FRAME)).text.replace(/\s+/g, " ")
    expect(content.preheader).toBe("Nothing will be sent. Your ₹1,150 goes back to you by UPI.")
    expect(text).toContain("You paid ₹1,150, and all of it goes back to you by UPI.")
    expect(text).not.toMatch(/We've sent|we'll email|nothing to pay/)
  })

  it("renders hostile values as text, and refuses data off its shape", async () => {
    const hostile = `<script>alert("x")</script>`
    const email = await renderEmail(
      orderCancelled.compose(
        orderCancelled.data.parse({
          ...data,
          items: [{ ...data.items[0], title: hostile }],
          first_name: hostile,
          address: { ...data.address, first_name: hostile },
        })
      ),
      FRAME
    )
    expect(email.html).not.toMatch(/<script/i)
    expect(email.text).toContain(hostile)

    expect(orderCancelled.data.safeParse({ ...data, refund_paise: -1 }).success).toBe(false)
    expect(orderCancelled.data.safeParse({ ...data, order_url: "not a url" }).success).toBe(false)
  })
})

describe("order-delivered", () => {
  const data = {
    ...order,
    items: order.items.map((item) => ({ ...item, returnable: true })),
    delivered_on: "2026-10-15",
    return_by: "2026-10-22",
    account_order_url: "https://artisankatha.example/account/orders/order_01",
  }
  const [stole, basket] = data.items

  it.skip("slice 73: tells the buyer the order arrived, asks how they find the pieces with the order in the account as its one pill, and gives the last day to ask for a return", async () => {
    const content = orderDelivered.compose(orderDelivered.data.parse(data))
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("Your order AK-1042 has arrived")
    expect(content.preheader).toBe(
      "Order AK-1042: 3 pieces, delivered on Thursday 15\u{a0}October. Tell us how you find them."
    )
    expect(content.heading).toBe("It's arrived, Asha")
    expect(email.text).toContain("Order AK-1042 reached you on Thursday 15\u{a0}October.")
    expect(email.text).toContain("How do you find them?")
    expect(email.text).toContain(
      "Tell other buyers what you think of your pieces. We read every review before it goes up on the piece's page."
    )
    expect(pills(email.html)).toEqual([
      "Review your pieces https://artisankatha.example/account/orders/order_01",
    ])
    const [panel] = panels(email.html)
    expect(panel).toContain("Kantha stole, indigo")
    expect(panel).toContain("Sabai basket with lid")
    expect(email.text).toContain(
      "You can ask to return any of these pieces until Thursday 22\u{a0}October. Reply to this email to start."
    )
    expect(email.text).toMatchSnapshot("text")
  })

  it.skip("slice 73: names the pieces that can come back, and says nothing of returns when none can", async () => {
    const some = await renderEmail(
      orderDelivered.compose(
        orderDelivered.data.parse({ ...data, items: [{ ...stole!, returnable: false }, basket] })
      ),
      FRAME
    )
    expect(some.text).toContain(
      "You can ask to return Sabai basket with lid until Thursday 22\u{a0}October. Reply to this email to start."
    )
    expect(some.text).not.toContain("any of these pieces")

    const none = await renderEmail(
      orderDelivered.compose(
        orderDelivered.data.parse({
          ...data,
          items: data.items.map((item) => ({ ...item, returnable: false })),
        })
      ),
      FRAME
    )
    expect(none.text).not.toContain("Returns")
    expect(none.text).not.toContain("ask to return")
    expect(none.text).not.toContain("Thursday 22\u{a0}October")
  })

  it.skip("slice 73: speaks of one piece as it", async () => {
    const content = orderDelivered.compose(orderDelivered.data.parse({ ...data, items: [stole] }))
    const email = await renderEmail(content, FRAME)

    expect(content.preheader).toBe(
      "Order AK-1042: Kantha stole, indigo, delivered on Thursday 15\u{a0}October. Tell us how you find it."
    )
    expect(email.text).toContain("How do you find it?")
    expect(email.text).toContain("Tell other buyers what you think of your piece.")
    expect(pills(email.html)).toEqual([
      "Review your piece https://artisankatha.example/account/orders/order_01",
    ])
    expect(email.text).toContain(
      "You can ask to return it until Thursday 22\u{a0}October. Reply to this email to start."
    )
  })

  it.skip("slice 73: renders hostile values as text, and refuses data off its shape", async () => {
    const hostile = `<script>alert("x")</script>`
    const email = await renderEmail(
      orderDelivered.compose(
        orderDelivered.data.parse({
          ...data,
          items: [{ ...stole!, title: hostile }, basket],
          address: { ...data.address, first_name: hostile },
        })
      ),
      FRAME
    )
    expect(email.html).not.toMatch(/<script/i)
    expect(email.text).toContain(hostile)

    expect(orderDelivered.data.safeParse({ ...data, account_order_url: "not a url" }).success).toBe(
      false
    )
    expect(orderDelivered.data.safeParse({ ...data, delivered_on: "15 October" }).success).toBe(
      false
    )
    expect(orderDelivered.data.safeParse({ ...data, items: order.items }).success).toBe(false)
  })
})

// The store's own cases (ADR 0139, ADR 0143, ADR 0144, ADR 0145): the templates the provider sends
// by their names, a shopper whose account has no first name, a link that isn't a web address, the
// 7-day line under the order's link, and each email whole, as HTML and plain text.
describe("the order emails the provider sends", () => {
  const confirmation = {
    ...order,
    first_name: "Asha",
    order_url: "https://artisankatha.example/order/tok.sig",
  }
  const alert = { ...order, admin_url: "https://admin.artisankatha.example/app/orders/order_01" }
  const shipped = {
    ...confirmation,
    awb: "700305931972",
    tracking_url: "https://shiprocket.co/tracking/700305931972",
  }
  const cancelled = { ...confirmation, refund_paise: 491_263 }

  it("sends the confirmation, the alert, the shipped email and the cancelled email by their names", () => {
    expect(EMAIL_TEMPLATES["order-confirmed"]).toBe(orderConfirmed)
    expect(EMAIL_TEMPLATES["owner-new-order"]).toBe(ownerNewOrder)
    expect(EMAIL_TEMPLATES["order-shipped"]).toBe(orderShipped)
    expect(EMAIL_TEMPLATES["order-cancelled"]).toBe(orderCancelled)
  })

  it("refuses a line's photograph whose address isn't a web address", () => {
    for (const image_url of ["javascript:alert(1)", "/static/stole.webp"]) {
      const items = [{ ...confirmation.items[0], image_url }]
      expect(orderConfirmed.data.safeParse({ ...confirmation, items }).success).toBe(false)
    }
  })

  it("thanks a shopper whose account has no first name without one", () => {
    const content = orderConfirmed.compose(
      orderConfirmed.data.parse({ ...confirmation, first_name: "" })
    )
    expect(content.heading).toBe("Thank you")
  })

  it("tells a shopper whose account has no first name the parcel is on its way without one", () => {
    const content = orderShipped.compose(orderShipped.data.parse({ ...shipped, first_name: "" }))
    expect(content.heading).toBe("On its way")
  })

  it("tells a shopper whose account has no first name the order is cancelled without one", () => {
    const content = orderCancelled.compose(
      orderCancelled.data.parse({ ...cancelled, first_name: "" })
    )
    expect(content.heading).toBe("Your order is cancelled")
  })

  it("refuses a tracking page or an order link that isn't a web address", () => {
    for (const link of ["javascript:alert(1)", "/order/tok.sig"]) {
      expect(orderShipped.data.safeParse({ ...shipped, tracking_url: link }).success).toBe(false)
      expect(orderShipped.data.safeParse({ ...shipped, order_url: link }).success).toBe(false)
      expect(orderCancelled.data.safeParse({ ...cancelled, order_url: link }).success).toBe(false)
    }
  })

  it("says under the order's link that it works for 7 days and that Your orders has the order after that, the shipped email's before its pill", async () => {
    const link = "See your order https://artisankatha.example/order/tok.sig"
    const texts = await Promise.all(
      [
        orderConfirmed.compose(orderConfirmed.data.parse(confirmation)),
        orderShipped.compose(orderShipped.data.parse(shipped)),
        orderCancelled.compose(orderCancelled.data.parse(cancelled)),
      ].map(async (content) => (await renderEmail(content, FRAME)).text)
    )
    for (const text of texts) {
      const after = text.slice(text.indexOf(link) + link.length)
      expect(text).toContain(link)
      expect(after.trimStart()).toMatch(
        /^The link works for 7 days\. After that, sign in to see it in Your orders\./
      )
    }
    const [, shippedText] = texts
    expect(shippedText!.indexOf("The link works for 7 days.")).toBeLessThan(
      shippedText!.indexOf("Track your parcel")
    )
  })

  it("keeps the confirmation whole", async () => {
    const email = await renderEmail(
      orderConfirmed.compose(orderConfirmed.data.parse(confirmation)),
      FRAME
    )
    expect(await pretty(email.html)).toMatchSnapshot("html")
  })

  it("keeps the alert whole", async () => {
    const email = await renderEmail(ownerNewOrder.compose(ownerNewOrder.data.parse(alert)), FRAME)
    expect(await pretty(email.html)).toMatchSnapshot("html")
    expect(email.text).toMatchSnapshot("text")
  })

  it("keeps the shipped email whole, a cash-on-delivery parcel's", async () => {
    const email = await renderEmail(
      orderShipped.compose(orderShipped.data.parse({ ...shipped, payment_method: "cod" })),
      FRAME
    )
    expect(await pretty(email.html)).toMatchSnapshot("html")
  })

  it("keeps the cancelled email whole, a paid order's and a cash-on-delivery order's", async () => {
    const paid = await renderEmail(
      orderCancelled.compose(orderCancelled.data.parse(cancelled)),
      FRAME
    )
    expect(await pretty(paid.html)).toMatchSnapshot("html, paid")

    const cash = await renderEmail(
      orderCancelled.compose(
        orderCancelled.data.parse({ ...cancelled, payment_method: "cod", refund_paise: 0 })
      ),
      FRAME
    )
    expect(await pretty(cash.html)).toMatchSnapshot("html, cash on delivery")
    expect(cash.text).toMatchSnapshot("text, cash on delivery")
  })
})
