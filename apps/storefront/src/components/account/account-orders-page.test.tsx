import type { OrderViewDTO } from "@artisankatha/shared"
import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readAccountOrder, readAccountOrders, readForAccount } from "@/lib/data/account"
import {
  deliveredOrderView,
  orderView,
  packedOrderView,
  shippedOrderView,
} from "@/lib/order.fixtures"

import { AccountOrder } from "./account-order-page"
import { AccountOrders } from "./account-orders-page"

// The account's orders and one of them (04 TMA.1, E.4.9; 05 §8.23;
// ADR-226, ADR-329), rendered as the server renders their request-time
// sections with the account's readers stubbed: ten at a time with "Show
// older orders" to the next ten, the two empty states, each order one card
// as a buyer reads it, its number its one link, where it stands, a
// cancelled order kept in the list, its first piece with how many more, the
// pieces to review with a declined review counted, and no "Download
// invoice"; the page each read sends a signed-out visitor back to, and an
// order that is not the account's not found.
//
// The old store's file, its cases of the reviews waiting for slice 73 (ADR 0011). Until then the
// account's order route answers the order view itself, with no review on a line, so `onTheAccount`
// hands the view on as it is, and the cases of one order read the order fixtures (ADR 0136).

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    BanIcon: icon,
    CheckIcon: icon,
    ChevronDownIcon: icon,
    ChevronRightIcon: icon,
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
// A photograph is a plain img (ADR 0060): getImageProps reads the build's image settings, which a
// test doesn't have, so a stand-in hands back what it was asked for.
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
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND")
  }),
}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/account", () => ({
  readAccountOrders: vi.fn(),
  readAccountOrder: vi.fn(),
  readForAccount: vi.fn(async (_here: string, read: (session: unknown) => unknown) =>
    read({ token: "jwt", customerId: "cus_1" })
  ),
}))
vi.mock("@/lib/data/order", () => ({ readOrderView: vi.fn() }))
// The account's frame posts Sign out, whose module reaches the server-only request wrapper.
vi.mock("@/lib/actions/account", () => ({ signOut: "/sign-out" }))

const orders = async (page?: string) =>
  renderToStaticMarkup(
    await AccountOrders({ searchParams: Promise.resolve(page === undefined ? {} : { page }) })
  )

/**
 * An order as the account's order route answers it. Each line's review comes with slice 73, so
 * the reviews a test gives wait with it.
 */
const onTheAccount = (order: OrderViewDTO): OrderViewDTO => order

/** The account's orders listing these, with no older ones. */
const listing = async (...views: OrderViewDTO[]) => {
  vi.mocked(readAccountOrders).mockResolvedValue({
    orders: views.map((order, index) => ({ id: `order_0${index + 1}`, order })),
    hasOlder: false,
  })
  return orders()
}

/** Markup's words as a buyer reads them: no tags, the apostrophes as typed. */
const read = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'")

