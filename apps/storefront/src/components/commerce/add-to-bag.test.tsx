import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { STALE_ACTION_MESSAGE, useGuardedActionState } from "@/lib/action-state"
import type { AddToBagState } from "@/lib/actions/bag"
import type { QuantityChoice } from "@/lib/bag"
import type { TonedLine } from "@/lib/product"

import { AddToBag } from "./add-to-bag"

// The buy row's island, rendered as the server renders it for each state its action can answer,
// with the action's state stubbed. The old add-to-bag.test.tsx, whole since lesson 76, with its
// quantity cases as lesson 75 changed them (ADR 0078). Its form had an id for the phone's bar,
// which sat outside it; here the bar is inside the form (ADR 0080), and two cases say so.
// The drawer an add opens, a second press, the bag's count, the focus and a step without a round
// trip are the browser's.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    CircleAlertIcon: icon,
    InfoIcon: icon,
    MinusIcon: icon,
    PauseIcon: icon,
    PlusIcon: icon,
    ShoppingBagIcon: icon,
  }
})
// Next's own Link would load the root's copy of React here: a plain link stands in for it.
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: ComponentProps<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/actions/bag", () => ({ addToBag: vi.fn() }))
vi.mock("@/lib/action-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/action-state")>()),
  useGuardedActionState: vi.fn(),
}))

const actionState = vi.mocked(useGuardedActionState)

// The static renderer writes a form's action as given: a path stands in for the dispatcher the
// hook returns, so the markup shows the form posts.
const dispatch = "/add" as unknown as (payload: unknown) => void

const render = (
  state: AddToBagState,
  {
    pending = false,
    holdsAll = false,
    choice = null,
    barLine = null,
    terms = { text: "You can't return this piece.", tone: "muted" },
    oneAtATime = false,
    pauseNotice = null,
  }: {
    pending?: boolean
    holdsAll?: boolean
    choice?: QuantityChoice | null
    barLine?: TonedLine | null
    terms?: TonedLine
    oneAtATime?: boolean
    pauseNotice?: string | null
  } = {}
) => {
  actionState.mockReturnValue([state, dispatch, pending])
  return renderToStaticMarkup(
    <AddToBag
      handle="sky-blue-floral-diary"
      variantId="variant_1"
      price="₹750"
      holdsAll={holdsAll}
      choice={choice}
      barLine={barLine}
      terms={terms}
      oneAtATime={oneAtATime}
      pauseNotice={pauseNotice}
    />
  )
}

beforeEach(() => {
  actionState.mockReset()
})

