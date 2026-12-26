import { paise, type Paise } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { STALE_ACTION_MESSAGE, useGuardedActionState } from "@/lib/action-state"
import {
  addToBag,
  updateBag,
  type AddToBagState,
  type BagLineState,
  type BagUpdateState,
} from "@/lib/actions/bag"
import { StoreCart, toBag } from "@/lib/bag"
import { readBag } from "@/lib/data/bag"
import { readAvailability } from "@/lib/data/availability"
import { readDelivery } from "@/lib/data/delivery"
import { readLastOrder } from "@/lib/data/order"
import { readNewest, readPiece } from "@/lib/data/pieces"
import { readPauseNotice } from "@/lib/data/storefront"
import { readSession } from "@/lib/data/session"
import type { Delivery } from "@/lib/delivery"
import type { PieceDetail } from "@/lib/piece"
import { reportFailure } from "@/lib/report"

import BagPage from "./page"

/** A one-variant piece's one option value, as Medusa names it. */
const STANDARD = [{ title: "Variant", value: "Standard" }]

// The bag page as the server draws it, with the bag's, the delivery's, the pieces' and the stock's
// reads stubbed, and the line forms' action state and Undo's too. The old bag-page.test.tsx comes
// case by case with slice 49's lessons. Here: its head, whose h1 takes the focus when a toast that
// held it closes; the amounts muted while a press runs (ADR 0085); the toast after a removal with
// its Undo, a failure in the toast and under its line, and the status region (ADR 0086); its phone
// bar, with the classes of this store's bar (ADR 0080); its summary from Medusa's delivery (ADR
// 0081), with the hold's note, the cash card and the ticks (ADR 0137); its lines (ADR 0083), a
// piece another shopper is paying for among them; and the changed bag with Update my bag and both
// Checkouts waiting (ADR 0087). The old case of a line's words waits for the returns window of the
// business record (slice 46), so a case of the store's own stands in; its stepper, its stops, a
// sold piece and a gone one come whole. Its case of the read after the request is left out: the
// cookie's read already waits for the request. Its two empty bag cases come in lesson 80, and
// Checkout for a shopper who isn't signed in comes in lesson 87 (ADR 0092). The lines' state is
// the availability route's, read with the bag's id, so the holder's own payment is the route's to
// leave out, and no case reads a payment attempt (ADR 0137). Its pause case waits for slice 47.
// Its case of a streamed h1 over a skeleton is left out: the page waits whole behind the loader
// (ADR 0159).

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    ArrowRightIcon: icon,
    CheckIcon: icon,
    CircleAlertIcon: icon,
    CircleCheckIcon: icon,
    InfoIcon: icon,
    MinusIcon: icon,
    PauseIcon: icon,
    PlusIcon: icon,
    TrashIcon: icon,
    TriangleAlertIcon: icon,
    XIcon: icon,
  }
})
// getImageProps reads the build's image settings, which a test doesn't have: a stand-in hands back
// what it was asked for, as photograph.test.tsx's does.
vi.mock("next/image", () => ({
  getImageProps: (asked: Record<string, unknown>) => ({ props: asked }),
}))
// A plain link stands in for Next's, which a test has no router for: its address, classes, words.
// An address may be an object, as the navigation's are: its path stands in for it.
vi.mock("next/link", () => ({
  default: ({
    href,
    className,
    children,
  }: Omit<ComponentProps<"a">, "href"> & { href: string | { pathname?: string } }) => (
    <a href={typeof href === "string" ? href : href.pathname} className={className}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/actions/bag", () => ({
  addToBag: vi.fn(),
  changeBagLine: vi.fn(),
  updateBag: vi.fn(),
}))
vi.mock("@/lib/action-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/action-state")>()),
  useGuardedActionState: vi.fn(),
}))
vi.mock("@/lib/data/bag", () => ({ readBag: vi.fn() }))
vi.mock("@/lib/data/order", () => ({ readLastOrder: vi.fn() }))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))
vi.mock("@/lib/data/storefront", () => ({ readPauseNotice: vi.fn(async () => null) }))
vi.mock("@/lib/data/session", () => ({
  readSession: vi.fn(async () => ({ token: "jwt", customerId: "cus_1" })),
}))
vi.mock("@/lib/data/pieces", () => ({
  readNewest: vi.fn(),
  readPiece: vi.fn(),
}))
vi.mock("@/lib/data/availability", () => ({ readAvailability: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const bag = vi.mocked(readBag)
const pause = vi.mocked(readPauseNotice)
const delivery = vi.mocked(readDelivery)
const piece = vi.mocked(readPiece)
const stock = vi.mocked(readAvailability)
const newest = vi.mocked(readNewest)
const lastOrder = vi.mocked(readLastOrder)
const actionState = vi.mocked(useGuardedActionState)

// The static renderer writes a form's action as given: a path stands in for the dispatcher the
// hook returns, so the markup shows each form posts.
const dispatch = "/change" as unknown as (payload: unknown) => void
const undoDispatch = "/undo" as unknown as (payload: unknown) => void
const updateDispatch = "/update" as unknown as (payload: unknown) => void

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

/** A piece as the cached read gives it, a small batch with its one variant. */
const pieceOf = (handle: string, title: string, variantId: string): PieceDetail => ({
  handle,
  title,
  craftLine: "Kantha, Birbhum",
  about: "Kantha, Birbhum. One basket with lid.",
  photo: { url: `http://localhost:9000/static/${handle}-1.webp`, alt: "The piece, seen whole" },
  description: null,
  variants: [{ id: variantId, options: STANDARD }],
  facts: {
    stock_nature: "small_batch",
    dispatch_days_min: 1,
    dispatch_days_max: 2,
    cod_eligible: true,
    returnable: true,
  },
})
const basket = pieceOf("sabai-basket", "Sabai basket with lid", "variant_b")
const stole = pieceOf("kantha-stole", "Kantha stole in indigo", "variant_1")

/** The photograph's plate: 64 by 80 at 12px, and 144 by 180 at 16px from 1024px (05 §7.18). */
const PLATE =
  /<img [^>]*class="[^"]*\bh-20 w-16 rounded-thumb\b[^"]*\blg:h-45 lg:w-36 lg:rounded-md\b/

/** The page as the server draws it, with the answer the line forms share, Undo's, and Update's. */
const render = async (
  state: BagLineState = null,
  undo: AddToBagState = null,
  update: Readonly<{ state?: BagUpdateState; pending?: boolean }> = {}
) => {
  // Undo's add and Update my bag answer states of their own; every line form shares the other.
  actionState.mockImplementation((action) =>
    action === addToBag
      ? [undo, undoDispatch, false]
      : action === updateBag
        ? [update.state ?? null, updateDispatch, update.pending ?? false]
        : [state, dispatch, false]
  )
  return renderToStaticMarkup(await BagPage())
}

/** The toast and what it holds. */
const toastOf = (markup: string) =>
  markup.match(
    /<div data-toast=""[\s\S]*?aria-label="Close message"[\s\S]*?<\/button><\/div>/
  )?.[0] ?? ""

/** One line's markup, from its list item to the next. */
const lineOf = (markup: string, title: string) =>
  markup
    .split("<li ")
    .map((part) => part.split("</li>")[0] ?? "")
    .find((part) => part.includes(`>${title}</a>`) || part.includes(`>${title}</h2>`)) ?? ""

/** A line's quantity or Remove button: React writes a button's name after its other attributes. */
const button = (markup: string, value: number) =>
  markup.match(new RegExp(`<button type="submit" value="${value}"[^>]* name="quantity">`))?.[0]

beforeEach(() => {
  vi.clearAllMocks()
  bag.mockResolvedValue(bagOf(baskets(2), oneStole))
  pause.mockResolvedValue(null)
  piece.mockImplementation(async (handle) =>
    handle === "sabai-basket" ? basket : handle === "kantha-stole" ? stole : null
  )
  stock.mockResolvedValue(
    new Map([
      ["variant_b", { state: "in_stock", available_quantity: 3 }],
      ["variant_1", { state: "in_stock", available_quantity: 1 }],
    ])
  )
  newest.mockResolvedValue([])
  lastOrder.mockResolvedValue(null)
  // Medusa prices the delivery from the bag the cookie names.
  delivery.mockImplementation(async () => {
    const held = await bag()
    return held && standard(held.subtotal)
  })
})

describe("the bag page", () => {
  it("shows the bag at today's prices as it opens (ADR 0194)", async () => {
    bag.mockResolvedValue(null)
    newest.mockResolvedValue([])
    await render()
    expect(bag).toHaveBeenCalledWith("today")
  })

  it('heads a bag with lines with "Your bag", its count and the way back to the shop', async () => {
    const markup = await render()
    expect(markup.match(/<h1/g)).toHaveLength(1)
    // The h1 takes the focus when a removal takes away the button that held it.
    expect(markup).toMatch(
      /<h1 tabindex="-1" class="[^"]*\btext-h1\b[^"]*">Your bag<\/h1><p class="[^"]*">3 pieces<\/p><a href="\/shop"[^>]*>.*Keep browsing<\/a>/
    )
  })

  it.skip("slice 46: lists each line with its piece's words, read from the catalogue and the live stock", async () => {
    const markup = await render()

    expect(markup.match(/<li class="group\/line/g)).toHaveLength(2)
    expect(piece.mock.calls.map(([handle]) => handle)).toEqual(["sabai-basket", "kantha-stole"])
    expect(stock).toHaveBeenCalledWith(["variant_b", "variant_1"], "cart_1")

    const line = lineOf(markup, "Sabai basket with lid")
    expect(line).toMatch(
      /<h2 class="text-body font-medium text-kajal"><a href="\/products\/sabai-basket" class="[^"]*inline-block py-1[^"]*">Sabai basket with lid<\/a>/
    )
    // The craft and district with what is included, then the stock line's
    // small form with its rani dot and the returns, in small type.
    expect(line).toMatch(
      /<p class="[^"]*\btext-dust\b[^"]*">Kantha, Birbhum\. One basket with lid\.<\/p>/
    )
    expect(line).toMatch(
      /<p class="flex items-center gap-2 font-bold text-kajal"><span aria-hidden="true" class="[^"]*\bbg-rani\b[^"]*"><\/span>3 left in this batch<\/p>/
    )
    expect(line).toContain(
      '<p class="text-dust">Return it within 7 days of delivery and we&#x27;ll pick it up free.</p>'
    )
    expect(lineOf(markup, "Kantha stole in indigo")).toMatch(/<\/span>One of a kind<\/p>/)
    // The amount of two, and what each costs.
    expect(line).toContain("₹2,500")
    expect(line).toContain("₹1,250 each")
    expect(lineOf(markup, "Kantha stole in indigo")).not.toContain("each")
    // The photograph: 64 by 80, and 144 by 180 from 1024px, with sizes that say so.
    expect(line).toMatch(PLATE)
    expect(line).toMatch(/<img src="[^"]+" alt="[^"]+" sizes="\(min-width: 64rem\) 144px, 64px"\/>/)
    expect(markup).toMatch(
      /<li class="[^"]*\bgrid-cols-\[4rem_1fr\][^"]*\blg:grid-cols-\[9rem_1fr\]/
    )
  })

  // The store's own case until the returns window of the business record lets the old one above run.
  it("lists each line with its photograph, its words, its stock line and its amount, from the piece and one stock read", async () => {
    const markup = await render()

    expect(markup.match(/<li class="[^"]*\bgroup\/line\b/g)).toHaveLength(2)
    // Each piece from the cached read, and every line's stock from one read at this request.
    expect(piece.mock.calls.map(([handle]) => handle)).toEqual(["sabai-basket", "kantha-stole"])
    expect(stock).toHaveBeenCalledExactlyOnceWith(["variant_b", "variant_1"], "cart_1")

    const line = lineOf(markup, "Sabai basket with lid")
    expect(line).toMatch(
      /<h2 class="text-body font-medium text-kajal"><a href="\/products\/sabai-basket" class="[^"]*inline-block py-1[^"]*">Sabai basket with lid<\/a>/
    )
    // The craft and district with what is included, in small type.
    expect(line).toMatch(
      /<p class="[^"]*\btext-dust\b[^"]*">Kantha, Birbhum\. One basket with lid\.<\/p>/
    )
    // The stock line's small form: its rani dot, and its words in Small 700.
    expect(line).toMatch(
      /<p class="flex items-center gap-2 font-bold text-kajal"><span aria-hidden="true" class="[^"]*\bbg-rani\b[^"]*"><\/span>3 left in this batch<\/p>/
    )
    expect(lineOf(markup, "Kantha stole in indigo")).toMatch(/<\/span>1 left in this batch<\/p>/)
    // The amount of two, and what each costs.
    expect(line).toContain("₹2,500")
    expect(line).toContain("₹1,250 each")
    expect(lineOf(markup, "Kantha stole in indigo")).not.toContain("each")
    // The photograph: 64 by 80, and 144 by 180 from 1024px, with sizes that say so. Its name stands
    // beside it, so its alt is empty. The first line's is fetched first, and the next at once.
    expect(line).toMatch(PLATE)
    expect(line).toMatch(
      /<img src="http:\/\/localhost:9000\/static\/sabai-basket-1\.webp" alt="" width="144" height="180" sizes="\(min-width: 64rem\) 144px, 64px" loading="eager" fetchPriority="high"/
    )
    expect(lineOf(markup, "Kantha stole in indigo")).toMatch(/<img [^>]*loading="eager"/)
    expect(lineOf(markup, "Kantha stole in indigo")).not.toContain("fetchPriority")
    expect(markup).toMatch(
      /<li class="[^"]*\bgrid-cols-\[4rem_1fr\][^"]*\blg:grid-cols-\[9rem_1fr\]/
    )
  })

  it("gives a batch line the stepper, submit buttons of its own form, with how many more are available, and Remove", async () => {
    const line = lineOf(await render(), "Sabai basket with lid")

    expect(line).toMatch(/<form[^>]* action="\/change"/)
    expect(line).toContain('<input type="hidden" name="line" value="line_1"/>')
    // The 48px pill in a sutli edge holding 44px buttons (05 §7.18).
    expect(line).toMatch(
      /<div role="group" aria-label="Quantity of Sabai basket with lid" class="[^"]*\bmin-h-12\b[^"]*\bborder-sutli\b/
    )
    expect(button(line, 1)).toContain('aria-label="Decrease quantity of Sabai basket with lid"')
    expect(button(line, 3)).toContain('aria-label="Increase quantity of Sabai basket with lid"')
    for (const value of [1, 3]) {
      expect(button(line, value)).toMatch(/class="[^"]*\bsize-11\b/)
      expect(button(line, value)).not.toContain('aria-disabled="')
    }
    expect(line).toContain('<span class="sr-only">Quantity </span>2</span>')
    expect(line).toMatch(/<p id="[^"]+" class="[^"]*">1 more available<\/p>/)
    // The form is the line's own grid cell: the full width below 768px.
    expect(line).toMatch(/<form[^>]* class="[^"]*\bcol-span-2\b[^"]*\bmd:col-start-2\b/)
    // Remove is the line's own submit button, a quiet link with its trash: a quantity of nought.
    expect(button(line, 0)).toContain('aria-label="Remove Sabai basket with lid"')
    expect(button(line, 0)).toMatch(/class="[^"]*\bmin-h-11\b[^"]*\btext-dust\b[^"]*\bunderline\b/)
    expect(line).toMatch(/<svg aria-hidden="true" focusable="false"><\/svg>Remove<\/button>/)
  })

  it("stops plus at what is available and minus at one, each tied to its reason", async () => {
    bag.mockResolvedValue(bagOf(baskets(3)))
    const most = lineOf(await render(), "Sabai basket with lid")
    const note = most.match(/<p id="([^"]+)" class="[^"]*">No more available<\/p>/)?.[1]
    expect(note).toBeDefined()
    // A stopped button stays focusable and asks for the quantity as it is.
    const plus = most.match(/<button type="submit" value="3" aria-label="Increase[^>]*>/)?.[0]
    expect(plus).toContain('aria-disabled="true"')
    expect(plus).toContain(`aria-describedby="${note}"`)

    bag.mockResolvedValue(bagOf(baskets(1)))
    const least = lineOf(await render(), "Sabai basket with lid")
    const quantity = least.match(
      /<span id="([^"]+)" class="[^"]*"><span class="sr-only">Quantity /
    )?.[1]
    expect(quantity).toBeDefined()
    const minus = least.match(/<button type="submit" value="1" aria-label="Decrease[^>]*>/)?.[0]
    expect(minus).toContain('aria-disabled="true"')
    expect(minus).toContain(`aria-describedby="${quantity}"`)
  })

  it("keeps the room for what each costs while a press can change the quantity", async () => {
    bag.mockResolvedValue(bagOf(baskets(1), oneStole))
    const markup = await render()
    expect(lineOf(markup, "Sabai basket with lid")).toContain(
      '<p class="min-h-[1lh] text-small text-dust"></p>'
    )
    // A line with nothing to step keeps no room.
    expect(lineOf(markup, "Kantha stole in indigo")).not.toContain("min-h-[1lh]")
  })

  it("shows a one-of-a-kind piece as Quantity 1, with Remove and no stepper", async () => {
    const line = lineOf(await render(), "Kantha stole in indigo")
    expect(line).toContain(">Quantity 1</p>")
    expect(line).not.toContain("Decrease quantity")
    expect(line).not.toContain("Increase quantity")
    expect(button(line, 0)).toContain('aria-label="Remove Kantha stole in indigo"')
  })

  it("keeps a made-to-order line at a fixed quantity, with its tag, and says cash on delivery isn't offered, with why", async () => {
    // The product route makes the stole a made-to-order piece, 21 to 28 days, not returnable and
    // not for cash on delivery; Medusa doesn't count it.
    const madeToOrder = {
      stock_nature: "made_to_order",
      dispatch_days_min: 21,
      dispatch_days_max: 28,
      cod_eligible: false,
      returnable: false,
    } as const
    piece.mockResolvedValue({ ...stole, facts: madeToOrder })
    bag.mockResolvedValue(bagOf(oneStole))
    // The route leaves out a variant whose stock nothing caps.
    stock.mockResolvedValue(new Map())
    const markup = await render()
    const line = lineOf(markup, "Kantha stole in indigo")
    // A fact tag on cotton in a jute edge, in dust (05 §7.4).
    expect(line).toMatch(
      /<span class="[^"]*\bmin-h-7\b[^"]*\bborder-jute bg-cotton text-dust">Made to order, 21 to 28 days<\/span>/
    )
    expect(line).toContain(
      '<p class="text-dust">You can&#x27;t return this piece (made to order).</p>'
    )
    expect(line).toContain(">Quantity 1</p>")
    expect(line).not.toContain("Increase quantity")
    expect(button(line, 0)).toBeDefined()
    // The card in the summary column: DESIGN.md's information notice, its title, then the shared
    // rule's reason. The old card was its own box; this store draws it as its notice (ADR 0114).
    expect(markup).toMatch(
      /<div data-slot="notice" class="[^"]*\bbg-khadi text-kajal\b[^"]*"><svg[^>]*><\/svg><div><p class="font-bold">Cash on delivery isn(&#x27;|')t offered for this bag<\/p><p class="mt-1 text-small">Kantha stole in indigo is made to order and can(&#x27;|')t be paid for on delivery, so this order needs paying online\.<\/p><\/div><\/div>/
    )
  })

  it("says Temporarily reserved with its explanation, as a warning, at request time, with Remove", async () => {
    // Another shopper's payment holds the stole's last piece.
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "in_stock", available_quantity: 3 }],
        ["variant_1", { state: "temporarily_reserved", available_quantity: 0 }],
      ])
    )
    const line = lineOf(await render(), "Kantha stole in indigo")
    expect(line).toMatch(
      /<div data-slot="notice" role="status" class="[^"]*\bbg-haldi-soft\b[^"]*"><svg[^>]*><\/svg><p><span class="block font-bold">Temporarily reserved\.<\/span> <span class="block text-small">Someone is paying for the last one right now\. If their payment doesn(&#x27;|')t go through, it(&#x27;|')s back within 10 minutes\. Update my bag takes it out\.<\/span><\/p><\/div>/
    )
    // The notice says the stock line's words, once.
    expect(line).not.toContain("One of a kind")
    expect(button(line, 0)).toBeDefined()
  })

  it("says a piece sold while it waited in the bag instead of dropping the line, with Remove", async () => {
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "sold_out", available_quantity: 0 }],
        ["variant_1", { state: "in_stock", available_quantity: 1 }],
      ])
    )
    const line = lineOf(await render(), "Sabai basket with lid")
    expect(line).toMatch(
      /<div data-slot="notice" class="[^"]*\bbg-khadi\b[^"]*"><svg[^>]*><\/svg><p><span class="block font-bold">Sold while it waited in your bag\.<\/span><\/p><\/div>/
    )
    expect(line).toContain(">Quantity 2</p>")
    expect(line).not.toContain("Increase quantity")
    expect(line).not.toContain("Returnable")
    expect(button(line, 0)).toBeDefined()
  })

  it("keeps a line the catalogue no longer shows, under the cart's own title, with only Remove", async () => {
    piece.mockResolvedValue(null)
    bag.mockResolvedValue(bagOf(oneStole))
    const line = lineOf(await render(), "Kantha stole in indigo")
    expect(line).not.toContain("<a href")
    expect(line).not.toContain("<img")
    expect(line).toContain("No longer available.</span></p>")
    expect(button(line, 0)).toBeDefined()
  })

  it("ties a stopped plus to the notice when the bag holds more than the stall has left", async () => {
    bag.mockResolvedValue(bagOf(baskets(3)))
    stock.mockResolvedValue(new Map([["variant_b", { state: "in_stock", available_quantity: 2 }]]))
    const line = lineOf(await render(), "Sabai basket with lid")
    const notice = line.match(/<div id="([^"]+)" class="mt-3"><div data-slot="notice"/)?.[1]
    expect(notice).toBeDefined()
    expect(line).toContain("Only 2 left now.")
    // Minus asks for what is left in one press, and plus stays in place with its reason.
    expect(button(line, 2)).toContain('aria-label="Decrease quantity of Sabai basket with lid"')
    const plus = line.match(/<button type="submit" value="3" aria-label="Increase[^>]*>/)?.[0]
    expect(plus).toContain('aria-disabled="true"')
    expect(plus).toContain(`aria-describedby="${notice}"`)
  })

  it("draws a line whose piece can't be read from the cart's own words, and reports the read", async () => {
    const failure = new Error("Medusa took too long")
    piece.mockImplementation(async (handle) => {
      if (handle === "sabai-basket") throw failure
      return stole
    })
    const markup = await render()
    const line = lineOf(markup, "Sabai basket with lid")
    expect(line).toContain('<a href="/products/sabai-basket"')
    expect(line).not.toContain("<img")
    expect(line).not.toContain("No longer available.")
    expect(button(line, 3)).toContain('aria-label="Increase quantity of Sabai basket with lid"')
    expect(lineOf(markup, "Kantha stole in indigo")).toContain("<img")
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("bag_piece_read_failed", failure)
  })

  it("keeps the summary in view beside the lines from 1,024 px, on a screen tall enough to hold it", async () => {
    const summary = (await render()).match(/<div class="([^"]*)"><section aria-labelledby/)?.[1]
    expect(summary?.split(" ")).toEqual(
      expect.arrayContaining([
        "lg:self-start",
        "lg:top-[calc(var(--header-row-height)+--spacing(6))]",
        "lg:[@media(min-height:40rem)]:sticky",
      ])
    )
  })

  it("sums the order in the summary: subtotal, delivery and a total that adds up, with Checkout, the hold note and the ticks", async () => {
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

  it("says cash on delivery isn't offered for this bag in a card while the rule refuses it, and no tick promises it", async () => {
    // ₹2,500 and ₹5,190 come to ₹7,690, past the ₹5,000 ceiling.
    const markup = await render()
    // The card's title says cash isn't offered, so its line says why alone.
    expect(markup).toMatch(
      /<p class="font-bold">Cash on delivery isn(&#x27;|')t offered for this bag<\/p><p class="mt-1 text-small">It(&#x27;|')s for orders up to ₹5,000\.<\/p>/
    )
    expect(markup).not.toContain("Cash on delivery on bags up to ₹5,000")
    expect(markup).toContain("Free pickup if you return within 7 days")
  })

  // The store's own (ADR 0195).
  const manyBaskets = (quantity: number) => {
    stock.mockResolvedValue(new Map([["variant_b", { state: "in_stock", available_quantity: 40 }]]))
    bag.mockResolvedValue(bagOf(baskets(quantity)))
  }

  it("says over the lines what a bag of more than ten pieces can do, and Checkout waits for it when cash can't pay for it", async () => {
    // Fourteen baskets come to ₹17,500, past what cash on delivery takes.
    manyBaskets(14)
    const markup = await render()

    expect(markup).toContain("An order paid online can have up to 10 pieces.")
    expect(markup).toContain(
      "Your bag has 14, so take 4 out and order them once this one is placed."
    )
    expect(markup.indexOf('id="bag-pieces"')).toBeLessThan(markup.indexOf("Sabai basket with lid"))
    expect(markup.match(/aria-describedby="bag-pieces"/g)).toHaveLength(2)
    expect(markup).not.toContain('href="/checkout"')
  })

  it("lets such a bag go to the checkout while cash can pay for it, and says so", async () => {
    piece.mockResolvedValue(basket)
    stock.mockResolvedValue(new Map([["variant_b", { state: "in_stock", available_quantity: 40 }]]))
    // Twelve at ₹300: ₹3,600 in all.
    bag.mockResolvedValue(bagOf({ ...baskets(12), total: 3600 }))
    const markup = await render()

    expect(markup).toContain(
      "Your bag has 12, so take 2 out and order them once this one is placed. Or choose cash on delivery for all 12."
    )
    expect(markup.match(/href="\/checkout"/g)).toHaveLength(2)
  })

  it("says nothing of the kind to a bag of ten", async () => {
    manyBaskets(10)
    expect(await render()).not.toContain("bag-pieces")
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

  // The old empty bag's two cases, whose h1 takes the focus after the removal that empties the bag.
  // Just in counts its five newest (ADR 0181). Its pieces are small batches that arrived
  // today, so each card's badge would be the arrival's, which Just in leaves out, and each states
  // its count.
  it("shows the empty bag with its one heading and Just in from one read of the newest, and reads no piece", async () => {
    newest.mockResolvedValue(
      ["One", "Two", "Three", "Four", "Five"].map((name) => ({
        handle: `piece-${name.toLowerCase()}`,
        title: `${name} piece`,
        craftLine: "Kantha, Birbhum",
        price: paise(95000),
        photo: `http://localhost:9000/static/piece-${name.toLowerCase()}-1.webp`,
        badge: { kind: "arrived" as const, label: "Arrived 14\u00a0Dec" },
        left: 3,
      }))
    )
    for (const none of [null, bagOf()]) {
      bag.mockResolvedValue(none)
      const markup = await render()
      // The chalk aside over the page's one heading, in the panel's jute edge.
      expect(markup.match(/<h1/g)).toHaveLength(1)
      expect(markup).toMatch(
        /<section class="[^"]*\brounded-lg border border-jute\b[^"]*"><div><p lang="hi-Latn" class="[^"]*\bfont-hand\b[^"]*">Thaila khaali hai<\/p><h1 tabindex="-1" class="[^"]*\btext-h1\b[^"]*">Your bag is empty<\/h1>/
      )
      expect(markup).not.toContain(">Your bag<")
      // One sentence, as DESIGN.md's empty state has: the old second, on holds, is for a bag with
      // pieces.
      expect(markup).toContain(
        '<p class="max-w-measure text-body text-kajal">Anything you add waits here while you look around.</p>'
      )
      expect(markup).toMatch(
        /<a href="\/shop" class="[^"]*\bbg-haldi\b[^"]*\bmin-h-13\b[^"]*\bmax-md:px-\[clamp\(32px,[^"]*">See the newest pieces<svg/
      )
      expect(markup).toMatch(/<a href="\/crafts" class="[^"]*">Browse the crafts of India<\/a>/)
      // No "Good to know": the announcement bar says the promises.
      expect(markup).not.toContain("Good to know")
      expect(markup).not.toContain("Cash on delivery")
      // Just in: the five newest pieces, with no link of their own.
      expect(markup).toMatch(/<h2 id="just-in-heading" class="[^"]*">Just in at the stall<\/h2>/)
      for (const name of ["One", "Two", "Three", "Four", "Five"])
        expect(markup).toContain(`${name} piece`)
      expect(markup).not.toContain("Arrived")
      expect(markup.match(/>3 left</g)).toHaveLength(5)
      // The row sits in the first screen under the one panel, at every width, so the photographs
      // a phone shows are fetched first.
      expect(
        markup.match(/<img[^>]*>/g)?.map((img) => img.includes('fetchPriority="high"'))
      ).toEqual([true, true, false, false, false])
      expect(markup).not.toContain("See everything new")
      expect(markup).not.toContain("Order summary")
      expect(markup).not.toContain("data-buy-bar")
    }
    expect(newest).toHaveBeenCalledTimes(2)
    expect(newest).toHaveBeenCalledWith(5)
    expect(piece).not.toHaveBeenCalled()
    expect(stock).not.toHaveBeenCalled()
  })

  // The read reports a failure and answers no piece (readNewest), as for a stall with none.
  it("leaves Just in out when no newest piece comes back, and keeps the empty bag", async () => {
    bag.mockResolvedValue(null)
    const markup = await render()
    expect(markup).toContain("Your bag is empty")
    expect(markup).not.toContain("Just in at the stall")
  })

  // The store's own (ADR 0203): the browser still names a bag that is an order by now.
  it("names the last order over the empty bag, with a link to it, and asks for one only when the browser holds no open bag", async () => {
    const sentence = "Your last order, AK-1042, is placed."
    lastOrder.mockResolvedValue({ sentence, href: "/order/confirmed/order_1" })
    bag.mockResolvedValue(null)
    const markup = await render()
    const notice = markup.match(/<div data-slot="notice" role="status"[\s\S]*?<\/div>/)?.[0] ?? ""
    expect(notice).toContain("bg-neem-soft")
    expect(notice).toMatch(
      /<span class="[^"]*\bfont-bold\b[^"]*">Your last order, AK-1042, is placed\.<\/span>/
    )
    expect(notice).toMatch(
      /<a href="\/order\/confirmed\/order_1" class="[^"]*">See your order<\/a>/
    )
    expect(markup.indexOf(notice)).toBeLessThan(markup.indexOf("Your bag is empty"))
    expect(markup.match(/<h1/g)).toHaveLength(1)

    // An open bag is no order, whatever it holds.
    lastOrder.mockClear()
    for (const open of [bagOf(), bagOf(baskets(1))]) {
      bag.mockResolvedValue(open)
      expect(await render()).not.toContain(sentence)
    }
    expect(lastOrder).not.toHaveBeenCalled()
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

  it("points both Checkouts at Sign in for a shopper who is not signed in, which returns to the checkout", async () => {
    vi.mocked(readSession).mockResolvedValueOnce(null)
    const markup = await render()
    expect(
      markup.match(/<a href="\/login\?next=%2Fcheckout" class="[^"]*">Checkout<svg/g)
    ).toHaveLength(2)
    expect(markup).not.toContain('href="/checkout"')
  })

  it("sends a shopper whose session is over to Sign in and back, by way of its check", async () => {
    bag.mockRejectedValueOnce(new FetchError("Unauthorized", "Unauthorized", 401))
    await expect(render()).rejects.toMatchObject({
      digest: expect.stringContaining(";/login/ended?next=%2Fbag;"),
    })
  })

  it("states the change once above the lines, with Update my bag posting every line's fix", async () => {
    // Three baskets with two left, and the stole sold.
    bag.mockResolvedValue(bagOf(baskets(3), oneStole))
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "in_stock", available_quantity: 2 }],
        ["variant_1", { state: "sold_out", available_quantity: 0 }],
      ])
    )
    const markup = await render()
    // A warning notice (05 §7.7): what changed in bold, then what to do.
    expect(markup).toMatch(
      /<div data-slot="notice" role="status" class="[^"]*\bbg-haldi-soft\b[^"]*"><svg[^>]*><\/svg><div class="[^"]*"><p id="bag-changed"><span class="block font-bold">Two pieces have changed\.<\/span> <span class="block text-small">Update your bag to carry on to checkout\.<\/span><\/p><form/
    )
    // One form for every fix: the baskets lowered to the two left, the stole out.
    const form = markup.match(/<form [^>]*action="\/update">[\s\S]*?<\/form>/)?.[0] ?? ""
    expect(form).toContain(
      '<input type="hidden" name="line" value="line_1"/><input type="hidden" name="quantity" value="2"/><input type="hidden" name="line" value="line_2"/><input type="hidden" name="quantity" value="0"/>'
    )
    expect(form).toMatch(
      /<button type="submit" class="[^"]*\bbg-haldi\b[^"]*\bmin-h-13\b[^"]*">Update my bag<\/button>/
    )
    // Above the lines, which each still say what changed.
    expect(markup.indexOf('id="bag-changed"')).toBeLessThan(markup.indexOf("<ul"))
    expect(lineOf(markup, "Sabai basket with lid")).toContain("Only 2 left now.")
  })

  it("disables both Checkouts with the changed bag's notice as their reason, and keeps the cart's own sums", async () => {
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "sold_out", available_quantity: 0 }],
        ["variant_1", { state: "in_stock", available_quantity: 1 }],
      ])
    )
    const markup = await render()
    expect(markup).toContain(">One piece has changed.</span>")
    expect(
      markup.match(
        /<button type="button" aria-disabled="true" aria-describedby="bag-changed" class="[^"]*">Checkout<svg/g
      )
    ).toHaveLength(2)
    expect(markup).not.toContain('href="/checkout"')
    // The sold baskets stay in the sums until the shopper takes them out.
    expect(markup).toMatch(/<dd class="[^"]*">₹7,690<\/dd>/)
  })

  it("reads the lines as the holder of the bag's own payment sees them, so nothing of theirs is to fix", async () => {
    // The read names the bag, so the route leaves the shopper's own hold out (ADR 0137): the stole
    // their payment holds is in stock for them.
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "in_stock", available_quantity: 2 }],
        ["variant_1", { state: "in_stock", available_quantity: 1 }],
      ])
    )
    const markup = await render()
    expect(stock).toHaveBeenCalledWith(["variant_b", "variant_1"], "cart_1")
    expect(markup).not.toContain("bag-changed")
    expect(markup).toContain('href="/checkout"')
    // Another shopper's hold is a change like any other.
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "in_stock", available_quantity: 2 }],
        ["variant_1", { state: "temporarily_reserved", available_quantity: 0 }],
      ])
    )
    expect(await render()).toContain(">One piece has changed.</span>")
  })

  it("shows no changed bag's notice while every line can be bought", async () => {
    const markup = await render()
    expect(markup).not.toContain("bag-changed")
    expect(markup).not.toContain("Update my bag")
  })

  it("shows Update my bag busy while it runs, muting the amounts it will change", async () => {
    bag.mockResolvedValue(bagOf(baskets(3), oneStole))
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "in_stock", available_quantity: 2 }],
        ["variant_1", { state: "in_stock", available_quantity: 1 }],
      ])
    )
    const markup = await render(null, null, { pending: true })
    expect(markup).toMatch(
      /<form aria-busy="true" data-bag-update="" class="[^"]*" action="\/update">/
    )
    expect(markup).toMatch(
      /<button type="submit" aria-busy="true" class="[^"]*"><svg data-slot="spinner"[\s\S]*?<\/svg>Updating<\/button>/
    )
    // The changed line's amount mutes; a line Update my bag leaves alone keeps its own.
    const mutes = /group-has-\[form\[data-bag-update\]\[aria-busy=true\]\]\/bag:text-dust/
    expect(lineOf(markup, "Sabai basket with lid")).toMatch(mutes)
    expect(lineOf(markup, "Kantha stole in indigo")).not.toMatch(mutes)
  })

  it("shows no answer of Update my bag that no press on this page asked for", async () => {
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "sold_out", available_quantity: 0 }],
        ["variant_1", { state: "in_stock", available_quantity: 1 }],
      ])
    )
    const message = "Your bag has changed. Check it and try again."
    const markup = await render(null, null, {
      state: { ok: false, code: "bag_changed", message },
    })
    // An answer is shown for the press that asked for it (bag-line-forms.tsx), never on a render alone.
    expect(markup).not.toContain(message)
  })

  it("disables Checkout while ordering is paused, with the pause notice above it as its reason", async () => {
    pause.mockResolvedValue("Checkout is paused until Monday 12 October.")
    const markup = await render()
    expect(markup).toMatch(
      /<div[^>]*role="status"[^>]*id="pause-notice"[^>]*><svg[^>]*><\/svg><p class="font-bold">Checkout is paused until Monday 12 October\.<\/p><\/div>/
    )
    expect(
      markup.match(
        /<button type="button" aria-disabled="true" aria-describedby="pause-notice" class="[^"]*">Checkout<svg/g
      )
    ).toHaveLength(2)
    expect(markup.indexOf("Checkout is paused")).toBeLessThan(markup.indexOf(">Checkout<svg"))
    expect(markup).not.toContain('href="/checkout"')
    // The lines still change: their forms stay.
    expect(button(markup, 3)).toBeDefined()
  })

  it("ties both reasons to Checkout while a line cannot be bought and ordering is paused", async () => {
    pause.mockResolvedValue("Checkout is paused for now.")
    stock.mockResolvedValue(
      new Map([
        ["variant_b", { state: "sold_out", available_quantity: 0 }],
        ["variant_1", { state: "in_stock", available_quantity: 1 }],
      ])
    )
    const markup = await render()
    expect(markup).toMatch(
      /<button type="button" aria-disabled="true" aria-describedby="pause-notice bag-changed" class="[^"]*">Checkout<svg/
    )
    expect(markup).toContain("Checkout is paused for now.")
  })

  it("shows no pause notice while ordering is open", async () => {
    expect(await render()).not.toContain("pause-notice")
  })

  it("mutes the amounts a change is about to move while the pressed line's form is busy", async () => {
    const markup = await render()
    expect(lineOf(markup, "Sabai basket with lid")).toMatch(
      /class="[^"]*group-has-\[form\[aria-busy=true\]\]\/line:text-dust[^"]*"><p[^>]*>₹2,500/
    )
    expect(markup).toMatch(
      /<dd class="[^"]*\bgroup-has-\[form\[aria-busy=true\]\]\/bag:text-dust[^"]*">₹7,690<\/dd>/
    )
    expect(markup).toMatch(/<div class="group\/bag /)
  })

  it("shows a removal as the toast with Undo, which posts the piece back to the add action, above the lines and the empty bag", async () => {
    const removed: BagLineState = {
      ok: true,
      removed: {
        message: "Removed Dokra horse.",
        undo: { handle: "dokra-horse", variant: "variant_h", quantity: 2 },
        refused: "We don't have enough of Dokra horse left to put it back.",
      },
    }
    for (const lines of [bagOf(baskets(2), oneStole), null]) {
      bag.mockResolvedValue(lines)
      const toast = toastOf(await render(removed))
      // A kajal slip with its trash, its words alone in its polite region.
      // Its row wraps: the icon and a message that cannot keep 6rem beside
      // Undo and Close go over them, and Undo and Close stay together at
      // the row's end.
      expect(toast).toMatch(
        /^<div data-toast="" class="[^"]*\bmin-h-14\b[^"]*\bflex-wrap\b[^"]*\brounded-thumb bg-kajal\b[^"]*"><div class="flex min-w-0 grow basis-32 items-center gap-3"><svg aria-hidden="true" focusable="false"><\/svg><p role="status" class="min-w-0 flex-1">Removed Dokra horse\.<\/p><\/div><div class="ml-auto flex items-center gap-3">/
      )
      // Undo: the add form's own fields; the focus on it says "Undo", the region the words, once each.
      expect(toast).toContain(
        '<div class="ml-auto flex items-center gap-3"><form class="contents" action="/undo"><input type="hidden" name="handle" value="dokra-horse"/><input type="hidden" name="variant" value="variant_h"/><input type="hidden" name="quantity" value="2"/>'
      )
      expect(toast).toMatch(
        /<button type="submit" class="[^"]*\btext-haldi-soft\b[^"]*">Undo<\/button>/
      )
      expect(toast).toMatch(/<button type="button" aria-label="Close message" class="[^"]*">/)
    }
  })

  it("shows a removal's toast whatever an Undo pressed for an earlier removal answered", async () => {
    const removed: BagLineState = {
      ok: true,
      removed: {
        message: "Removed Dokra horse.",
        undo: { handle: "dokra-horse", variant: "variant_h", quantity: 1 },
        refused: "We don't have enough of Dokra horse left to put it back.",
      },
    }
    // Undo's answer counts only for the removal it was pressed for, which the
    // island records on the press; this render has had no press. Undo put
    // back, and refused, are the end-to-end tier's.
    const markup = await render(removed, {
      ok: false,
      code: "insufficient_inventory",
      message: "We don't have that many of this piece. Try a smaller number.",
    })
    expect(toastOf(markup)).toContain("Removed Dokra horse.")
  })

  it("announces a quantity change as one phrase in a status region that is there before any change", async () => {
    expect(await render()).toMatch(/<p role="status" aria-atomic="true" class="sr-only"><\/p>/)
    expect(
      await render({ ok: true, removed: null, announcement: "Quantity 3. Subtotal ₹3,750." })
    ).toContain(
      '<p role="status" aria-atomic="true" class="sr-only">Quantity 3. Subtotal ₹3,750.</p>'
    )
    // The toast's frame is there too, hidden, its polite region empty.
    expect(await render()).toContain(
      '<div class="sr-only"><div class="flex min-w-0 grow basis-32 items-center gap-3"><p role="status" class="min-w-0 flex-1"></p></div></div>'
    )
  })

  it("shows a refusal as a toast and, in the shared copy, under the line it was pressed on", async () => {
    const markup = await render({
      ok: false,
      line: "line_1",
      code: "insufficient_inventory",
      message: "We don't have that many of this piece. Try a smaller number.",
    })
    const refused =
      /<div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*"><svg[^>]*><\/svg><span>We don(&#x27;|')t have that many of this piece\. Try a smaller number\.<\/span><\/div>/
    expect(lineOf(markup, "Sabai basket with lid")).toMatch(refused)
    expect(lineOf(markup, "Kantha stole in indigo")).not.toMatch(refused)
    // The toast's alert icon in rani-soft, its words, and Close alone.
    const toast = toastOf(markup)
    expect(toast).toMatch(
      /<svg class="text-rani-soft" aria-hidden="true" focusable="false"><\/svg><p role="status" class="min-w-0 flex-1">We don(&#x27;|')t have that many of this piece\. Try a smaller number\.<\/p><\/div><div class="ml-auto flex items-center gap-3"><button type="button" aria-label="Close message"/
    )
    expect(toast).not.toContain("Undo")
  })

  it("shows a press that got no answer as the connection notice under its line, focusable, and as a toast with its title over its Small line", async () => {
    const markup = await render({
      ok: false,
      line: "line_1",
      code: "connection_failed",
      message: "Check your connection, then try again.",
    })
    expect(lineOf(markup, "Sabai basket with lid")).toMatch(
      /<div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*" tabindex="-1"><svg[^>]*><\/svg><p><span class="block font-bold">We didn(&#x27;|')t hear back from the stall<\/span> <span class="block text-small">Check your connection, then try again\.<\/span><\/p><\/div>/
    )
    expect(lineOf(markup, "Kantha stole in indigo")).not.toContain("hear back")
    const toast = toastOf(markup)
    expect(toast).toMatch(
      /<svg class="text-rani-soft" aria-hidden="true" focusable="false"><\/svg><p role="status" class="min-w-0 flex-1"><span class="block font-bold">We didn(&#x27;|')t hear back from the stall<\/span> <span class="block text-small">Check your connection, then try again\.<\/span><\/p><\/div><div class="ml-auto flex items-center gap-3"><button type="button" aria-label="Close message"/
    )
    expect(toast).not.toContain("Undo")
  })

  it("shows the stale-action notice at the line, and a failure of a line that has gone as a toast alone", async () => {
    const stale = await render({
      ok: false,
      line: "line_2",
      code: "stale_action",
      message: STALE_ACTION_MESSAGE,
    })
    expect(lineOf(stale, "Kantha stole in indigo")).toMatch(
      /<div data-slot="notice" class="[^"]*\bbg-khadi\b[^"]*"><svg[^>]*><\/svg><span>This page is out of date\. Refresh it to carry on\.<\/span><\/div>/
    )

    const gone = await render({
      ok: false,
      line: "line_9",
      code: "bag_changed",
      message: "Your bag has changed. Check it and try again.",
    })
    expect(toastOf(gone)).toContain("Your bag has changed. Check it and try again.")
    expect(gone.match(/Your bag has changed/g)).toHaveLength(1)
  })
})
