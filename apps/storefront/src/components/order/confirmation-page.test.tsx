import { BUSINESS } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { redirect } from "next/navigation"

import { LOADER, whileItWaits } from "@/components/feedback/page-loader.fixtures"
import { readAccountEmail } from "@/lib/data/account"
import { readOrderView } from "@/lib/data/order"
import { codOrderView, orderView, packedOrderView } from "@/lib/order.fixtures"

import { ConfirmationContent, ConfirmationPage } from "./confirmation-page"

// The confirmation page (05 §8.11, §7.28; boards 4.16, 6.18 to 6.20;
// ADR-122, ADR-136, ADR-140), rendered as the server renders it with the
// order reader stubbed: the order from the order cookie under "Order
// placed", the chalk thanks with no name, the order number as the page's
// heading and the line under it, the timeline with each step's day or
// expected day, for cash on delivery the call's panel before and after the
// operator records it, the pieces with what is included, the address and
// the window, the payment, what happens next with its two ways to write,
// the sums with the total named for how it was paid, and the way back to
// the stall; a number that is not the cookie's order.
//
// The old store's confirmation-page.test.tsx. ADR 0101 changes what pinned the old page's way of
// reading its order: the page reads the signed-in account's order by its id, where the old one
// read the order cookie's, so the last case asks for an account with no such order, and for no
// session, which goes to Sign in. A photograph is a plain img (ADR 0060), so getImageProps stands
// in for next/image and an img carries its width and height. The email the head names is the
// account's, never the order's own (ADR 0139), so the account read is stubbed beside the order
// reader. The order note's link is the one in the confirmation email (ADR 0145).

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    CheckIcon: icon,
    CircleCheckIcon: icon,
    ExternalLinkIcon: icon,
    LinkIcon: icon,
    MailIcon: icon,
    MessageCircleIcon: icon,
  }
})
// getImageProps reads the build's image settings, which a test doesn't have: a stand-in hands back
// what it was asked for, as photograph.test.tsx's does.
vi.mock("next/image", () => ({
  getImageProps: (asked: Record<string, unknown>) => ({ props: asked }),
}))
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: { pathname: string } }) => (
    <a href={href.pathname} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
// Next's redirect throws, so the page stops where it is called.
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT")
  }),
}))
vi.mock("@/lib/data/order", () => ({ readOrderView: vi.fn(), SIGNED_OUT: "signed-out" }))
vi.mock("@/lib/data/account", () => ({ readAccountEmail: vi.fn() }))

const order = orderView()

const content = async (id: string) =>
  renderToStaticMarkup(await ConfirmationContent({ params: Promise.resolve({ id }) }))

/** The timeline's current step, by its words. */
const currentStep = (markup: string) =>
  markup.match(/<li aria-current="step"[^>]*>.*?<\/li>/)?.[0] ?? ""

beforeEach(() => {
  vi.mocked(readOrderView).mockResolvedValue(order)
  vi.mocked(readAccountEmail).mockResolvedValue("asha@example.com")
})

describe("ConfirmationPage", () => {
  // The store's own, in the place of the old file's skeleton (ADR 0159).
  it("shows the loader alone until the order is read", () => {
    const page = <ConfirmationPage params={Promise.resolve({ id: "1042" })} />
    expect(whileItWaits(page)).toBe(LOADER)
  })
})

