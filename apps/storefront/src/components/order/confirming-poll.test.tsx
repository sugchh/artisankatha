import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ConfirmingView, pollAttempt, type PollDeps } from "./confirming-poll"

// The payment-confirming poll (04 E.3, E.4.8): asked at once and then every
// interval until the window closes, it moves to the order's page when the
// attempt converts, renders the page again when the attempt ended without
// one, keeps asking through a failed request, and gives up quietly when the
// minute is over. The loop runs on an injected clock, sleep and fetch here;
// a browser runs it in the e2e tier. The view says only what the server
// handed it, in a polite status region that exists before it speaks.
//
// The old store's confirming-poll.test.tsx. Its changes: every answer about the payment is a 200,
// and any other status no answer, so an attempt the shopper can't read ends with a 200; the view
// keeps the room of its longest line from the first paint, its other lines unseen beside the
// status region, which names its phase; and a line may end with the way to Your orders. The cases
// for each request's deadline, for a path with a control character, and for the line's room are
// the store's own.

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: { pathname: string }; prefetch?: boolean }) => {
    // Next's own prop, which no anchor takes.
    void prefetch
    return (
      <a href={href.pathname} {...rest}>
        {children}
      </a>
    )
  },
}))
vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))

const ORDERS = { label: "Your orders", href: "/account" }
const WORDS = {
  waiting: { before: "This page opens your order by itself.", link: null, after: "" },
  timedOut: {
    before: "It can take a few minutes. Reload this page to check, or look in",
    link: ORDERS,
    after: "later.",
  },
  opening: { before: "Your payment is through. Opening your order.", link: null, after: "" },
}

function deps(answers: (Response | Error)[], over: Partial<PollDeps> = {}) {
  let clock = 0
  const asked: string[] = []
  const signals: AbortSignal[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    asked.push(input)
    if (init?.signal) signals.push(init.signal)
    const next = answers.shift() ?? new Response(JSON.stringify({ state: "confirming" }))
    if (next instanceof Error) throw next
    return next
  })
  const sleep = vi.fn(async (ms: number) => {
    clock += ms
  })
  return {
    asked,
    signals,
    sleep,
    deps: {
      path: "/api/attempts/pa_1",
      intervalMs: 3_000,
      windowMs: 60_000,
      fetch: fetch as unknown as typeof globalThis.fetch,
      sleep,
      now: () => clock,
      signal: new AbortController().signal,
      ...over,
    } satisfies PollDeps,
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

afterEach(() => {
  vi.restoreAllMocks()
})

describe("pollAttempt", () => {
  it("asks at once and moves to the order's page when the attempt has converted", async () => {
    const {
      deps: d,
      asked,
      sleep,
    } = deps([json({ state: "placed", href: "/order/confirmed/1042" })])
    expect(await pollAttempt(d)).toEqual({ state: "placed", href: "/order/confirmed/1042" })
    expect(asked).toEqual(["/api/attempts/pa_1"])
    expect(sleep).not.toHaveBeenCalled()
  })

  it("keeps asking every interval while the payment is being confirmed", async () => {
    const {
      deps: d,
      asked,
      sleep,
    } = deps([
      json({ state: "confirming" }),
      json({ state: "confirming" }),
      json({ state: "placed", href: "/order/confirmed/1042" }),
    ])
    expect(await pollAttempt(d)).toEqual({ state: "placed", href: "/order/confirmed/1042" })
    expect(asked).toHaveLength(3)
    expect(sleep).toHaveBeenCalledWith(3_000)
  })

  it("keeps asking through a request that failed or a backend that could not answer", async () => {
    const { deps: d, asked } = deps([
      new TypeError("Failed to fetch"),
      json({ state: "confirming" }, 503),
      new Response("<html>", { status: 502 }),
      json({ state: "placed", href: "/order/confirmed/7" }),
    ])
    expect(await pollAttempt(d)).toEqual({ state: "placed", href: "/order/confirmed/7" })
    expect(asked).toHaveLength(4)
  })

  it("moves only to a path of this site, never to another host", async () => {
    const { deps: d, asked } = deps([
      json({ state: "placed", href: "//evil.example/order" }),
      json({ state: "placed", href: "https://evil.example/" }),
      json({ state: "placed", href: "/order/confirmed/9" }),
    ])
    expect(await pollAttempt(d)).toEqual({ state: "placed", href: "/order/confirmed/9" })
    expect(asked).toHaveLength(3)
  })

  it("stops for an attempt that ended without an order, or one the cart cannot read", async () => {
    expect(await pollAttempt(deps([json({ state: "ended" })]).deps)).toEqual({ state: "ended" })
    // The route answers an attempt the shopper can't read with the same 200: any other status is
    // no answer, and the poll asks again.
    const { deps: d, asked } = deps([json({ state: "ended" }, 404), json({ state: "ended" })])
    expect(await pollAttempt(d)).toEqual({ state: "ended" })
    expect(asked).toHaveLength(2)
  })

  it("gives up once the minute is over, having asked once an interval", async () => {
    const { deps: d, asked } = deps([])
    expect(await pollAttempt(d)).toEqual({ state: "timed_out" })
    // At 0, 3, 6 … 57 seconds; the next would be past the minute.
    expect(asked).toHaveLength(20)
  })

  it("stops when the page goes away", async () => {
    const controller = new AbortController()
    const { deps: d, asked, sleep } = deps([], { signal: controller.signal })
    sleep.mockImplementation(async () => {
      controller.abort()
    })
    expect(await pollAttempt(d)).toEqual({ state: "aborted" })
    expect(asked).toHaveLength(1)
  })

  it("moves to no path with a control character, which the address parser would drop into another host", async () => {
    const { deps: d, asked } = deps([
      json({ state: "placed", href: "/\t/evil.example" }),
      json({ state: "placed", href: "/\n/evil.example" }),
      json({ state: "placed", href: "/\\evil.example" }),
      json({ state: "placed", href: "/order/confirmed/9" }),
    ])
    expect(await pollAttempt(d)).toEqual({ state: "placed", href: "/order/confirmed/9" })
    expect(asked).toHaveLength(4)
  })

  it("lets each request wait no longer than what is left of the minute, and stops it when the page goes", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    const controller = new AbortController()
    const { deps: d, signals } = deps(
      [json({ state: "confirming" }), json({ state: "placed", href: "/order/confirmed/9" })],
      { signal: controller.signal }
    )
    await pollAttempt(d)
    expect(timeout.mock.calls).toEqual([[60_000], [57_000]])
    expect(signals.some((signal) => signal.aborted)).toBe(false)
    controller.abort()
    expect(signals.every((signal) => signal.aborted)).toBe(true)
  })
})

