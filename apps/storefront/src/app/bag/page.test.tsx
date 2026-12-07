import { paise, type Paise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { StoreCart, toBag } from "@/lib/bag"
import { readBag } from "@/lib/data/bag"
import { readDelivery } from "@/lib/data/delivery"
import type { Delivery } from "@/lib/delivery"

import BagPage from "./page"

// The bag page as the server draws it, with the bag's and the delivery's reads stubbed. The old
// bag-page.test.tsx comes case by case with slice 49's lessons. Here: its head, with the count
// still a status region and the h1's tabindex left for the toast that gives the h1 the focus; its
// phone bar, with the classes of this store's bar (ADR 0080); and its summary, which waits for the
// hold's note (slice 58), so a case of the store's own sums the summary from Medusa's delivery
// (ADR 0081). Its case of the read after the request is left out: the cookie's read already waits
// for the request.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { ArrowLeftIcon: icon, ArrowRightIcon: icon }
})
// A plain link stands in for Next's, which a test has no router for: its address, classes, words.
vi.mock("next/link", () => ({
  default: ({ href, className, children }: ComponentProps<"a">) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/actions/bag", () => ({ changeBagLine: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBag: vi.fn() }))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))

const bag = vi.mocked(readBag)
const delivery = vi.mocked(readDelivery)

type Item = { variant_id: string; handle: string; title: string; quantity: number; total: number }

/** A bag as Medusa's cart answers it, its sums in rupees. */
const bagOf = (...items: Item[]) =>
  toBag(
    StoreCart.parse({
      id: "cart_1",
      item_total: items.reduce((sum, item) => sum + item.total, 0),
      items: items.map((item, index) => ({
        id: `line_${index + 1}`,
        title: "Standard",
        variant_id: item.variant_id,
        product_handle: item.handle,
        product_title: item.title,
        quantity: item.quantity,
        unit_price: item.total / item.quantity,
        total: item.total,
      })),
    })
  )

const baskets = (quantity: number) => ({
  variant_id: "variant_b",
  handle: "sabai-basket",
  title: "Sabai basket with lid",
  quantity,
  total: 1250 * quantity,
})
const oneStole = {
  variant_id: "variant_1",
  handle: "kantha-stole",
  title: "Kantha stole in indigo",
  quantity: 1,
  total: 5190,
}

/** Medusa's one way to deliver, as set-up-delivery makes it: ₹99, and nothing from ₹1,500. */
const standard = (subtotal: Paise): Delivery => ({
  id: "so_1",
  name: "Standard delivery",
  fee: paise(subtotal >= 150000 ? 0 : 9900),
  freeFrom: paise(150000),
})

const render = async () => renderToStaticMarkup(await BagPage())

beforeEach(() => {
  vi.clearAllMocks()
  bag.mockResolvedValue(bagOf(baskets(2), oneStole))
  // Medusa prices the delivery from the bag the cookie names.
  delivery.mockImplementation(async () => {
    const held = await bag()
    return held && standard(held.subtotal)
  })
})

describe("the bag page", () => {
  it('heads a bag with lines with "Your bag", its count and the way back to the shop', async () => {
    const markup = await render()
    expect(markup.match(/<h1/g)).toHaveLength(1)
    expect(markup).toMatch(
      /<h1 class="[^"]*\btext-h1\b[^"]*">Your bag<\/h1><p class="[^"]*" role="status">3 pieces<\/p><a href="\/shop"[^>]*>.*Keep browsing<\/a>/
    )
  })

  it.skip("slice 58: sums the order in the summary: subtotal, delivery and a total that adds up, with Checkout, the hold note and the ticks", async () => {
    bag.mockResolvedValue(bagOf(baskets(1)))
    const short = await render()
    expect(short).toMatch(/<h2[^>]*>Order summary<\/h2>/)
    expect(short).toMatch(/<dt>Subtotal<\/dt><dd[^>]*>₹1,250<\/dd>/)
    expect(short).toMatch(/<dt>Delivery<\/dt><dd[^>]*>₹99<\/dd>/)
    expect(short).toMatch(
      /<div class="[^"]*\bfont-bold\b[^"]*"><dt>Total<\/dt><dd class="[^"]*\btext-price\b[^"]*">₹1,349<\/dd><\/div>/
    )
    // Every amount is Bricolage 700 with tabular figures (05 §3.5, ADR-152).
    for (const amount of short.match(/<dd[^>]*>₹[^<]*<\/dd>/g) ?? []) {
      expect(amount).toMatch(/class="[^"]*\bfont-bold\b[^"]*\btabular-nums\b/)
    }
    expect(short).toMatch(/<p class="[^"]*\bfont-bold\b[^"]*\btabular-nums\b[^"]*">₹1,250<\/p>/)
    expect(short).toContain("Add ₹250 more for free delivery.")
    // The summary's Checkout, large, with its arrow; below 768px the bar's stands in for it.
    expect(short).toMatch(
      /<a href="\/checkout" class="[^"]*\bmin-h-13\b[^"]*\bw-full\b[^"]*\bmax-md:hidden\b[^"]*">Checkout<svg[^>]*><\/svg><\/a>/
    )
    expect(short).toContain(
      "Adding a piece to your bag doesn&#x27;t hold it. We hold your pieces for 10 minutes while you pay."
    )
    // The stall's three promises as ticks, every value the business record's.
    for (const promise of [
      "Free delivery from ₹1,500",
      "Cash on delivery on bags up to ₹5,000",
      "Free pickup if you return within 7 days",
    ]) {
      expect(short).toMatch(
        new RegExp(
          `<li class="flex items-start gap-3"><span[^>]*><svg[^>]*></svg></span>${promise}</li>`
        )
      )
    }
    // Cash on delivery is offered, so no card says otherwise.
    expect(short).not.toContain("offered for this bag")

    // Free delivery is said once, in its row.
    bag.mockResolvedValue(bagOf(baskets(2), oneStole))
    const free = await render()
    expect(free).toMatch(/<dt>Delivery<\/dt><dd[^>]*>Free<\/dd>/)
    expect(free).toMatch(/<dt>Total<\/dt><dd[^>]*>₹7,690<\/dd>/)
    expect(free).not.toContain("more for free delivery")
  })

  // The store's own case until slice 58's hold note lets the old one above run.
  it("sums the bag in the summary from Medusa's delivery, says what is left to free delivery, and offers Checkout", async () => {
    bag.mockResolvedValue(bagOf(baskets(1)))
    const short = await render()
    expect(short).toMatch(/<h2[^>]*>Order summary<\/h2>/)
    expect(short).toMatch(/<dt>Subtotal<\/dt><dd[^>]*>₹1,250<\/dd>/)
    expect(short).toMatch(/<dt>Delivery<\/dt><dd[^>]*>₹99<\/dd>/)
    expect(short).toMatch(
      /<div class="[^"]*\bfont-bold\b[^"]*"><dt>Total<\/dt><dd class="[^"]*\btext-price\b[^"]*">₹1,349<\/dd><\/div>/
    )
    for (const amount of short.match(/<dd[^>]*>₹[^<]*<\/dd>/g) ?? []) {
      expect(amount).toMatch(/class="[^"]*\bfont-bold\b[^"]*\btabular-nums\b/)
    }
    expect(short).toContain("Add ₹250 more for free delivery.")
    // The summary's Checkout, large, with its arrow; below 768 px the bar's stands in for it.
    expect(short).toMatch(
      /<a href="\/checkout" class="[^"]*\bmin-h-13\b[^"]*\bw-full\b[^"]*\bmax-md:hidden\b[^"]*">Checkout<svg[^>]*><\/svg><\/a>/
    )

    // Free delivery is said once, in its row.
    bag.mockResolvedValue(bagOf(baskets(2), oneStole))
    const free = await render()
    expect(free).toMatch(/<dt>Delivery<\/dt><dd[^>]*>Free<\/dd>/)
    expect(free).toMatch(/<dt>Total<\/dt><dd[^>]*>₹7,690<\/dd>/)
    expect(free).not.toContain("more for free delivery")
  })

  it("shows the subtotal alone, with no total and no sentence, while Medusa offers no way to deliver", async () => {
    delivery.mockResolvedValue(null)
    const markup = await render()
    expect(markup).toMatch(/<dt>Subtotal<\/dt><dd[^>]*>₹7,690<\/dd>/)
    expect(markup).not.toContain("<dt>Delivery</dt>")
    expect(markup).not.toContain("<dt>Total</dt>")
    expect(markup).not.toContain("text-price")
    expect(markup).toMatch(/<dt class="text-small text-dust">Subtotal<\/dt>/)
    expect(markup).not.toContain("free delivery")
  })

  it("asks Medusa what delivery costs only for a bag with pieces", async () => {
    bag.mockResolvedValue(null)
    expect(await render()).toContain("Your bag is empty")
    expect(delivery).not.toHaveBeenCalled()
  })

  it("pins the total and Checkout to a phone's foot in the buy bar, which takes its own room", async () => {
    const markup = await render()
    // Sticky inside its track, which spans the page below 768 px, and none from 768 px up.
    expect(markup).toMatch(
      /<div class="[^"]*\bmd:hidden\b[^"]*"><div data-buy-bar="total" class="[^"]*\bsticky bottom-0\b/
    )
    const bar = markup.match(/<div data-buy-bar="total"[\s\S]*?<\/a><\/div>/)?.[0] ?? ""
    expect(bar).toMatch(
      /<dl class="[^"]*"><dt class="text-small text-dust">Total<\/dt><dd class="ml-auto text-lead font-bold tabular-nums">₹7,690<\/dd><\/dl>/
    )
    expect(bar).toMatch(/<a href="\/checkout" class="[^"]*\bmin-h-13\b[^"]*">Checkout<svg/)
  })
})
