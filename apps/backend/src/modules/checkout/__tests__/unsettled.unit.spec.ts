import { findUnsettled } from "../unsettled"

// Whether an account has a payment that isn't over (ADR 0215), from its attempts and the clock.

const NOW = new Date("2026-12-26T12:00:00Z")
const HOUR = 3_600_000
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR)

type Attempt = Parameters<typeof findUnsettled>[0][number]

/** An attempt whose ten minutes ran out `hours` ago. */
const attempt = (hours: number, change: Partial<Attempt>): Attempt => ({
  id: "pa_one",
  status: "expired",
  end_reason: "lapsed",
  provider: "razorpay",
  created_at: new Date(ago(hours).getTime() - 10 * 60_000),
  expires_at: ago(hours),
  last_reconciled_at: null,
  refund_id: null,
  refund_failing_since: null,
  late: false,
  ...change,
})

it.each<[string, string | null, Attempt]>([
  ["holds its pieces", "open", attempt(-0.1, { status: "active", end_reason: null })],
  ["is becoming an order", "open", attempt(1, { status: "settling", end_reason: null })],
  [
    "is a cash order that is being placed",
    "open",
    attempt(-0.1, { status: "active", end_reason: null, provider: "cod" }),
  ],
  [
    "ran out unpaid a minute ago, before the job's next run",
    "may_arrive",
    attempt(1 / 60, { status: "active", end_reason: null }),
  ],
  ["ran out unpaid an hour ago", "may_arrive", attempt(1, {})],
  ["was replaced by a newer one", "may_arrive", attempt(1, { end_reason: "superseded" })],
  ["was given up", null, attempt(30, { end_reason: "abandoned" })],
  ["became an order", null, attempt(1, { status: "converted", end_reason: null })],
  ["is going back", "going_back", attempt(1, { status: "refund_pending", refund_id: "rfnd_one" })],
  ["went back", null, attempt(1, { status: "refunded", refund_id: "rfnd_one" })],
  [
    "couldn't go back 29 days ago",
    "not_sent_back",
    attempt(700, { status: "refund_failed", refund_failing_since: ago(29 * 24) }),
  ],
  [
    "couldn't go back 31 days ago, which the operator was told of each day",
    null,
    attempt(750, { status: "refund_failed", refund_failing_since: ago(31 * 24) }),
  ],
])("a payment that %s keeps the account as %s", (_, kind, one) => {
  expect(findUnsettled([one], NOW)?.kind ?? null).toBe(kind)
})

it("says until when one could arrive: the end of its 72 hours, and the job's hour after it", () => {
  const found = findUnsettled([attempt(1, {}), attempt(3, { id: "pa_two" })], NOW)
  expect(found).toEqual({ kind: "may_arrive", attempt_id: "pa_one", until: ago(-72) })
})

it("names the one that the operator can act on first", () => {
  const all = [
    attempt(1, { id: "pa_unpaid" }),
    attempt(1, { id: "pa_back", status: "refund_pending" }),
    attempt(-0.1, { id: "pa_open", status: "active", end_reason: null }),
  ]
  expect(findUnsettled(all, NOW)?.attempt_id).toBe("pa_open")
  expect(findUnsettled(all.slice(0, 2), NOW)?.attempt_id).toBe("pa_back")
  expect(findUnsettled([], NOW)).toBeNull()
})