describe("ConfirmingView", () => {
  const at = (phase: Parameters<typeof ConfirmingView>[0]["phase"]) =>
    renderToStaticMarkup(<ConfirmingView phase={phase} words={WORDS} />)
  const region = (markup: string) => /<p role="status"[^>]*>(.*?)<\/p>/.exec(markup)?.[0] ?? ""

  it("keeps an empty polite status region before the poll starts, as the server renders it", () => {
    expect(region(at(null))).toBe('<p role="status" class="[grid-area:1/1]"></p>')
  })

  it("says the page moves on by itself while it asks, and that it may be closed once it stops", () => {
    expect(region(at("waiting"))).toContain(">This page opens your order by itself.</p>")
    expect(region(at("timedOut"))).toMatch(
      /It can take a few minutes\. Reload this page to check, or look in <a href="\/account"[^>]*>Your orders<\/a> later\.<\/p>/
    )
    expect(region(at("opening"))).toContain(">Your payment is through. Opening your order.</p>")
  })

  it("never says the payment failed", () => {
    for (const phase of ["waiting", "timedOut", "opening"] as const) {
      expect(at(phase)).not.toMatch(/fail/i)
    }
  })

  // The store's own: the line's room is its longest words' from the first paint, so nothing moves
  // when it speaks, and the status region names its phase for the page's dots.
  it("keeps every line in its one cell, unseen but the one it says, and names its phase", () => {
    const markup = at("waiting")
    const unseen = [
      ...markup.matchAll(/<p aria-hidden="true" class="invisible \[grid-area:1\/1\]">/g),
    ]
    expect(unseen).toHaveLength(3)
    expect(region(markup)).toContain('data-phase="waiting"')
    expect(region(at(null))).not.toContain("data-phase")
  })
})
