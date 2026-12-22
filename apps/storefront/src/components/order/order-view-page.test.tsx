import { BUSINESS, type OrderViewDTO } from "@artisankatha/shared"
import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AccountOrder } from "@/components/account/account-order-page"
import { LOADER, whileItWaits } from "@/components/feedback/page-loader.fixtures"
import { readAccountOrder } from "@/lib/data/account"
import { readOrderViewFromCookie } from "@/lib/data/order"
import {
  codOrderView,
  deliveredOrderView,
  orderView,
  packedOrderView,
  shippedOrderView,
} from "@/lib/order.fixtures"

import { OrderViewContent, OrderViewPage } from "./order-link-page"

// An order's page (05 §8.12, §7.28; boards 4.17, 5.13, 6.21; 04 E.4.9;
// ADR-176, ADR-322), rendered as the server renders it with its reads
// stubbed: through the order link, from the order cookie, and on the
// account, whose page renders the same order view. The head: the order's
// number, the line saying when it was placed, how it is paid, its pieces
// and its total, and the next step, the same through the order link and on
// the account at every row of its table, with "Review your pieces" on the
// account alone; the timeline folded under it as "Every step", with the
// fulfilment's days and the courier's tracking page, AWB and last scan on
// the way, and none once cancelled. Then the record (ADR-328): the pieces
// without the listing's not-included notes; Delivery, Payment with the
// sums and the total named as the order stands, and Invoice, issued or not
// yet, as three cards; on the order link's page the note that every email
// carries a fresh link; and last how to ask for a cancellation or a return
// as the order stands, each rule said once on the page, with the two ways
// to write; no way back to the stall. And a visitor without the cookie,
// whom it points to the newest email.
//
// The old store's file (ADR 0136, ADR 0145). Its changes: the order link's page is
// order-link-page.tsx's, beside the account's account-order-page.tsx; the order cookie's read is
// readOrderViewFromCookie, since readOrderView reads the account's order by its id (ADR 0101); the
// pages take their address's query, where Download invoice comes back saying the download failed
// (ADR 0140), so the loader's case and the content's calls pass an empty one. Each line's review
// on the account waits for slice 73 (ADR 0011). A photograph is a plain img (ADR 0060).

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    BanIcon: icon,
    CheckIcon: icon,
    ChevronDownIcon: icon,
    CircleAlertIcon: icon,
    CircleCheckIcon: icon,
    ClockIcon: icon,
    ExternalLinkIcon: icon,
    FileTextIcon: icon,
    InfoIcon: icon,
    LinkIcon: icon,
    MailIcon: icon,
    MapPinIcon: icon,
    MessageCircleIcon: icon,
    ShoppingBagIcon: icon,
    TruckIcon: icon,
    UserRoundIcon: icon,
  }
})
vi.mock("next/image", () => ({
  getImageProps: (asked: Record<string, unknown>) => ({ props: asked }),
}))
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string | { pathname: string }
    children: ReactNode
  }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/navigation", () => ({ notFound: vi.fn() }))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/order", () => ({ readOrderViewFromCookie: vi.fn() }))
// The account's frame posts Sign out, whose module reaches the server-only request wrapper.
vi.mock("@/lib/actions/account", () => ({ signOut: "/sign-out" }))
vi.mock("@/lib/data/account", () => ({
  readAccountOrder: vi.fn(),
  readForAccount: vi.fn(async (_here: string, read: (session: unknown) => unknown) =>
    read({ token: "jwt", customerId: "cus_1" })
  ),
}))

/** The account's page for the order the account's order route answers, with the page's query. */
const accountPage = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(
    await AccountOrder({
      params: Promise.resolve({ id: "order_03" }),
      searchParams: Promise.resolve(query),
    })
  )

const content = async () =>
  renderToStaticMarkup(await OrderViewContent({ searchParams: Promise.resolve({}) }))

/** The order link's page for an order. */
const throughTheLink = async (order: OrderViewDTO) => {
  vi.mocked(readOrderViewFromCookie).mockResolvedValue(order)
  return content()
}

/**
 * The account's page for an order, as the account's order route answers it. Each line's review
 * comes with slice 73, so the reviews a test gives wait with it.
 */