describe("AddToBag", () => {
  it("posts the page's piece and variant from a form whose button fills the row, led by the bag", () => {
    const markup = render(null)
    expect(markup).toMatch(/<form action="\/add"/)
    expect(markup).toContain('<input type="hidden" name="handle" value="sky-blue-floral-diary"/>')
    expect(markup).toContain('<input type="hidden" name="variant" value="variant_1"/>')
    expect(markup).toMatch(/<button type="submit"[^>]*class="[^"]*\bmin-h-13\b[^"]*\bw-full\b/)
    expect(markup).toMatch(/<svg[^>]*><\/svg>Add to bag<\/button>/)
    expect(markup).not.toContain("View bag")
    // The answer's region is there before any answer, so an answer is announced.
    expect(markup).toMatch(/<div role="status" aria-atomic="true"[^>]*><\/div>/)
  })

  it("still adds while ordering is paused, with the pause notice under its terms", () => {
    const markup = render(null, { pauseNotice: "Checkout is paused for now." })
    expect(markup).toMatch(
      /<p class="[^"]*">You can(?:&#x27;|')t return this piece\.<\/p><div class="mt-4"><div data-slot="notice" role="status"[^>]*><svg[^>]*><\/svg><p class="font-bold">Checkout is paused for now\.<\/p>/
    )
    expect(markup).toMatch(/<button type="submit" class="[^"]*"><svg[^>]*><\/svg>Add to bag</)
    expect(render(null)).not.toContain("paused")
  })

  it("draws the phone's buy bar inside the row's form, its one button naming the price", () => {
    const markup = render(null)
    // Inside the form, the bar's button posts the same piece and quantity as the row's.
    expect(markup).toMatch(
      /<form action="\/add".*<div class="[^"]*\bmd:hidden\b[^"]*"><div data-buy-bar="piece" class="[^"]*\bsticky\b[^"]*"><div class="max-w-measure"><button type="submit"[^>]*class="[^"]*\bw-full\b[^"]*\btabular-nums\b[^"]*"><svg[^>]*><\/svg><span[^>]*>Add to bag, ₹750<\/span><\/button><\/div><\/div><\/div><\/form>/
    )
  })

  it("names the chosen option or the terms 12 px over the bar's button, which it describes, in a bar of its own kind", () => {
    const muted = render(null, { barLine: { text: "Blouse piece: Not included", tone: "muted" } })
    expect(muted).toMatch(
      /<div data-buy-bar="piece-line"[^>]*><div class="max-w-measure"><p id="([^"]+)-bar-line" class="mb-3 truncate text-small text-dust">Blouse piece: Not included<\/p><button type="submit" aria-describedby="\1-bar-line"/
    )
    const ink = render(null, {
      barLine: { text: "Made to order: no returns, no cash on delivery.", tone: "ink" },
    })
    expect(ink).toMatch(/<p id="[^"]+" class="mb-3 truncate text-small text-kajal">Made to order/)
    expect(render(null)).not.toContain('data-buy-bar="piece-line"')
  })

  it("writes the terms under the row's button and before the bar, so the page's first copy is the one shown", () => {
    const terms = { text: "Made to order: no returns, no cash on delivery.", tone: "ink" } as const
    const markup = render(null, { terms, barLine: terms })
    expect(markup).toMatch(
      /Add to bag<\/button><p class="mt-3 text-small text-kajal">Made to order: no returns, no cash on delivery\.<\/p><div class="[^"]*\bmd:hidden\b/
    )
    expect(render(null, { terms, holdsAll: true })).toMatch(
      /View bag<\/a><p class="mt-3 text-small text-kajal">Made to order/
    )
  })

  it("states Quantity 1 over the button of a piece that goes in one at a time", () => {
    expect(render(null, { oneAtATime: true })).toMatch(
      /<p class="mb-3 text-small text-dust">Quantity 1<\/p><button type="submit"/
    )
  })

  it("gives the bar an outline View bag link once the bag holds what is available", () => {
    const markup = render(null, { holdsAll: true })
    expect(markup).toMatch(
      /<div data-buy-bar="piece"[^>]*><div class="max-w-measure"><a href="\/bag" class="[^"]*\bborder-kajal\b[^"]*">View bag<\/a><\/div><\/div>/
    )
  })

  it("says Adding, busy, while the action runs, on the bar's button too", () => {
    const markup = render(null, { pending: true })
    expect(markup).toMatch(
      /<button type="submit" aria-busy="true"[^>]*><svg data-slot="spinner"[^>]*aria-hidden="true"[^>]*>.*?<\/svg>Adding<\/button>/
    )
    expect(markup).toMatch(
      /<div data-buy-bar="piece".*<button type="submit" aria-busy="true"[^>]*><svg data-slot="spinner"[^>]*>.*?<\/svg><span[^>]*>Adding<\/span><\/button>/
    )
  })

  it("becomes an outline View bag link once the bag holds what is available", () => {
    const markup = render(null, { holdsAll: true })
    expect(markup).toMatch(
      /<a href="\/bag" class="[^"]*\bborder-kajal\b[^"]*\bw-full\b[^"]*">View bag<\/a>/
    )
    expect(markup).not.toContain("<form")
    expect(markup).not.toContain("Add to bag")
  })

  it("shows a refused second copy in the shared copy beside View bag", () => {
    const markup = render(
      {
        ok: false,
        code: "insufficient_inventory",
        message: "We don't have that many of this piece. Try a smaller number.",
      },
      { holdsAll: true }
    )
    expect(markup).toContain(">View bag</a>")
    expect(markup).toMatch(
      /<div role="status" aria-atomic="true"[^>]*><div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*"><svg[^>]*><\/svg><span>We don(&#x27;|')t have that many of this piece\. Try a smaller number\.<\/span><\/div><\/div>/
    )
  })

  it("shows nothing in the answer's region after an add, and no line under the button: the drawer confirms it", () => {
    const markup = render({
      ok: true,
      drawer: {
        line: {
          title: "Sky Blue Floral Diary",
          option: null,
          craftLine: "Kantha, Birbhum",
          quantity: "Quantity 1",
          price: "₹750",
          photo: null,
        },
        subtotalLabel: "Bag subtotal, 1 piece",
        subtotal: "₹750",
        notes: {
          free: { text: "Add ₹750 more for free delivery.", met: false },
          cash: "Cash on delivery is available for this bag.",
          line: "Add ₹750 more for free delivery. Cash on delivery is available for this bag.",
        },
        pauseNotice: null,
        announcement: "Added. Subtotal ₹750.",
      },
      checkoutHref: "/checkout",
    })
    expect(markup).toMatch(/<div role="status" aria-atomic="true"[^>]*><\/div>/)
    // The header counts the bag, and the drawer says what it holds (ADR 0079).
    expect(markup).not.toContain('<p role="status"')
  })

  it("shows a refusal in the action's own words, in an error notice in the answer's region", () => {
    const markup = render({
      ok: false,
      code: "unavailable",
      message: "This piece is no longer available.",
    })
    expect(markup).toMatch(
      /<div role="status" aria-atomic="true"[^>]*><div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*"><svg[^>]*><\/svg><span>This piece is no longer available\.<\/span><\/div><\/div>/
    )
    expect(markup).toContain(">Add to bag</button>")
  })

  it("shows the stale-action notice in place, with the form still there to submit again after a refresh", () => {
    const markup = render({ ok: false, code: "stale_action", message: STALE_ACTION_MESSAGE })
    expect(markup).toMatch(
      /<div data-slot="notice" class="[^"]*\bbg-khadi\b[^"]*"><svg[^>]*><\/svg><span>This page is out of date\. Refresh it to carry on\.<\/span><\/div>/
    )
    expect(markup).toContain(">Add to bag</button>")
  })

  it("shows the connection notice when the press got no answer, the notice focusable and the form still there", () => {
    const markup = render({
      ok: false,
      code: "connection_failed",
      message: "Check your connection, then try again.",
    })
    expect(markup).toMatch(
      /<div role="status" aria-atomic="true"[^>]*><div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*" tabindex="-1"><svg[^>]*><\/svg><p><span class="block font-bold">We didn(&#x27;|')t hear back from the stall<\/span> <span class="block text-small">Check your connection, then try again\.<\/span><\/p><\/div><\/div>/
    )
    expect(markup).toContain(">Add to bag</button>")
  })

  describe("the quantity choice", () => {
    // The old cases, as the server draws the row. The old minus and plus were submit buttons of the
    // form, so that a press before the page's scripts ran posted it and the answer drew the next
    // quantity. Next.js 16.4.6 doesn't draw an answer into the page a plain post loads, so here
    // they are plain buttons that step the quantity in the browser: a case finds each by its name,
    // and the quantity at its stop is the browser case's (ADR 0078).
    const three = { max: 3, note: null, limit: "No more available" }
    const buttonOf = (markup: string, name: "Decrease quantity" | "Increase quantity") =>
      markup.match(new RegExp(`<button type="button" aria-label="${name}"[^>]*>`))?.[0]

    it("is not there for a piece that goes in once: no buttons, no quantity field", () => {
      const markup = render(null)
      expect(markup).not.toContain("quantity")
      expect(markup).not.toContain("Quantity")
    })

    it("starts at one between two 44px buttons inside the form, in a pill, with no count beside them, which the stock line gives", () => {
      const markup = render(null, { choice: three })
      expect(markup).toMatch(
        /<div role="group" aria-label="Quantity" class="[^"]*\brounded-pill\b[^"]*\bborder-sutli\b/
      )
      for (const name of ["Decrease quantity", "Increase quantity"] as const) {
        expect(buttonOf(markup, name)).toMatch(/class="[^"]*\bsize-11\b/)
      }
      expect(markup).toMatch(
        /<span id="[^"]+" role="status" aria-atomic="true"[^>]*><span class="sr-only">Quantity <\/span>1<\/span>/
      )
      expect(markup).toContain('<input type="hidden" name="quantity" value="1"/>')
      expect(markup).not.toContain("available")
      // The pill sits inside the form the "Add to bag" button submits, which posts the quantity.
      expect(markup.indexOf("<form")).toBeLessThan(markup.indexOf('aria-label="Quantity"'))
      expect(markup.indexOf('name="quantity"')).toBeLessThan(markup.indexOf("Add to bag</button>"))
    })

    it("stops minus at one, tied to the quantity, with the buttons named for what they do", () => {
      const markup = render(null, { choice: three })
      const quantity = markup.match(/<span id="([^"]+)" role="status"/)?.[1]
      expect(buttonOf(markup, "Decrease quantity")).toContain(`aria-describedby="${quantity}"`)
      expect(buttonOf(markup, "Decrease quantity")).toContain('aria-disabled="true"')
      expect(buttonOf(markup, "Increase quantity")).not.toContain('aria-disabled="')
    })

    it("stops both buttons while an add is on its way", () => {
      const markup = render(null, { choice: three, pending: true })
      expect(buttonOf(markup, "Decrease quantity")).toContain('aria-disabled="true"')
      expect(buttonOf(markup, "Increase quantity")).toContain('aria-disabled="true"')
    })

    it("hides the pill from a browser that runs no script, whose row adds one", () => {
      const markup = render(null, { choice: three })
      expect(markup).toMatch(
        /<div class="[^"]*\[@media\(scripting:none\)\]:hidden[^"]*"><div role="group"/
      )
    })

    it("says how many more can go in, and why, once the bag took some", () => {
      const choice = {
        max: 2,
        note: "2 more available. Your bag holds 1.",
        limit: "No more available. Your bag holds 1.",
      }
      const one = render(null, { choice })
      expect(one).toMatch(
        /<p id="[^"]+" class="[^"]*\btext-dust\b[^"]*">2 more available\. Your bag holds 1\.<\/p>/
      )
      expect(one).not.toContain("No more available")
    })

    it("shows no words beside the buttons until the choice reaches the most", () => {
      const markup = render(null, { choice: { max: 10, note: null, limit: "No more available" } })
      expect(markup).not.toContain("available")
      expect(buttonOf(markup, "Increase quantity")).not.toContain("aria-describedby")
    })

    it("goes with the form once the bag holds what is available", () => {
      const markup = render(null, { holdsAll: true })
      expect(markup).not.toContain("Quantity")
    })
  })
})