describe("ConfirmationContent", () => {
  it("heads the order with Order placed, the chalk thanks with no name, its number and what it is", async () => {
    const markup = await content("1042")
    expect(markup).toContain("Order placed.")
    // The address is one word, which breaks rather than widen the notice (ADR-200).
    expect(markup).toContain(
      'emailed the details to <span class="wrap-anywhere">asha@example.com</span>.'
    )
    expect(markup).toContain(
      '<p lang="hi-Latn" class="font-hand text-chalk text-neem">Shukriya ji!</p>'
    )
    expect(markup).toMatch(/<h1 class="[^"]*text-display[^"]*">Order AK-1042<\/h1>/)
    expect(markup).toContain("3 pieces, ₹4,912.63, paid online, reaching you 7 to 11 October.")
    expect(markup).not.toContain("One quick call first")
  })

  // The store's own (ADR 0139): the confirmation goes to the account's email, whatever the order's
  // own says, and without the account's address the notice leaves it out while the order stands.
  it("names the account's email, never the order's own, and says Order placed alone without it", async () => {
    vi.mocked(readOrderView).mockResolvedValue(orderView({ email: "someone-else@example.com" }))
    const markup = await content("1042")
    expect(markup).toContain(
      'emailed the details to <span class="wrap-anywhere">asha@example.com</span>.'
    )
    expect(markup).not.toContain("someone-else@example.com")

    vi.mocked(readAccountEmail).mockResolvedValue(null)
    const unread = await content("1042")
    expect(unread).toContain('<p class="font-bold">Order placed.</p>')
    expect(unread).not.toContain("emailed")
    expect(unread).toMatch(/<h1 class="[^"]*text-display[^"]*">Order AK-1042<\/h1>/)
  })

  // The store's own (ADR 0193), in the owner's words: a crash can cost an order its confirmation, and
  // the follow-up job sends it minutes later.
  it("says that the details come soon while the confirmation is still to go, and claims no email when none comes", async () => {
    vi.mocked(readOrderView).mockResolvedValue(orderView({ confirmation: "soon" }))
    const waits = await content("1042")
    expect(waits).toContain(
      '<span class="font-bold">Order placed.</span> We&#x27;ll email the details to <span class="wrap-anywhere">asha@example.com</span> soon.'
    )
    expect(waits).not.toContain("emailed")

    vi.mocked(readOrderView).mockResolvedValue(orderView({ confirmation: "none" }))
    const none = await content("1042")
    expect(none).toContain('<p class="font-bold">Order placed.</p>')
    expect(none).not.toMatch(/email(ed)? the details/)
  })

  it("draws the timeline with the day the order was placed and the days the rest are expected, packing current", async () => {
    const markup = await content("1042")
    expect(markup).toContain('<ol aria-label="Your order&#x27;s progress"')
    expect(markup).toContain("Saturday 3 October")
    expect(currentStep(markup)).toContain("Packed")
    expect(currentStep(markup)).toContain("By Monday 5 October")
    expect(markup).toContain("Leaves by Monday 5 October")
    expect(markup).toContain("Expected 7 to 11 October")
  })

  it("lists the pieces with what is included, the delivery, the payment and the sums with the total paid", async () => {
    const markup = await content("1042")
    expect(markup).toContain("Kantha stole, indigo")
    expect(markup).toContain('href="/products/kantha-stole-indigo"')
    expect(markup).toContain("1 piece. One stole. Blouse piece not included.")
    expect(markup).toContain("Size: Large. 2 pieces.")
    expect(markup).toMatch(
      /<img src="https:\/\/media.example\/stole.webp" alt="The stole spread out" width="64" height="80"/
    )
    // The head's photographs repeat the pieces' own, so a screen reader passes them by.
    expect(markup).toMatch(
      /<img src="https:\/\/media.example\/stole.webp" alt="" width="144" height="180"/
    )
    // The lead and the timeline give the days, so Delivery holds the address alone.
    expect(markup).not.toContain("Your order leaves by")
    expect(markup).toMatch(/<h2[^>]*>Delivery<\/h2><address[^>]*><span class="block">/)
    expect(markup).toContain("Opposite the lake")
    expect(markup).toContain("Kolkata, West Bengal 700029")
    expect(markup).toMatch(/<h2[^>]*>Payment<\/h2><p[^>]*>Online payment\.<\/p>/)
    expect(markup).toContain("<dt>Discount</dt><dd")
    expect(markup).toContain("−₹187.37")
    expect(markup).toContain("<dt>Total paid</dt><dd")
    // The store's own line: GST sits inside every price (ADR 0117).
    expect(markup).toMatch(/<\/dl><p[^>]*>Prices include taxes\.<\/p><\/section>/)
  })

  it("says what happens next, with the two ways to write and the order's link, and the way back to the stall", async () => {
    const markup = await content("1042")
    expect(markup).toContain(
      "You can cancel until your order is packed, or ask for a return once it arrives. Write to us with order number AK-1042"
    )
    expect(markup).toContain(BUSINESS.support.hours)
    expect(markup).toMatch(/<a href="mailto:[^"]+\?subject=Order%20AK-1042"[^>]*>.*Email us<\/a>/)
    expect(markup).toMatch(
      /<a href="https:\/\/wa.me\/917477793196\?text=Order%20AK-1042%3A%20"[^>]*>.*WhatsApp us<\/a>/
    )
    expect(markup).toContain("Come back to this order any time")
    expect(markup).toContain(
      "The confirmation email carries a link to this order. It works for 7 days."
    )
    expect(markup).toMatch(/<a href="\/shop"[^>]*>Keep browsing the stall<\/a>/)
  })

  it("asks a cash-on-delivery shopper for one quick call first, with the call as the current step, and to pay the courier", async () => {
    vi.mocked(readOrderView).mockResolvedValue(codOrderView(null))
    const markup = await content("1042")
    expect(markup).toContain("One quick call first")
    expect(markup).toContain(
      "We&#x27;ll call or WhatsApp +91 98765 43210 to confirm this order. Your parcel leaves once you&#x27;ve said yes."
    )
    expect(currentStep(markup)).toContain("Confirmed with you")
    expect(currentStep(markup)).toContain("By phone or WhatsApp, before we pack")
    expect(markup).toContain("Pay ₹4,912.63 in cash at the door.")
    expect(markup).toMatch(/<h2[^>]*>Payment<\/h2><p[^>]*>Cash on delivery\.<\/p>/)
    expect(markup).toContain("<dt>Pay on delivery</dt><dd")
    expect(markup).toMatch(/<p[^>]*>Prices include taxes\.<\/p><\/section>/)
  })

  it("thanks the shopper for the call once the operator has recorded it, the call done with its day and packing current", async () => {
    vi.mocked(readOrderView).mockResolvedValue(codOrderView("2026-10-04T06:30:00.000Z"))
    const markup = await content("1042")
    expect(markup).not.toContain("One quick call first")
    expect(markup).toContain("Thanks for confirming on 4 October.")
    expect(markup).toContain("Keep ₹4,912.63 ready for the courier.")
    expect(markup).toMatch(/Confirmed with you<span class="sr-only">, done<\/span>/)
    expect(markup).toContain("Sunday 4 October")
    expect(currentStep(markup)).toContain("Packed")
  })

  it("says a cancelled order is cancelled, with no Order placed, no thanks, no timeline and no call", async () => {
    vi.mocked(readOrderView).mockResolvedValue({ ...codOrderView(null), stage: "cancelled" })
    const markup = await content("1042")
    expect(markup).toContain("This order is cancelled.")
    expect(markup).not.toContain("Order placed.")
    expect(markup).not.toContain("Shukriya ji!")
    expect(markup).not.toContain("<ol")
    expect(markup).not.toContain("One quick call first")
  })

  // The store's own (ADR 0145): "What happens next" says the order can still be cancelled, so it
  // shows only while it can. The order note names Your orders, which keeps the order for good.
  it("says what happens next only while the order can still be cancelled, and names Your orders in the order note", async () => {
    for (const later of [
      orderView({ stage: "cancelled" }),
      { ...codOrderView(null), stage: "cancelled" as const },
      packedOrderView(),
    ]) {
      vi.mocked(readOrderView).mockResolvedValue(later)
      const markup = await content("1042")
      expect(markup).not.toContain("What happens next")
      expect(markup).not.toContain("You can cancel")
      expect(markup).not.toContain("We pack your order")
      expect(markup).toContain("Come back to this order any time")
      expect(markup).toMatch(/<a href="\/shop"[^>]*>Keep browsing the stall<\/a>/)
    }
    vi.mocked(readOrderView).mockResolvedValue(order)
    expect(await content("1042")).toContain(
      "It&#x27;s always in Your orders. The confirmation email carries a link to this order. It works for 7 days."
    )
  })

  it("keeps a cancelled online order's total at what was charged, with its refund on its own line under it and in the sentence", async () => {
    vi.mocked(readOrderView).mockResolvedValue(
      orderView({
        stage: "cancelled",
        refunds: [{ amount_paise: 491_263 as never, started_on: "2026-10-31" }],
      })
    )
    const markup = await content("1042")
    expect(markup).toMatch(
      /<dt>Total, cancelled<\/dt><dd[^>]*>₹4,912.63<\/dd><\/div><div[^>]*><dt>Refund started 31\u{a0}October<\/dt><dd[^>]*>−₹4,912.63<\/dd><\/div><\/dl>/u
    )
    expect(markup).toContain(
      "We&#x27;ve started a refund of everything you paid, ₹4,912.63, back to the account you paid from."
    )
  })

  it("grants nothing to an order the account doesn't hold, and sends a visitor with no session to Sign in", async () => {
    vi.mocked(readOrderView).mockResolvedValue(null)
    const markup = await content("1042")
    expect(markup).toContain("This order isn&#x27;t in the account you&#x27;re signed in to.")
    expect(markup).toMatch(/<h1 class="[^"]*">Your order<\/h1>/)
    expect(markup).not.toContain("1042")
    vi.mocked(readOrderView).mockResolvedValue("signed-out")
    await expect(content("order_01KCQ8ZK4Y3M2N6P7R9S0T1V2W")).rejects.toThrow("NEXT_REDIRECT")
    expect(redirect).toHaveBeenCalledWith(
      "/login/ended?next=%2Forder%2Fconfirmed%2Forder_01KCQ8ZK4Y3M2N6P7R9S0T1V2W"
    )
  })
})
