import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { STALE_ACTION_MESSAGE, useGuardedActionState } from "@/lib/action-state"
import type { AddToBagState } from "@/lib/actions/bag"

import { AddToBag } from "./add-to-bag"

// The buy row's island, rendered as the server renders it for each state its action can answer,
// with the action's state stubbed. The store's own cases, from the old add-to-bag.test.tsx: its
// quantity and buy bar cases come with lessons 74 and 76, and the old file whole with the bag
// drawer (lesson 75). A second press, the bag's count and the focus are the browser's.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { CircleAlertIcon: icon, InfoIcon: icon, ShoppingBagIcon: icon }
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

const render = (state: AddToBagState, { pending = false, inBag = 0, holdsAll = false } = {}) => {
  actionState.mockReturnValue([state, dispatch, pending])
  return renderToStaticMarkup(
    <AddToBag
      handle="sky-blue-floral-diary"
      variantId="variant_1"
      inBag={inBag}
      holdsAll={holdsAll}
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

  it("says Adding, busy, while the action runs", () => {
    const markup = render(null, { pending: true })
    expect(markup).toMatch(
      /<button type="submit" aria-busy="true"[^>]*><svg data-slot="spinner"[^>]*aria-hidden="true"[^>]*>.*?<\/svg>Adding<\/button>/
    )
  })

  it("becomes an outline View bag link once the bag holds what is available", () => {
    const markup = render(null, { inBag: 3, holdsAll: true })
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
      { inBag: 3, holdsAll: true }
    )
    expect(markup).toContain(">View bag</a>")
    expect(markup).toMatch(
      /<div role="status" aria-atomic="true"[^>]*><div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*"><svg[^>]*><\/svg><span>We don(&#x27;|')t have that many of this piece\. Try a smaller number\.<\/span><\/div><\/div>/
    )
  })

  it("says how many of the piece the bag holds, under the button", () => {
    expect(render(null, { inBag: 2 })).toMatch(/<p role="status"[^>]*>2 in your bag<\/p>/)
    expect(render(null)).not.toContain("in your bag")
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
})
