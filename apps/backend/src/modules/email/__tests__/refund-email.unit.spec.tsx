import { pretty } from "react-email"

import { EMAIL_TEMPLATES } from "../templates"
import type { EmailFrame } from "../templates/layout"
import { paymentRefundedUnavailable } from "../templates/payment-refunded-unavailable"
import { refundInitiated } from "../templates/refund-initiated"
import { renderEmail } from "../templates/render"

// The refund emails (04 D.4 `payment-notifications`, D.9; 03 §5.3, §5.5;
// ADR-248). The late-refund email (03 §5.3 steps 4 and 8): sent once when
// Razorpay has accepted the refund of a payment that could not become an
// order, in the words of why. A payment for a bag that changed while the
// shopper paid is refunded, and the bag, still theirs to pay for again, is
// its pill; a payment whose pieces had gone by the time it arrived could not
// secure them. Both name the amount, where it goes back and how long it
// takes, and apologise once. The refund of an order (`refund-initiated`), as
// its board draws it: sent once per refund, with the amount and the order,
// how long an online refund takes, for cash on delivery the UPI transfer's
// reference, and the order link as its pill. Hostile data renders as text.
//
// The old file comes whole (ADR 0138). Only DESIGN.md's order emails have a pill, so the bag is a
// link, as the password email's is. The refund of an order (ADR 0144) is an order email: it greets
// the account's first name and ends with its pill, the order's signed link (ADR 0145), with the
// 7-day line under it. The store's own cases at the end keep each wording's whole email, as the
// frame's test keeps its own.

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

const data = {
  first_name: "Asha",
  amount_paise: 134_900,
  pieces: 1,
  reason: "unavailable" as const,
  bag_url: "https://artisankatha.example/bag",
}