/** Each order's card as a buyer reads it: its heading and paragraphs in order, and its links. */
const cards = (markup: string) =>
  [...markup.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(([, card]) => ({
    words: [...card!.matchAll(/<(h2|p)[^>]*>(.*?)<\/\1>/g)].map(([, , inner]) => read(inner!)),
    links: [...card!.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(
      ([, href, inner]) => ({ href, words: read(inner!) })
    ),
  }))

const NBSP = "\u00a0"

describe("the account's orders", () => {
  beforeEach(() => vi.clearAllMocks())

  // The store's own (ADR 0173).
  it("lists an order that can't be shown in its place, by its number and with what to do, and the others as ever", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({
      orders: [
        { id: "order_03", order: { ...orderView(), display_id: 1044 } },
        { id: "order_01", order: orderView() },
      ],
      unread: [{ id: "order_02", display_id: 1043 }],
      hasOlder: false,
    })

    const list = cards(await orders())

    expect(list.map(({ words }) => words[0])).toEqual([
      ...["Order AK-1044", "Order AK-1043", "Order AK-1042"],
    ])
    expect(list[1]).toEqual({
      words: [
        "Order AK-1043",
        "We can't show this order just now. Message us with its number, and we'll help.",
      ],
      links: [],
    })
  })

  it("isn't empty when the one order it has can't be shown", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({
      ...{ orders: [], hasOlder: false, unread: [{ id: "order_02", display_id: 1043 }] },
    })

    const markup = await orders()

    expect(markup).toContain("Order AK-1043")
    expect(markup).not.toContain("No orders yet")
  })

  it("lists the newest ten with Show older orders to the next ten, each opening on its own page", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({
      orders: [{ id: "order_01", order: onTheAccount(orderView()) }],
      hasOlder: true,
    })
    const markup = await orders()

    expect(readAccountOrders).toHaveBeenCalledWith({ token: "jwt", customerId: "cus_1" }, 1)
    expect(markup).toContain("Order AK-1042")
    expect(markup).toContain('href="/account/orders/order_01"')
    expect(markup).toMatch(/<a href="\/account\?page=2"[^>]*>Show older orders<\/a>/)
  })

  it("offers no older orders on the last page", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({
      orders: [{ id: "order_01", order: onTheAccount(orderView()) }],
      hasOlder: false,
    })

    expect(await orders("3")).not.toContain("Show older orders")
    expect(readAccountOrders).toHaveBeenCalledWith(expect.anything(), 3)
  })

  it("sends a signed-out visitor to Sign in and back to the page they asked for", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({ orders: [], hasOlder: false })
    await orders()
    await orders("2")

    expect(vi.mocked(readForAccount).mock.calls.map(([here]) => here)).toEqual([
      "/account",
      "/account?page=2",
    ])
  })

  it("reads anything but a whole page number above 1 as the first page", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({ orders: [], hasOlder: false })
    for (const page of ["0", "1", "-2", "2.5", "two", ""]) await orders(page)

    expect(vi.mocked(readAccountOrders).mock.calls.map(([, page]) => page)).toEqual([
      1, 1, 1, 1, 1, 1,
    ])
  })

  it("points an account with no orders yet at the stall", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({ orders: [], hasOlder: false })
    const markup = await orders()

    expect(markup).toContain("No orders yet")
    expect(markup).toContain(
      "When you buy from the stall, you&#x27;ll find every order and its invoice here."
    )
    expect(markup).toMatch(/<a href="\/shop"[^>]*>Browse the stall<\/a>/)
  })

  it("sends a page past the last back to the newest orders", async () => {
    vi.mocked(readAccountOrders).mockResolvedValue({ orders: [], hasOlder: false })
    const markup = await orders("2")

    expect(markup).toContain("No older orders")
    expect(markup).toContain("Your orders are all on the pages before this one.")
    expect(markup).toMatch(/<a href="\/account"[^>]*>Back to your newest orders<\/a>/)
  })

  it("shows each order as one card: its number with its pieces and total, where it stands, and its first piece with how many more and the day it was placed", async () => {
    const markup = await listing(onTheAccount(shippedOrderView()))

    expect(cards(markup)).toEqual([
      {
        words: [
          "Order AK-1042",
          "3 pieces, ₹4,912.63",
          `On its way, reaching you 7 to 11${NBSP}October.`,
          `Kantha stole, indigo and 2 more, placed Saturday 3${NBSP}October.`,
        ],
        links: [{ href: "/account/orders/order_01", words: "Order AK-1042" }],
      },
    ])
  })

  it("says where each order stands in one sentence: the days it reaches until it is delivered, the day it was, or a cancelled order's word alone", async () => {
    const markup = await listing(
      onTheAccount(orderView()),
      onTheAccount(orderView({ promise: null })),
      onTheAccount(packedOrderView()),
      onTheAccount(deliveredOrderView()),
      onTheAccount(orderView({ stage: "cancelled" }))
    )

    expect(cards(markup).map(({ words }) => words[2])).toEqual([
      `Placed, reaching you 7 to 11${NBSP}October.`,
      "Placed.",
      `Packed, reaching you 7 to 11${NBSP}October.`,
      `Delivered on Sunday 11${NBSP}October.`,
      "Cancelled.",
    ])
  })

  it("counts the more after the first piece in pieces, so they add up with the count beside the number", async () => {
    const [stole, baskets] = orderView().items
    const markup = await listing(
      onTheAccount(orderView({ items: [stole!] })),
      onTheAccount(orderView({ items: [baskets!] }))
    )

    expect(cards(markup).map(({ words }) => [words[1], words[3]])).toEqual([
      ["1 piece, ₹4,912.63", `Kantha stole, indigo, placed Saturday 3${NBSP}October.`],
      ["2 pieces, ₹4,912.63", `Sabai basket with lid and 1 more, placed Saturday 3${NBSP}October.`],
    ])
  })

  it("opens each order from its card, whose one link is its number, and leaves Download invoice to the order's page", async () => {
    const markup = await listing(
      onTheAccount(packedOrderView()),
      onTheAccount(deliveredOrderView())
    )

    expect(cards(markup).map(({ links }) => links)).toEqual([
      [{ href: "/account/orders/order_01", words: "Order AK-1042" }],
      [{ href: "/account/orders/order_02", words: "Order AK-1042" }],
    ])
    expect(markup).not.toContain("Download invoice")
    expect(markup).not.toContain("/invoice")
  })

  it.skip("slice 73: counts an order's delivered pieces waiting for a review, a declined review counted since it frees the piece, and says nothing while none waits", async () => {
    const declined = { state: "declined", reason: "it shared contact details" } as const
    // @ts-expect-error slice 73 brings the review fixtures
    const published = { state: "published", handle: "kantha-stole-indigo", ...SENT_REVIEW } as const
    const markup = await listing(
      // @ts-expect-error slice 73 brings each line's review
      onTheAccount(deliveredOrderView(), [{ state: "can_write" }, declined]),
      // @ts-expect-error slice 73 brings each line's review
      onTheAccount(deliveredOrderView(), [declined, published]),
      // @ts-expect-error slice 73 brings each line's review and the review fixtures
      onTheAccount(deliveredOrderView(), [{ state: "waiting", ...SENT_REVIEW }, published]),
      onTheAccount(shippedOrderView())
    )

    expect(cards(markup).map(({ words }) => words[4] ?? null)).toEqual([
      "2 pieces to review",
      "1 piece to review",
      null,
      null,
    ])
  })
})