const onTheAccount = async (order: OrderViewDTO) => {
  vi.mocked(readAccountOrder).mockResolvedValue(order)
  return accountPage()
}

/** The account's page for an order, with a query in its address. */
const onTheAccountAt = async (order: OrderViewDTO, query: Record<string, string>) => {
  vi.mocked(readAccountOrder).mockResolvedValue(order)
  return accountPage(query)
}

/** Markup's words as a buyer reads them: no tags, the apostrophes as typed. */
const read = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'")

/** The next step card as a buyer reads it: its title, its words under it, and its one action, if any. */
function nextStep(markup: string) {
  const card = markup.match(/<section aria-labelledby="next-step"[^>]*>(.*?)<\/section>/)?.[1]
  if (card === undefined) return null
  const body = card.match(/<p[^>]*>(.*?)<\/p>/)?.[1]
  const action = card.match(/<a ([^>]*)>(.*?)<\/a>/)
  return {
    title: read(card.match(/<h2 id="next-step"[^>]*>(.*?)<\/h2>/)?.[1] ?? ""),
    body: body === undefined ? null : read(body),
    action: action
      ? {
          words: read(action[2]!),
          href: action[1]!.match(/href="([^"]*)"/)?.[1],
          newTab: action[1]!.includes('target="_blank"'),
        }
      : null,
  }
}

/** One of the record's three cards (05 §8.12, ADR-328), by its heading: the words under it as a buyer reads them, and its links. */
function card(markup: string, name: "Delivery" | "Payment" | "Invoice") {
  const section = markup.match(
    new RegExp(
      `<section aria-labelledby="([^"]+)"[^>]*><h2 id="\\1"[^>]*>${name}</h2>(.*?)</section>`
    )
  )?.[2]
  if (section === undefined) return null
  return {
    words: read(section.replace(/<\/(p|span|dt|dd|div)>/g, "$& "))
      .replace(/ {2,}/g, " ")
      .trim(),
    links: [...section.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(
      ([, href, words]) => ({ href, words: read(words!) })
    ),
  }
}

/** Where a part of the record starts on the page, by its heading's words. */
const at = (markup: string, heading: string) => markup.indexOf(`>${heading}</h2>`)

/** The timeline folded under the next step: the disclosure and what it holds. */
const everyStep = (markup: string) => markup.match(/<details[^>]*>.*?<\/details>/)?.[0] ?? ""

/** The timeline's current step, by its words. */
const currentStep = (markup: string) =>
  markup.match(/<li aria-current="step"[^>]*>.*?<\/li>/)?.[0] ?? ""

/** The order as it reads when the courier gave no promise. */
const withoutPromise = (order: OrderViewDTO): OrderViewDTO => ({
  ...order,
  promise: null,
  steps: order.steps.map((step) => ({ ...step, expected: null })),
})

const NBSP = "\u{a0}"
const TRACK = {
  words: "Track the parcel, on the courier's site",
  href: "https://shiprocket.co/tracking/123456789012",
  newTab: true,
}
const CALLED = "2026-10-04T05:00:00.000Z"

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-10-06T04:00:00.000Z") })
  vi.mocked(readOrderViewFromCookie).mockResolvedValue(packedOrderView())
})

describe("OrderViewPage", () => {
  // The store's own, in the place of the old file's skeleton (ADR 0159).
  it("shows the loader alone until the order is read", () => {
    expect(whileItWaits(<OrderViewPage searchParams={Promise.resolve({})} />)).toBe(LOADER)
  })
})