describe("payment-refunded-unavailable", () => {
  it("says the piece could not be secured and the refund has started, with when it arrives", async () => {
    const content = paymentRefundedUnavailable.compose(paymentRefundedUnavailable.data.parse(data))
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("We've started your ₹1,349 refund")
    expect(content.preheader).toBe("We couldn't secure your piece, so we're refunding ₹1,349.")
    expect(content.heading).toBe("We couldn't secure your piece")
    for (const line of [
      "Asha, your payment of ₹1,349 arrived after the piece was no longer available, so we couldn't make it an order. We're sorry.",
      "We've started a ₹1,349 refund, back to the account you paid from. It should reach you within 5 to 7 working days, often sooner.",
    ]) {
      expect(email.text).toContain(line)
    }
    expect(email.text).not.toContain("Open your bag")
    expect(email.text.match(/sorry/gi)).toHaveLength(1)
  })

  it("speaks of pieces when the payment held more than one, and to a shopper with no name plainly", async () => {
    const content = paymentRefundedUnavailable.compose(
      paymentRefundedUnavailable.data.parse({ ...data, pieces: 3, first_name: "" })
    )
    const email = await renderEmail(content, FRAME)

    expect(content.heading).toBe("We couldn't secure your pieces")
    expect(email.text).toContain(
      "Your payment of ₹1,349 arrived after the pieces were no longer available"
    )
  })

  it("refunds a payment for an earlier version of the bag, with a link to the bag", async () => {
    const content = paymentRefundedUnavailable.compose(
      paymentRefundedUnavailable.data.parse({ ...data, reason: "bag_changed" })
    )
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("We've started your ₹1,349 refund")
    expect(content.preheader).toBe("Your bag changed while you paid, so we're refunding ₹1,349.")
    expect(content.heading).toBe("Your bag changed while you paid")
    for (const line of [
      "Asha, your bag or its delivery details changed while you were paying, so the ₹1,349 you paid no longer matched them. We're sorry.",
      "We've started a ₹1,349 refund, back to the account you paid from. It should reach you within 5 to 7 working days, often sooner.",
      "Your bag is as you left it. To order what's in it now, open it and press Pay again.",
      "Open your bag https://artisankatha.example/bag",
    ]) {
      expect(email.text).toContain(line)
    }
  })

  // The store's own cases (ADR 0190).
  it("says that the store couldn't make the order, that the fault is its own, and that the bag waits", async () => {
    const content = paymentRefundedUnavailable.compose(
      paymentRefundedUnavailable.data.parse({ ...data, reason: "order_not_made" })
    )
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("We've started your ₹1,349 refund")
    expect(content.preheader).toBe("We couldn't make your order, so we're refunding ₹1,349.")
    expect(content.heading).toBe("We couldn't make your order")
    for (const line of [
      "Asha, your payment of ₹1,349 reached us, but something went wrong on our side and we couldn't make your order. We're sorry.",
      "We've started a ₹1,349 refund, back to the account you paid from. It should reach you within 5 to 7 working days, often sooner.",
      "Your bag is as you left it. To order what's in it now, open it and press Pay again.",
      "Open your bag https://artisankatha.example/bag",
    ]) {
      expect(email.text).toContain(line)
    }
  })

  // ADR 0205: what went back was replaced by an order in cash, so nothing is said of the bag.
  it("says that a payment goes back since the shopper chose cash, in the subject, the preview line and the words", async () => {
    const ordered = { ...data, reason: "paid_in_cash_instead" as const, bag_url: null }
    const compose = (first_name: string) =>
      paymentRefundedUnavailable.compose(
        paymentRefundedUnavailable.data.parse({ ...ordered, first_name })
      )
    const content = compose("Asha")
    const email = await renderEmail(content, FRAME)

    const said =
      "You chose cash on delivery after paying online, so we're refunding your ₹1,349 online payment."
    expect(email.subject).toBe("We're refunding your online payment")
    expect(content.preheader).toBe(said)
    expect(content.heading).toBe("We're refunding your online payment, Asha")
    expect(compose("").heading).toBe("We're refunding your online payment")
    for (const line of [
      said,
      "We've started a ₹1,349 refund, back to the account you paid from. It should reach you within 5 to 7 working days, often sooner.",
    ]) {
      expect(email.text).toContain(line)
    }
    expect(email.text).not.toMatch(/\bbag\b|sorry/i)
    expect(await pretty(email.html)).toMatchSnapshot("html")
    expect(email.text).toMatchSnapshot("text")
  })

  it("asks nobody to pay again whose bag became an order meanwhile", async () => {
    for (const reason of ["bag_changed", "order_not_made"] as const) {
      const ordered = { ...data, reason, bag_url: null }
      const content = paymentRefundedUnavailable.compose(
        paymentRefundedUnavailable.data.parse(ordered)
      )
      const email = await renderEmail(content, FRAME)
      expect(email.text).toContain("We've started a ₹1,349 refund")
      expect(email.text).not.toMatch(/Pay again|Open your bag/)
    }
  })

  it("writes a refund of part of a rupee as the exact amount", async () => {
    const content = paymentRefundedUnavailable.compose(
      paymentRefundedUnavailable.data.parse({ ...data, amount_paise: 141_063 })
    )
    expect(content.subject).toBe("We've started your ₹1,410.63 refund")
  })

  it("renders hostile values as text", async () => {
    const hostile = `<script>alert("x")</script>`
    const email = await renderEmail(
      paymentRefundedUnavailable.compose(
        paymentRefundedUnavailable.data.parse({ ...data, first_name: hostile })
      ),
      FRAME
    )

    expect(email.html).not.toMatch(/<script/i)
    expect(email.text).toContain(hostile)
  })

  it("refuses data off its shape", () => {
    const { data: schema } = paymentRefundedUnavailable
    expect(schema.safeParse({ ...data, amount_paise: 12.5 }).success).toBe(false)
    expect(schema.safeParse({ ...data, pieces: 0 }).success).toBe(false)
    expect(schema.safeParse({ ...data, reason: "failed" }).success).toBe(false)
    expect(schema.safeParse({ ...data, bag_url: "not a url" }).success).toBe(false)
  })

  // The store's own case (ADR 0138): a template the provider sends by its name, and each wording's
  // whole email, as HTML and plain text.
  it.each(["bag_changed", "unavailable"] as const)(
    "is sent by its name, and keeps its whole email when the reason is %s",
    async (reason) => {
      expect(EMAIL_TEMPLATES["payment-refunded-unavailable"]).toBe(paymentRefundedUnavailable)
      const email = await renderEmail(
        paymentRefundedUnavailable.compose(
          paymentRefundedUnavailable.data.parse({ ...data, reason })
        ),
        FRAME
      )

      expect(await pretty(email.html)).toMatchSnapshot("html")
      expect(email.text).toMatchSnapshot("text")
    }
  )
})

