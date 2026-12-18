import { paise } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Bag } from "@/lib/bag"
import { readAccountEmail } from "@/lib/data/account"
import { readAttempt } from "@/lib/data/attempt"
import { readBagOrNone } from "@/lib/data/bag"
import { readPiecesByHandle } from "@/lib/data/bag-lines"
import { readDelivery } from "@/lib/data/delivery"
import { readSession } from "@/lib/data/session"
import { attemptAnswer as attempt } from "@/lib/order.fixtures"
import { pieceDetail } from "@/lib/piece.fixtures"

import { PendingContent, PendingPage } from "./pending-page"

// The payment-confirming state (04 E.3, E.4.8; 05 §8.10; boards 4.15, 5.11,
// 6.17; ADR-123, ADR-152), rendered as the server renders it with the
// attempt reader, the bag and the cookie stubbed: its heading in the static
// shell; for the cart's own attempt, "Confirming now" with its dots, the
// amount that reached the store, the poll, the three-step tracker on a
// phone, where the email goes, the way to help, and the bag beside it; the
// order's number, and the poll that moves to it, once the attempt has
// converted meanwhile; the refund being made, the refund made and the
// payment never received, each with the way back to the bag; and nothing
// about an attempt that is not this cart's, or without a cart. Each outcome
// has one h1, which says what happened once it is known and is not said
// again under it (ADR-340). No outcome says the payment failed.
//
// The old store's pending-page.test.tsx. Its changes: the attempt is read with the shopper's
// session (ADR 0098), so a page without one goes to Sign in, which comes back to it (ADR 0094); the
// bag is this store's, its pieces read by handle and its delivery from Medusa's option; a
// photograph is a plain img (ADR 0060); and a converted attempt's order is its id alone, its page
// /order/confirmed/<order id>, with no number and no view token (ADR 0138), so the placed outcome
// says the order is placed, that the confirmation email carries its link, and links its page. The
// address the email goes to is the account's, never the bag's (ADR 0139), so the account read is
// stubbed where the old file's bag held the address. The missing outcome's sentence about the
// order's link waits for the order link (slice 68): the store's own case stands in. An attempt
// given up is headed "This payment didn't complete". The store's own cases also read what
// DESIGN.md's answers add: no bag beside a payment that ended, the amount that goes back, the dots
// that stop with the poll, the skeleton at the confirming page's shape, and the address named once
// at each width, or "by email" without one.