describe("OrderViewContent", () => {
  it("heads the order with its number and the placed line, with no status pill and no aside", async () => {
    const markup = await content()
    expect(markup).toMatch(/<h1[^>]*>Order AK-1042<\/h1>/)
    expect(markup).toContain("Placed Saturday 3\u{a0}October, paid online. 3 pieces, ₹4,912.63.")
    expect(markup).not.toContain("data-order-status")
    expect(markup).not.toContain('lang="hi-Latn"')
    vi.mocked(readOrderViewFromCookie).mockResolvedValue(codOrderView(null))
    expect(await content()).toContain(
      "Placed Saturday 3\u{a0}October, cash on delivery. 3 pieces, ₹4,912.63."
    )
  })

  it("folds the timeline under the next step as Every step, closed, with the fulfilment's days and the parcel's way", async () => {
    vi.mocked(readOrderViewFromCookie).mockResolvedValue(shippedOrderView())
    const markup = await content()
    const folded = everyStep(markup)
    expect(folded).toMatch(/^<details(?![^>]* open)[^>]*><summary[^>]*>Every step<svg/)
    expect(folded).toContain('<ol aria-label="Your order&#x27;s progress"')
    expect(folded).toMatch(/Packed<span class="sr-only">, done<\/span>/)
    expect(currentStep(folded)).toContain("At your door")
    expect(folded).toMatch(
      /<a href="https:\/\/shiprocket.co\/tracking\/123456789012"[^>]*target="_blank"[^>]*>Track the <span[^>]*>parcel/
    )
    expect(folded).toContain("AWB 123456789012")
    expect(folded).toContain("In transit, Tuesday 6\u{a0}October")
    // The timeline is the page's one list of steps, and it comes after the next step.
    expect(markup.match(/<ol /g)).toHaveLength(1)
    expect(markup.indexOf("<details")).toBeGreaterThan(
      markup.indexOf('aria-labelledby="next-step"')
    )
  })

  it("says what each line ordered without the listing's not-included notes, through the order link and on the account", async () => {
    const made = orderView({
      items: [
        {
          ...orderView().items[0]!,
          made_to_order: true,
          included: [
            "One bedspread (with two pillow covers). Bolster and cushions not included.",
            "Colours vary from the photographs; the stand is not included.",
          ],
        },
        orderView().items[1]!,
      ],
    })
    for (const markup of [await throughTheLink(made), await onTheAccount(made)]) {
      expect(markup).toContain("Kantha stole, indigo")
      expect(markup).toContain('href="/products/kantha-stole-indigo"')
      expect(read(markup)).toContain(
        "1 piece, made to order. One bedspread (with two pillow covers)."
      )
      expect(read(markup)).toContain("Size: Large. 2 pieces.")
      expect(markup).not.toMatch(/not included/i)
    }
    // The stole's own words: its one listing note goes, what it is stays.
    expect(read(await throughTheLink(orderView()))).toMatch(/1 piece\. One stole\.(?! Blouse)/)
  })

  it("sets Delivery, Payment and Invoice as three cards after the pieces, through the order link and on the account", async () => {
    for (const markup of [await throughTheLink(orderView()), await onTheAccount(orderView())]) {
      // The pieces, then the three cards in their order, then the help section.
      expect(at(markup, "What you ordered")).toBeGreaterThan(-1)
      expect(at(markup, "What you ordered")).toBeLessThan(at(markup, "Delivery"))
      expect(at(markup, "Delivery")).toBeLessThan(at(markup, "Payment"))
      expect(at(markup, "Payment")).toBeLessThan(at(markup, "Invoice"))
      expect(at(markup, "Invoice")).toBeLessThan(at(markup, "Need help with this order?"))
      // Delivery: the address the order went to, a line each.
      expect(card(markup, "Delivery")?.words).toBe(
        "Asha Sen 12 Lake Road Southern Avenue Opposite the lake Kolkata, West Bengal 700029 +91 98765 43210"
      )
      // Payment: the summary's rows and the total, named as the order stands, and the tax note.
      expect(card(markup, "Payment")?.words).toBe(
        "Subtotal ₹5,100 Discount −₹187.37 Delivery Free Total paid ₹4,912.63 Prices include taxes."
      )
      // The Payment card is the page's one statement of the sums.
      expect(markup).not.toContain("Order summary")
    }
  })

  it("names the Payment card's total as the order stands, and leaves what a cancelled order owes to the next step", async () => {
    expect(card(await throughTheLink(codOrderView(null)), "Payment")?.words).toContain(
      "Pay on delivery ₹4,912.63"
    )
    expect(
      card(await throughTheLink(deliveredOrderView({ payment_method: "cod" })), "Payment")?.words
    ).toContain("Paid in cash ₹4,912.63")
    const cancelled = await throughTheLink(orderView({ stage: "cancelled" }))
    expect(card(cancelled, "Payment")?.words).toBe(
      "Subtotal ₹5,100 Discount −₹187.37 Delivery Free Total, cancelled ₹4,912.63 Prices include taxes."
    )
    expect(read(cancelled).match(/We've started a refund/g)).toHaveLength(1)
    expect(nextStep(cancelled)?.body).toContain("We've started a refund of everything you paid")
  })

  it("keeps the Payment card's total at what was charged and names each refund on its own line under it, through the order link and on the account", async () => {
    const refunded = deliveredOrderView({
      refunds: [{ amount_paise: 10_000 as never, started_on: "2026-10-31" }],
    })
    for (const markup of [await throughTheLink(refunded), await onTheAccount(refunded)]) {
      expect(card(markup, "Payment")?.words).toBe(
        `Subtotal ₹5,100 Discount −₹187.37 Delivery Free Total paid ₹4,912.63 Refund started 31${NBSP}October −₹100 Prices include taxes.`
      )
      expect(read(markup)).toContain("3 pieces, ₹4,912.63.")
    }
    const cancelled = await throughTheLink(
      orderView({
        stage: "cancelled",
        refunds: [{ amount_paise: 491_263 as never, started_on: "2026-10-31" }],
      })
    )
    expect(card(cancelled, "Payment")?.words).toBe(
      `Subtotal ₹5,100 Discount −₹187.37 Delivery Free Total, cancelled ₹4,912.63 Refund started 31${NBSP}October −₹4,912.63 Prices include taxes.`
    )
    expect(nextStep(cancelled)?.body).toContain(
      "We've started a refund of everything you paid, ₹4,912.63, back to the account you paid from."
    )
  })

  it("says in the Delivery card when the delivery date will come, while a placed order has no promise", async () => {
    expect(card(await throughTheLink(withoutPromise(orderView())), "Delivery")?.words).toMatch(
      /^We'll email you the delivery date once your order is packed\. Asha Sen 12 Lake Road/
    )
    expect(card(await throughTheLink(orderView()), "Delivery")?.words).not.toContain("We'll email")
  })

  it("offers the invoice as a download in its card once it is issued, says when it is cancelled, and says it is not issued yet before", async () => {
    expect(card(await throughTheLink(packedOrderView()), "Invoice")).toEqual({
      words: `AK/26-27/000123, issued on 5${NBSP}October. Download invoice`,
      links: [{ href: "/order/view/invoice", words: "Download invoice" }],
    })
    expect(card(await onTheAccount(packedOrderView()), "Invoice")?.links).toEqual([
      { href: "/account/orders/order_03/invoice", words: "Download invoice" },
    ])
    const cancelled = packedOrderView({
      invoice: { ...packedOrderView().invoice!, status: "cancelled" },
    })
    expect(card(await throughTheLink(cancelled), "Invoice")?.words).toBe(
      `AK/26-27/000123, issued on 5${NBSP}October, cancelled. Download invoice`
    )
    for (const placed of [await throughTheLink(orderView()), await onTheAccount(orderView())]) {
      expect(card(placed, "Invoice")).toEqual({
        words: "We'll issue it when we pack your order.",
        links: [],
      })
      expect(placed).not.toContain("/invoice")
    }
  })

  it("says why a cancelled order has no invoice, and offers no download", async () => {
    const cancelled = await onTheAccount(orderView({ stage: "cancelled" }))
    expect(card(cancelled, "Invoice")).toEqual({
      words: "No invoice: the order was cancelled before it was packed.",
      links: [],
    })
    expect(cancelled).not.toContain("/invoice")
  })

  it("says over Download invoice that a download failed, announced, only while the address says so and the invoice is issued", async () => {
    const failed = await onTheAccountAt(packedOrderView(), { invoice: "failed" })
    expect(card(failed, "Invoice")).toEqual({
      words: `AK/26-27/000123, issued on 5${NBSP}October. We couldn't get your invoice Try again in a minute. Download invoice`,
      links: [{ href: "/account/orders/order_03/invoice", words: "Download invoice" }],
    })
    // The notice is an alert, and takes the focus as the page lands, so it is heard and in view.
    expect(failed).toMatch(
      /<div data-slot="notice" role="alert" class="[^"]*bg-rani-soft[^"]*" tabindex="-1" autofocus="">/
    )
    expect(failed.match(/role="alert"/g)).toHaveLength(1)

    for (const quiet of [
      await onTheAccount(packedOrderView()),
      await onTheAccountAt(packedOrderView(), { invoice: "other" }),
      await onTheAccountAt(orderView(), { invoice: "failed" }),
      await onTheAccountAt(orderView({ stage: "cancelled" }), { invoice: "failed" }),
    ]) {
      expect(quiet).not.toContain("We couldn&#x27;t get your invoice")
      expect(quiet).not.toContain('role="alert"')
    }
  })

  it("keeps the note that every email carries a fresh link on the order link's page, ends both pages with the help section, and offers no way back to the stall", async () => {
    const link = await throughTheLink(packedOrderView())
    expect(link).toContain("This link works for 7 days from your latest email")
    expect(link).toContain("Every email about this order carries a fresh link to this page.")
    // Checking out needs an account (ADR-226): the page never says otherwise.
    expect(link).not.toContain("No account needed")
    expect(at(link, "Invoice")).toBeLessThan(link.indexOf("This link works"))
    expect(link.indexOf("This link works")).toBeLessThan(at(link, "Need help with this order?"))
    const account = await onTheAccount(packedOrderView())
    expect(account).not.toContain("This link works")
    for (const markup of [link, account]) {
      expect(markup).not.toContain("Keep browsing the stall")
      expect(markup).not.toContain('href="/shop"')
      // The help section comes last: nothing follows its two ways to write.
      expect(markup).toMatch(/Email us<\/a><\/div><\/div>(<\/div>)*$/)
    }
  })

  it("says how to ask for a cancellation or a return as the order stands, with the two ways to write", async () => {
    const markup = await content()
    expect(markup).toContain("Need help with this order?")
    expect(markup).toContain("It&#x27;s packed, so you can&#x27;t cancel it now.")
    expect(markup).toContain(
      "After delivery, you can return a piece within 7 days and we&#x27;ll pick it up free."
    )
    expect(markup).toContain(
      `Message us with order number AK-1042. We&#x27;re here ${BUSINESS.support.hours}.`
    )
    expect(markup).toMatch(/<a href="mailto:[^"]+\?subject=Order%20AK-1042"[^>]*>.*Email us<\/a>/)
    expect(markup).toMatch(
      /<a href="https:\/\/wa.me\/\d*\?text=Order%20AK-1042%3A%20"[^>]*>.*WhatsApp us<\/a>/
    )
  })

  it.skip("slice 73: opens the return window on the day the operator marks the order delivered, and says it once on the page", async () => {
    vi.setSystemTime(new Date("2026-10-12T04:00:00.000Z"))
    const window = `You can ask to return a piece until Sunday 18${NBSP}October and we'll pick it up free.`
    const markup = await throughTheLink(deliveredOrderView())
    expect(everyStep(markup)).toMatch(/At your door<span class="sr-only">, done<\/span>/)
    // The next step says it, so the help section leaves it out and says how to write.
    expect(nextStep(markup)?.body).toBe(window)
    expect(read(markup).split(window)).toHaveLength(2)
    expect(read(markup)).toContain(
      `Need help with this order?Message us with order number AK-1042. We're here ${BUSINESS.support.hours}.`
    )
    // Where the next step asks for reviews instead, the help section says it.
    // @ts-expect-error slice 73 brings each line's review
    const reviewing = read(await onTheAccount(deliveredOrderView(), [{ state: "can_write" }]))
    expect(reviewing.split(window)).toHaveLength(2)
    expect(reviewing.indexOf(window)).toBeGreaterThan(
      reviewing.indexOf("Need help with this order?")
    )
  })

  it("folds no timeline under a cancelled order's next step", async () => {
    vi.mocked(readOrderViewFromCookie).mockResolvedValue(orderView({ stage: "cancelled" }))
    const markup = await content()
    expect(nextStep(markup)?.title).toBe("Cancelled")
    expect(markup).not.toContain("Every step")
    expect(markup).not.toContain("<details")
    expect(markup).not.toContain("<ol")
  })

  it("names a cancelled cash-on-delivery order's total as cancelled, with nothing to pay and no cash asked for", async () => {
    vi.mocked(readOrderViewFromCookie).mockResolvedValue({
      ...codOrderView(null),
      stage: "cancelled",
    })
    const markup = await content()
    expect(markup).toContain("<dt>Total, cancelled</dt><dd")
    expect(markup).toContain("Nothing to pay.")
    expect(markup).not.toContain("Pay on delivery")
    expect(markup).not.toMatch(/in cash|ready for the courier/)
  })

  it("names a cancelled online order's total as cancelled, with the refund of all of it", async () => {
    vi.mocked(readOrderViewFromCookie).mockResolvedValue(orderView({ stage: "cancelled" }))
    const markup = await content()
    expect(markup).toContain("<dt>Total, cancelled</dt><dd")
    expect(markup).toContain(
      "We&#x27;ve started a refund of everything you paid, ₹4,912.63, back to the account you paid from. It should reach you within 5 to 7 working days of the cancellation."
    )
    expect(markup).not.toContain("Total paid")
  })

  it("names a delivered cash-on-delivery order's total as paid in cash, as its door step says", async () => {
    vi.mocked(readOrderViewFromCookie).mockResolvedValue(
      deliveredOrderView({ payment_method: "cod" })
    )
    const markup = await content()
    expect(markup).toContain("<dt>Paid in cash</dt><dd")
    expect(markup).toContain("Sunday 11 October. Paid ₹4,912.63 in cash.")
    expect(markup).not.toMatch(/Pay on delivery|in cash at the door/)
  })

  it("points a visitor without the cookie to the newest email, and grants nothing", async () => {
    vi.mocked(readOrderViewFromCookie).mockResolvedValue(null)
    const markup = await content()
    expect(markup).toMatch(/<h1 class="[^"]*">Your order<\/h1>/)
    expect(markup).toContain("This link has run out, or it was opened in another browser.")
    expect(markup).toMatch(/<a href="\/help"[^>]*>Help and contact<\/a>/)
    expect(markup).not.toContain("1042")
  })
})

// The store's own (ADR 0145): every order of the account stays in Your orders, so a link that has
// run out is never a dead end.
describe("a visitor without the cookie", () => {
  it("is told to open the newest email's link or sign in to Your orders, with both ways out", async () => {
    vi.mocked(readOrderViewFromCookie).mockResolvedValue(null)
    const markup = await content()
    expect(read(markup)).toContain(
      "This link has run out, or it was opened in another browser. Open the link in the newest email about your order, or sign in to see it in Your orders."
    )
    expect(markup).toMatch(
      /<a href="\/account"[^>]*>Your orders<\/a><a href="\/help"[^>]*>Help and contact<\/a>/
    )
  })
})

describe("the next step", () => {
  beforeEach(() => vi.setSystemTime(new Date("2026-10-12T04:00:00.000Z")))

  const ROWS: readonly (readonly [
    string,
    OrderViewDTO,
    Readonly<{ title: string; body: string | null; action: typeof TRACK | null }>,
  ])[] = [
    [
      "a cancelled order paid online: the refund, and to write if it wasn't asked for",
      orderView({ stage: "cancelled" }),
      {
        title: "Cancelled",
        body: "We've started a refund of everything you paid, ₹4,912.63, back to the account you paid from. It should reach you within 5 to 7 working days of the cancellation. If you didn't ask for this, message us with order number AK-1042.",
        action: null,
      },
    ],
    [
      "a cancelled cash-on-delivery order: nothing to pay, and to write if it wasn't asked for",
      { ...codOrderView(null), stage: "cancelled" },
      {
        title: "Cancelled",
        body: "Nothing to pay. If you didn't ask for this, message us with order number AK-1042.",
        action: null,
      },
    ],
    [
      "a delivered order with nothing to review: its day, and the return window's last day",
      deliveredOrderView(),
      {
        title: `Delivered 11${NBSP}October`,
        body: `You can ask to return a piece until Sunday 18${NBSP}October and we'll pick it up free.`,
        action: null,
      },
    ],
    [
      "a delivered cash-on-delivery order: no cash asked for",
      deliveredOrderView({ payment_method: "cod", cod_confirmed_at: CALLED }),
      {
        title: `Delivered 11${NBSP}October`,
        body: `You can ask to return a piece until Sunday 18${NBSP}October and we'll pick it up free.`,
        action: null,
      },
    ],
    [
      "a cash-on-delivery order before the phone confirmation: the call, the window and the cash",
      codOrderView(null),
      {
        title: "We'll call to confirm",
        body: `We'll call or WhatsApp +91 98765 43210 before we pack. It reaches you 7 to 11${NBSP}October. Pay ₹4,912.63 in cash at the door.`,
        action: null,
      },
    ],
    [
      "a cash-on-delivery order before the phone confirmation, without a promise",
      withoutPromise(codOrderView(null)),
      {
        title: "We'll call to confirm",
        body: "We'll call or WhatsApp +91 98765 43210 before we pack. Pay ₹4,912.63 in cash at the door.",
        action: null,
      },
    ],
    [
      "a packed order with the courier's tracking page: Packed, and Track the parcel",
      packedOrderView(),
      { title: "Packed", body: `Reaching you 7 to 11${NBSP}October.`, action: TRACK },
    ],
    [
      "a packed cash-on-delivery order: the cash at the end",
      packedOrderView({ payment_method: "cod", cod_confirmed_at: CALLED }),
      {
        title: "Packed",
        body: `Reaching you 7 to 11${NBSP}October. Pay ₹4,912.63 in cash at the door.`,
        action: TRACK,
      },
    ],
    [
      "a packed order without a promise: Track the parcel alone",
      withoutPromise(packedOrderView()),
      { title: "Packed", body: null, action: TRACK },
    ],
    [
      "an order on its way: On its way, and Track the parcel",
      shippedOrderView(),
      { title: "On its way", body: `Reaching you 7 to 11${NBSP}October.`, action: TRACK },
    ],
    [
      "a placed order: Placed, and the window",
      orderView(),
      { title: "Placed", body: `Reaching you 7 to 11${NBSP}October.`, action: null },
    ],
    [
      "a placed cash-on-delivery order once the call is recorded: the window and the cash",
      codOrderView(CALLED),
      {
        title: "Placed",
        body: `Reaching you 7 to 11${NBSP}October. Pay ₹4,912.63 in cash at the door.`,
        action: null,
      },
    ],
    [
      "a placed order without a promise: Placed alone",
      withoutPromise(orderView()),
      { title: "Placed", body: null, action: null },
    ],
  ]

  it.each(ROWS)("says %s, through the order link and on the account", async (_, order, step) => {
    expect(nextStep(await throughTheLink(order))).toEqual(step)
    expect(nextStep(await onTheAccount(order))).toEqual(step)
  })

  it.skip("slice 73: asks on the account how delivered pieces turned out, a declined review counted, with Review your pieces to them", async () => {
    // @ts-expect-error slice 73 brings each line's review
    const markup = await onTheAccount(deliveredOrderView(), [
      { state: "can_write" },
      { state: "declined", reason: "it shared contact details" },
    ])
    expect(nextStep(markup)).toEqual({
      title: `Delivered 11${NBSP}October`,
      body: "How did they turn out? 2 pieces waiting for your review.",
      action: { words: "Review your pieces", href: "#what-you-ordered", newTab: false },
    })
    // The pieces are where the action goes.
    expect(markup).toMatch(/<div id="what-you-ordered"[^>]*><h2[^>]*>What you ordered<\/h2>/)

    // @ts-expect-error slice 73 brings each line's review
    const one = await onTheAccount(deliveredOrderView(), [
      { state: "can_write" },
      // @ts-expect-error slice 73 brings the review fixtures
      { state: "published", handle: "sabai-basket", ...SENT_REVIEW },
    ])
    expect(nextStep(one)?.body).toBe("How did they turn out? 1 piece waiting for your review.")
  })

  it.skip("slice 73: says the return window once every delivered piece's review is sent, and never offers a review through the order link", async () => {
    const window = `You can ask to return a piece until Sunday 18${NBSP}October and we'll pick it up free.`
    // @ts-expect-error slice 73 brings each line's review
    const sent = await onTheAccount(deliveredOrderView(), [
      // @ts-expect-error slice 73 brings the review fixtures
      { state: "published", handle: "kantha-stole-indigo", ...SENT_REVIEW },
      // @ts-expect-error slice 73 brings the review fixtures
      { state: "waiting", ...SENT_REVIEW },
    ])
    expect(nextStep(sent)).toMatchObject({ body: window, action: null })

    const link = await throughTheLink(deliveredOrderView())
    expect(nextStep(link)).toMatchObject({ body: window, action: null })
    expect(link).not.toContain("Review your pieces")
  })
})