describe("refund-initiated", () => {
  const refund = {
    display_id: 1042,
    first_name: "Asha",
    amount_paise: 45_000,
    payment_method: "razorpay" as const,
    utr: null,
    order_url: "https://artisankatha.example/order/tok.sig",
  }

  it("says an online refund has started, where it goes and how long it takes, never that it is instant", async () => {
    const content = refundInitiated.compose(refundInitiated.data.parse(refund))
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("We've started your ₹450 refund for order AK-1042")
    expect(content.preheader).toBe(
      "₹450 goes back to the account you paid from within 5 to 7 working days."
    )
    expect(content.heading).toBe("Your refund has started, Asha")
    expect(email.text).not.toMatch(/instant/i)
    expect(email.text).toMatchSnapshot("text")
  })

  it("gives a cash-on-delivery refund's UPI reference, as the transfer is already made", async () => {
    const content = refundInitiated.compose(
      refundInitiated.data.parse({ ...refund, payment_method: "cod", utr: "AXIS123456789012" })
    )
    const email = await renderEmail(content, FRAME)

    expect(email.subject).toBe("We've sent your ₹450 refund for order AK-1042")
    expect(content.preheader).toBe("₹450 sent to you by UPI. Its reference is AXIS123456789012.")
    expect(content.heading).toBe("We've sent your refund, Asha")
    expect(email.text).toContain(
      "We've sent ₹450 for order AK-1042 to you by UPI. Its reference (UTR) is AXIS123456789012, which your bank can look up."
    )
    expect(email.text).toContain("See your order https://artisankatha.example/order/tok.sig")
    expect(email.text).not.toContain("working days")
  })

  it("renders hostile values as text, and refuses data off its shape", async () => {
    const hostile = `<script>alert("x")</script>`
    const email = await renderEmail(
      refundInitiated.compose(refundInitiated.data.parse({ ...refund, first_name: hostile })),
      FRAME
    )
    expect(email.html).not.toMatch(/<script/i)
    expect(email.text).toContain(hostile)

    const { data: schema } = refundInitiated
    expect(schema.safeParse({ ...refund, amount_paise: 0 }).success).toBe(false)
    expect(schema.safeParse({ ...refund, payment_method: "cod", utr: null }).success).toBe(false)
    expect(schema.safeParse({ ...refund, order_url: "not a url" }).success).toBe(false)
  })

  // The store's own cases (ADR 0144, ADR 0145): the template the provider sends by its name, a
  // shopper whose account has no first name, an order link that isn't a web address, the 7-day line
  // under the order's link, and each wording's whole email, as HTML and plain text.
  it("is sent by its name, and greets an account with no first name without one", () => {
    expect(EMAIL_TEMPLATES["refund-initiated"]).toBe(refundInitiated)
    const online = refundInitiated.compose(
      refundInitiated.data.parse({ ...refund, first_name: "" })
    )
    expect(online.heading).toBe("Your refund has started")
    const cash = refundInitiated.compose(
      refundInitiated.data.parse({
        ...refund,
        first_name: "",
        payment_method: "cod",
        utr: "AXIS123456789012",
      })
    )
    expect(cash.heading).toBe("We've sent your refund")
  })

  it("refuses an order link that isn't a web address, and a cash refund's note that isn't a UTR as the cash provider takes it", () => {
    const { data: schema } = refundInitiated
    for (const order_url of ["javascript:alert(1)", "/order/tok.sig"]) {
      expect(schema.safeParse({ ...refund, order_url }).success).toBe(false)
    }
    for (const utr of ["", "asha@okaxis", "AXIS 123456789012", "Paid by UPI on Monday"]) {
      expect(schema.safeParse({ ...refund, payment_method: "cod", utr }).success).toBe(false)
    }
  })

  it.each([
    ["an online refund", {}],
    ["a cash-on-delivery refund", { payment_method: "cod", utr: "AXIS123456789012" }],
  ])(
    "says under the order's link that it works for 7 days and that Your orders has the order after that, for %s",
    async (_case, given) => {
      const { text } = await renderEmail(
        refundInitiated.compose(refundInitiated.data.parse({ ...refund, ...given })),
        FRAME
      )
      const link = "See your order https://artisankatha.example/order/tok.sig"

      expect(text).toContain(link)
      expect(text.slice(text.indexOf(link) + link.length).trimStart()).toMatch(
        /^The link works for 7 days\. After that, sign in to see it in Your orders\./
      )
    }
  )

  it.each([
    ["an online refund", {}],
    ["a cash-on-delivery refund", { payment_method: "cod", utr: "AXIS123456789012" }],
  ])("keeps its whole email for %s", async (_case, given) => {
    const email = await renderEmail(
      refundInitiated.compose(refundInitiated.data.parse({ ...refund, ...given })),
      FRAME
    )

    expect(await pretty(email.html)).toMatchSnapshot("html")
    expect(email.text).toMatchSnapshot("text")
  })
})