vi.mock("server-only", () => ({}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
// Next's redirect throws, so the page stops where it is called.
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT;${path}`)
  }),
}))
vi.mock("@/lib/data/account", () => ({ readAccountEmail: vi.fn() }))
vi.mock("@/lib/data/attempt", () => ({ readAttempt: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBagOrNone: vi.fn() }))
vi.mock("@/lib/data/bag-lines", () => ({
  readPiecesByHandle: vi.fn(),
  handlesOf: (bag: Bag | null) =>
    (bag?.lines ?? []).flatMap((line) => (line.handle ? [line.handle] : [])),
}))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))
vi.mock("@/lib/data/session", () => ({ readSession: vi.fn() }))
vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { CheckIcon: icon, InfoIcon: icon, MailIcon: icon }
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
// The poll stands in as its address, its pace and the line it shows first; the heading and the
// poll's line are the island's own.
vi.mock("@/components/order/confirming-poll", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/order/confirming-poll")>()),
  ConfirmingPoll: ({ path, intervalMs, windowMs, first }: Record<string, unknown>) => (
    <div
      data-poll={String(path)}
      data-every={String(intervalMs)}
      data-for={String(windowMs)}
      data-first={String(first)}
    />
  ),
}))

const bag: Bag = {
  id: "cart_1",
  lines: [
    {
      id: "line_1",
      variantId: "variant_1",
      handle: "kantha-stole",
      title: "Kantha stole in indigo",
      quantity: 1,
      unitPrice: paise(125_000),
      total: paise(125_000),
    },
  ],
  count: 1,
  subtotal: paise(125_000),
}

const content = (params: Record<string, string>) =>
  PendingContent({ searchParams: Promise.resolve(params) }).then(renderToStaticMarkup)

/** Every h1 the markup holds, by its words: the page keeps one. */
const headings = (markup: string) =>
  [...markup.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map(([, words]) => words!.replaceAll("&#x27;", "'"))

/** How many times the words stand in the markup: an ended outcome's heading, once, and not again in its notice. */
const occurrences = (markup: string, words: string) =>
  markup.replaceAll("&#x27;", "'").split(words).length - 1

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readAttempt).mockReset()
  vi.mocked(readSession).mockResolvedValue({ token: "a-token", customerId: "cus_1" })
  vi.mocked(readAccountEmail).mockResolvedValue("asha@example.com")
  vi.mocked(readBagOrNone).mockResolvedValue(bag)
  vi.mocked(readPiecesByHandle).mockResolvedValue(new Map([["kantha-stole", pieceDetail()]]))
  vi.mocked(readDelivery).mockResolvedValue({
    id: "so_1",
    name: "Standard delivery",
    fee: paise(9_900),
    freeFrom: paise(150_000),
  })
})

describe("PendingPage", () => {
  it("carries its own heading in the static shell, since no order exists yet", () => {
    const markup = renderToStaticMarkup(<PendingPage searchParams={Promise.resolve({})} />)
    expect(markup).toMatch(/<h1 class="[^"]*text-h1[^"]*">We&#x27;re confirming your payment<\/h1>/)
    expect(markup).not.toContain("Your order is placed")
  })
})

describe("PendingContent", () => {
  it("says the payment is being confirmed for the cart's own attempt, and polls it every three seconds for a minute", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt())
    const markup = await content({ attempt: "pa_1" })
    expect(readAttempt).toHaveBeenCalledWith("pa_1")
    expect(markup).toContain("Confirming now")
    expect(headings(markup)).toEqual(["We're confirming your payment"])
    expect(markup).toContain(
      "Your payment of ₹1,349 reached us. We&#x27;re making sure it&#x27;s complete, and we&#x27;ll email you either way."
    )
    expect(markup).toContain('data-poll="/api/attempts/pa_1" data-every="3000" data-for="60000"')
    expect(markup).not.toMatch(/fail/i)
  })

  it("tracks the payment in three steps on a phone, says where the email goes, and offers help", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt())
    const markup = await content({ attempt: "pa_1" })
    expect(markup).toContain('<ol aria-label="Your payment&#x27;s progress"')
    expect(markup).toMatch(/<li aria-current="step"[^>]*>.*Confirming it now/)
    expect(markup).toContain("With its number, and a copy to asha@example.com")
    expect(markup).toContain("The email goes to asha@example.com")
    expect(markup).toContain("It carries a link to your order.")
    expect(markup).toMatch(/Something not right\? <a href="\/help"[^>]*>Help and contact<\/a>/)
  })

  // The store's own: the tracker is a phone's and the note is from 768 px, so each names the
  // address once at every width; without the account's address the tracker says "by email" and
  // the note is left out.
  it("names the address in the phone's tracker and from 768 px in the note, and says by email without it", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt())
    const markup = await content({ attempt: "pa_1" })
    expect(markup).toMatch(
      /<div class="mt-8 md:hidden"><ol aria-label="Your payment&#x27;s progress"/
    )
    expect(markup).toMatch(
      /<div class="mt-8 hidden md:block"><div class="[^"]*border-jute[^"]*">.*The email goes to asha@example.com/
    )

    vi.mocked(readAccountEmail).mockResolvedValue(null)
    const unread = await content({ attempt: "pa_1" })
    expect(unread).toContain("With its number, and a copy by email")
    expect(unread).not.toContain("The email goes to")
    expect(unread).toContain("we&#x27;ll email you either way.")
  })

  it("lists the bag beside the words, with each piece's photograph and the total", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt())
    const markup = await content({ attempt: "pa_1" })
    expect(readPiecesByHandle).toHaveBeenCalledWith(["kantha-stole"], expect.any(Function))
    expect(markup).toContain(">Your bag</h2>")
    expect(markup).toContain("Kantha stole in indigo")
    expect(markup).toContain(
      'alt="The stole laid flat, rows of red running stitch across undyed tussar"'
    )
    expect(markup).toContain("<dt>Total</dt>")
    expect(markup).toContain("₹1,349")
  })

  it("keeps confirming, and polling, an attempt whose deadline passed, since a late payment can still settle", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt({ status: "expired", end_reason: "lapsed" }))
    const markup = await content({ attempt: "pa_1" })
    expect(headings(markup)).toEqual(["We're confirming your payment"])
    expect(markup).toContain("Confirming now")
    expect(markup).toContain('data-poll="/api/attempts/pa_1"')
  })

  it("names the order once the attempt has converted meanwhile, and polls so the page moves to it", async () => {
    vi.mocked(readAttempt).mockResolvedValue(
      attempt({ status: "converted", order: { id: "order_1" } })
    )
    // The completed cart is no bag any more.
    vi.mocked(readBagOrNone).mockResolvedValue(null)
    const markup = await content({ attempt: "pa_1" })
    expect(headings(markup)).toEqual(["Your payment is through"])
    expect(markup).toMatch(
      /Your order is placed\. The confirmation email carries its link\. <a href="\/order\/confirmed\/order_1"[^>]*>See your order<\/a>/
    )
    expect(markup).toContain('data-poll="/api/attempts/pa_1"')
    // The island says it is opening the order as soon as it runs.
    expect(markup).toContain('data-first="opening"')
    expect(markup).not.toContain("Confirming now")
    expect(markup).not.toContain("Your bag")
  })

  it("says a payment that could not become an order is being refunded, with the way back to the bag", async () => {
    for (const status of ["refund_pending", "refund_failed"] as const) {
      vi.mocked(readAttempt).mockResolvedValue(attempt({ status }))
      const markup = await content({ attempt: "pa_1" })
      expect(headings(markup)).toEqual(["We're refunding this payment"])
      expect(occurrences(markup, "refunding this payment")).toBe(1)
      expect(markup).toContain("within 5 to 7 working days")
      expect(markup).toContain('<a href="/bag"')
      expect(markup).toContain(">Back to bag</a>")
      expect(markup).not.toContain("data-poll")
      expect(markup).not.toContain("Confirming now")
      expect(markup).not.toMatch(/fail/i)
    }
  })

  it("says the refund is made once Razorpay has processed it", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt({ status: "refunded" }))
    const markup = await content({ attempt: "pa_1" })
    expect(headings(markup)).toEqual(["We've refunded this payment"])
    expect(occurrences(markup, "refunded this payment")).toBe(1)
    expect(markup).toContain("Your bank may take 5 to 7 working days to show it.")
    expect(markup).toContain(">Back to bag</a>")
    expect(markup).not.toContain("data-poll")
    expect(markup).not.toMatch(/fail/i)
  })

  it("says a payment that didn't complete didn't, and where any debit goes", async () => {
    vi.mocked(readAttempt).mockResolvedValue(
      attempt({ status: "expired", end_reason: "abandoned" })
    )
    const markup = await content({ attempt: "pa_1" })
    expect(headings(markup)).toEqual(["This payment didn't complete"])
    expect(occurrences(markup, "didn't complete")).toBe(1)
    expect(markup).toContain("If any money left your account")
    expect(markup).toContain(">Back to bag</a>")
    expect(markup).not.toContain("data-poll")
    expect(markup).not.toMatch(/fail/i)
  })

  it.skip("slice 68: grants nothing to an attempt that is not this cart's, or without a cart", async () => {
    vi.mocked(readAttempt).mockResolvedValue(null)
    const other = await content({ attempt: "pa_2" })
    // The heading says nothing about an attempt that is not the caller's.
    expect(headings(other)).toEqual(["We're confirming your payment"])
    expect(other).toContain("Your order&#x27;s link is in the confirmation email.")
    expect(other).not.toContain("Your bag")
    vi.mocked(readAttempt).mockClear()
    expect(await content({ attempt: "pa_1" })).toContain(
      "Your order&#x27;s link is in the confirmation email."
    )
    expect(readAttempt).not.toHaveBeenCalled()
  })

  // The store's own until slice 68: the heading says what the shopper finds, and the account is
  // where they look.
  it("grants nothing to an attempt that is not this shopper's, or with no attempt named", async () => {
    vi.mocked(readAttempt).mockResolvedValue(null)
    const other = await content({ attempt: "pa_2" })
    expect(headings(other)).toEqual(["This payment isn't in this account"])
    expect(other).toContain("If you paid from another account, sign in with that one to see it.")
    expect(other).toMatch(/Something not right\? <a href="\/help"[^>]*>Help and contact<\/a>/)
    expect(other).not.toContain("Your bag")
    expect(other).not.toContain("data-poll")
    vi.mocked(readAttempt).mockClear()
    expect(headings(await content({}))).toEqual(["This payment isn't in this account"])
    expect(readAttempt).not.toHaveBeenCalled()
  })

  // The store's own: DESIGN.md's answers for the page (ADR 0138).
  it("shows no bag beside a payment that ended without an order, and says how much goes back", async () => {
    const goesBack = [
      ["refund_pending", "so ₹1,349 goes back to the account you paid from."],
      ["refunded", "so ₹1,349 went back to the account you paid from."],
    ] as const
    for (const [status, words] of goesBack) {
      vi.mocked(readAttempt).mockResolvedValue(attempt({ status }))
      const markup = await content({ attempt: "pa_1" })
      expect(markup).toContain(words)
      expect(markup).not.toContain("Your bag")
      expect(markup).toMatch(/Something not right\? <a href="\/help"[^>]*>Help and contact<\/a>/)
    }
  })

  it("stops the pill's dots once the poll's line says the minute is over, and keeps them seen in forced colours", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt())
    const markup = await content({ attempt: "pa_1" })
    expect(markup).toMatch(/class="group\/pending [^"]*"/)
    const dots = [...markup.matchAll(/<span class="(size-2 [^"]*)"><\/span>/g)].map(([, c]) => c)
    expect(dots).toHaveLength(3)
    for (const dot of dots) {
      expect(dot).toContain("animate-confirming-dot")
      expect(dot).toContain("group-has-[[data-phase=timedOut]]/pending:animate-none")
      expect(dot).toContain("forced-colors:bg-[CanvasText]")
    }
  })

  it("draws the confirming page's shape while the attempt is read, said as loading", () => {
    const markup = renderToStaticMarkup(<PendingPage searchParams={Promise.resolve({})} />)
    expect(markup).toContain('<span class="sr-only">Loading your payment</span>')
    expect(markup).toMatch(/<div aria-busy="true"/)
    // The poll's line has its room in the skeleton too, empty.
    expect(markup).toMatch(/<p role="status" class="\[grid-area:1\/1\]"><\/p>/)
  })

  // The store's own: the page needs the shopper, as an order's page does (ADR 0094).
  it("sends a shopper with no session, or one Medusa no longer takes, to Sign in, which comes back here", async () => {
    vi.mocked(readSession).mockResolvedValue(null)
    await expect(content({ attempt: "pa_1" })).rejects.toThrow("NEXT_REDIRECT")
    expect(redirect).toHaveBeenLastCalledWith(
      "/login/ended?next=%2Forder%2Fconfirmed%2Fpending%3Fattempt%3Dpa_1"
    )
    expect(readAttempt).not.toHaveBeenCalled()

    vi.mocked(readSession).mockResolvedValue({ token: "a-token", customerId: "cus_1" })
    vi.mocked(readAttempt).mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    await expect(content({ attempt: "pa_1" })).rejects.toThrow("NEXT_REDIRECT")
    expect(redirect).toHaveBeenLastCalledWith(
      "/login/ended?next=%2Forder%2Fconfirmed%2Fpending%3Fattempt%3Dpa_1"
    )
  })

  // The store's own: any other failure reaches the error page, as every read's does.
  it("leaves an attempt that can't be read to the error page", async () => {
    const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
    vi.mocked(readAttempt).mockRejectedValue(down)
    await expect(content({ attempt: "pa_1" })).rejects.toBe(down)
  })
})