describe("one of the account's orders", () => {
  beforeEach(() => vi.clearAllMocks())

  it("shows the order view with its invoice behind the session, and comes back to it after Sign in", async () => {
    vi.mocked(readAccountOrder).mockResolvedValue(packedOrderView())
    const markup = renderToStaticMarkup(
      await AccountOrder({
        params: Promise.resolve({ id: "order_03" }),
        searchParams: Promise.resolve({}),
      })
    )

    expect(readAccountOrder).toHaveBeenCalledWith({ token: "jwt", customerId: "cus_1" }, "order_03")
    expect(vi.mocked(readForAccount).mock.calls[0]?.[0]).toBe("/account/orders/order_03")
    expect(markup).toContain('href="/account/orders/order_03/invoice"')
  })

  it("names the total by where the order stands, as the order link's page does", async () => {
    const page = async () =>
      renderToStaticMarkup(
        await AccountOrder({
          params: Promise.resolve({ id: "order_03" }),
          searchParams: Promise.resolve({}),
        })
      )
    vi.mocked(readAccountOrder).mockResolvedValue({
      ...orderView(),
      payment_method: "cod",
      stage: "cancelled",
    })
    const cancelled = await page()
    expect(cancelled).toContain("<dt>Total, cancelled</dt><dd")
    expect(cancelled).toContain("Nothing to pay.")

    vi.mocked(readAccountOrder).mockResolvedValue({
      ...deliveredOrderView(),
      payment_method: "cod",
    })
    expect(await page()).toContain("<dt>Paid in cash</dt><dd")
  })

  it("is not found for an order that is not the account's own", async () => {
    vi.mocked(readAccountOrder).mockResolvedValue(null)

    await expect(
      AccountOrder({
        params: Promise.resolve({ id: "order_99" }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow("NOT_FOUND")
  })
})

describe("a delivered line's review on the account's order", () => {
  beforeEach(() => vi.clearAllMocks())

  // @ts-expect-error slice 73 brings the review fixtures
  const order = async (lines: Parameters<typeof accountOrderView>[0] = []) => {
    // @ts-expect-error slice 73 brings the review fixtures
    vi.mocked(readAccountOrder).mockResolvedValue(accountOrderView(lines))
    return renderToStaticMarkup(
      await AccountOrder({
        params: Promise.resolve({ id: "order_03" }),
        searchParams: Promise.resolve({}),
      })
    )
  }

  it.skip("slice 73: offers Write a review where the buyer can write one, to the line's write page", async () => {
    const markup = await order()

    expect(markup).toMatch(
      /<a href="\/account\/orders\/order_03\/review\/ordli_01"[^>]*>Write a review<span class="sr-only"> of Kantha stole, indigo<\/span><\/a>/
    )
  })

  it.skip("slice 73: says a sent review waits until it is read, under it the rating's word and the buyer's words in full", async () => {
    const markup = await order()

    expect(markup).toMatch(
      /Review sent\. It goes up once we&#x27;ve read it\.<\/p>[^]*?Liked it<\/p>[^]*?Holds more than it looks\.\nThe lid sits snug, and the weave is tight and even\.<\/p>/
    )
    expect(markup).not.toContain('href="/account/orders/order_03/review/ordli_02"')
  })

  it.skip("slice 73: says a published review is up, with the way to it on the piece's page, and under it the rating's word and the buyer's words in full", async () => {
    const markup = await order([
      {
        review: {
          state: "published",
          handle: "kantha-stole-indigo",
          rating: 5,
          words: "Softer than I hoped. The indigo hasn't run in the wash.",
        },
      },
      { review: { state: "can_write" } },
    ])

    expect(markup).toMatch(
      /Your review is up\. <a [^>]*href="\/products\/kantha-stole-indigo"[^>]*>See it<span class="sr-only"> on the page of Kantha stole, indigo<\/span><\/a><\/p>[^]*?Loved it<\/p>[^]*?Softer than I hoped\. The indigo hasn&#x27;t run in the wash\.<\/p>/
    )
    expect(markup).not.toContain('href="/account/orders/order_03/review/ordli_01"')
  })

  it.skip("slice 73: says a published review is up with no way to it once its piece has no page, its rating's word and words still under it", async () => {
    const markup = await order([
      { review: { state: "published", handle: null, rating: 1, words: "Too small for a desk." } },
      { review: { state: "can_write" } },
    ])

    expect(markup).toMatch(
      /Your review is up\.<\/p>[^]*?Disappointed<\/p>[^]*?Too small for a desk\.<\/p>/
    )
    expect(markup).not.toContain("See it")
  })

  it.skip("slice 73: gives a declined review's reason, and offers Write a review again", async () => {
    const markup = await order([
      { review: { state: "declined", reason: "it shared contact details" } },
    ])

    expect(markup).toContain("We couldn&#x27;t put your review up: it shared contact details.")
    expect(markup).toMatch(
      /<a href="\/account\/orders\/order_03\/review\/ordli_01"[^>]*>Write a review<span class="sr-only"> of Kantha stole, indigo<\/span><\/a>/
    )
  })

  it.skip("slice 73: shows none of a declined review's rating or words, which its line does not carry", async () => {
    const markup = await order([
      { review: { state: "declined", reason: "it shared contact details" } },
      { review: { state: "can_write" } },
    ])

    expect(markup).toContain("We couldn&#x27;t put your review up: it shared contact details.")
    for (const word of [
      "Loved it",
      "Liked it",
      "It&#x27;s okay",
      "Not quite right",
      "Disappointed",
    ]) {
      expect(markup).not.toContain(word)
    }
  })

  it.skip("slice 73: says a review was declined without a reason that has left the list", async () => {
    const markup = await order([{ review: { state: "declined", reason: null } }])

    expect(markup).toContain("We couldn&#x27;t put your review up.")
    expect(markup).toContain('href="/account/orders/order_03/review/ordli_01"')
  })

  it.skip("slice 73: says once, under the pieces, that a sent review can be changed or taken down on WhatsApp", async () => {
    const ask =
      /<p[^>]*>To change a review or take it down, <a href="https:\/\/wa.me\/917477793196\?text=Order%20AK-1042%3A%20">ask us on WhatsApp<\/a>\.<\/p>/g

    for (const sent of [
      // @ts-expect-error slice 73 brings the review fixtures
      { state: "published", handle: "kantha-stole-indigo", ...SENT_REVIEW },
      { state: "declined", reason: "it shared contact details" },
    ] as const) {
      // The order's second line's review waits, so two of its reviews are sent.
      const markup = await order([{ review: sent }])
      expect([sent.state, markup.match(ask)?.length]).toEqual([sent.state, 1])
    }
  })

  it.skip("slice 73: says nothing of WhatsApp while none of the order's reviews is sent", async () => {
    const markup = await order([{}, { review: { state: "can_write" } }])

    expect(markup).not.toContain("ask us on WhatsApp")
  })

  it.skip("slice 73: shows nothing for a line not yet delivered", async () => {
    const markup = await order([
      { delivered_on: null, review: null },
      { delivered_on: null, review: null },
    ])

    expect(markup).not.toContain("Write a review")
    expect(markup).not.toContain("Review sent")
  })
})
