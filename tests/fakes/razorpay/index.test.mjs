// npm test: the Razorpay fake's calls that the store's own code adds to the old store's (ADR 0118).
// The store reads Razorpay's order before it takes a payment. Then what it says of a refund, held to
// what the real Razorpay answered in test mode on 23 December 2026 (ADR 0191). Runs under node:test,
// with no dependency.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, before, test } from "node:test"

import { razorpay } from "./index.mjs"

// Any key id that starts with rzp_, with a secret: the fake signs with that secret.
const KEY = `Basic ${Buffer.from("rzp_test_FakeKey:fake-key-secret").toString("base64")}`

let base
const server = createServer((request, response) =>
  razorpay(request, response, new URL(`/razorpay${request.url}`, "http://fakes"))
)
before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const post = (path, body, headers = {}) =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
const read = (orderId) => fetch(`${base}/orders/${orderId}`, { headers: { authorization: KEY } })

test("reads an order back as it was made, and as paid once the shopper pays", async () => {
  const order = { amount: 75_000, currency: "INR", receipt: "payses_test" }
  const made = await (await post("/orders", order, { authorization: KEY })).json()

  const unpaid = await read(made.id)
  assert.equal(unpaid.status, 200)
  assert.deepEqual(await unpaid.json(), made)

  await post(`/_fake/orders/${made.id}/pay`, { scenario: "paid" })
  const paid = await (await read(made.id)).json()
  assert.equal(paid.status, "paid")
  assert.equal(paid.amount_paid, made.amount)
})

test("refuses to read an order it never made, as Razorpay does", async () => {
  const response = await read("order_NeverMade")
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.description, "The id provided does not exist")
})

// ADR 0190: so a payment's own event names the payment session too, and makes the order alone.
test("a payment carries its order's notes when the checkout sends none, as a real one does", async () => {
  const notes = { attempt_id: "pa_test", medusa_session_id: "payses_test" }
  const order = { amount: 75_000, currency: "INR", receipt: "pa_test", notes }
  const made = await (await post("/orders", order, { authorization: KEY })).json()

  const paid = await (await post(`/_fake/orders/${made.id}/pay`, { scenario: "paid" })).json()
  assert.deepEqual(paid.payments[0].notes, notes)
  const own = { scenario: "paid", notes: { from: "the checkout" } }
  const noted = await (await post(`/_fake/orders/${made.id}/pay`, own)).json()
  assert.deepEqual(noted.payments[0].notes, own.notes)
})

/** A payment of ₹1,598 that the shopper made, and the calls for its refunds. */
async function paid(scenario = "paid") {
  const order = { amount: 159_800, currency: "INR", receipt: "pa_refunds" }
  const { id } = await (await post("/orders", order, { authorization: KEY })).json()
  const { payments } = await (await post(`/_fake/orders/${id}/pay`, { scenario })).json()
  const path = `/payments/${payments[0].id}`
  const headers = { authorization: KEY }
  return {
    mode: (mode) => post(`/_fake/orders/${id}/refunds`, { mode }),
    async refund(amount, receipt) {
      const answer = await post(`${path}/refund`, { amount, receipt }, headers)
      const body = await answer.json()
      return [answer.status, body.error?.description ?? body.status]
    },
    async refunds(query = "") {
      const { items } = await (await fetch(`${base}${path}/refunds${query}`, { headers })).json()
      return items.map(({ amount, receipt, status }) => [amount, receipt, status])
    },
    payment: async () => (await fetch(`${base}${path}`, { headers })).json(),
  }
}

test("takes a receipt once, whatever the amount, and lists the newest refund first", async () => {
  const { refund, refunds, payment } = await paid()
  assert.deepEqual(await refund(10_000, "A"), [200, "pending"])
  const duplicate = [400, "Duplicate receipt found for this refund request."]
  assert.deepEqual(await refund(10_000, "A"), duplicate)
  assert.deepEqual(await refund(20_000, "A"), duplicate)
  const { status, amount_refunded, refund_status } = await payment()
  assert.deepEqual([status, amount_refunded, refund_status], ["captured", 10_000, "partial"])

  assert.deepEqual(await refund(149_800, "B"), [200, "pending"])
  assert.deepEqual(await refunds(), [
    [149_800, "B", "processed"],
    [10_000, "A", "processed"],
  ])
})

test("makes one of two refunds of a payment that meet in the same moment, and the other is no valid request", async () => {
  const { refund, refunds } = await paid()
  const two = await Promise.all([refund(10_000, "A"), refund(20_000, "B")])
  assert.deepEqual(two.sort(), [
    [200, "pending"],
    [400, "invalid request sent"],
  ])
  assert.equal((await refunds()).length, 1)
})

test("gives back no more than it took, in Razorpay's words", async () => {
  const { refund, payment } = await paid()
  await refund(100_000, "A")
  const more = [400, "The refund amount provided is greater than amount captured"]
  assert.deepEqual(await refund(200_000, "B"), more)
  const total = [400, "The total refund amount is greater than the refund payment amount"]
  assert.deepEqual(await refund(60_000, "B"), total)
  await refund(59_800, "C")
  assert.equal((await payment()).status, "refunded")
  const whole = [400, "The payment has been fully refunded already"]
  assert.deepEqual(await refund(100, "D"), whole)
  assert.deepEqual(await refund(100, "A"), whole)

  const held = await paid("authorized")
  const why = "The payment status should be captured for action to be taken"
  assert.deepEqual(await held.refund(100, "A"), [400, why])
})

test("reads an empty receipt as none, and lists as many refunds as it is asked for, the newest 100 at most", async () => {
  const { refund, refunds } = await paid()
  for (let n = 1; n <= 101; n += 1) assert.deepEqual(await refund(100 + n, ""), [200, "pending"])
  assert.deepEqual((await refunds("?count=2")).slice(0, 2), [
    [201, null, "processed"],
    [200, null, "processed"],
  ])
  assert.equal((await refunds("?count=2")).length, 2)
  assert.equal((await refunds()).length, 100)
})

test("makes a refund whose answer never comes, or none at all, as the test chooses", async () => {
  const { mode, refund, refunds } = await paid()
  await mode("away")
  assert.deepEqual(await refund(10_000, "A"), [503, "The server encountered an error"])
  assert.deepEqual(await refunds(), [])

  await mode("unheard")
  await assert.rejects(refund(10_000, "A"))
  await mode("processed")
  assert.deepEqual(await refunds(), [[10_000, "A", "processed"]])
})

test("has the amount to give again once the bank failed the refund, under another receipt", async () => {
  const { mode, refund, refunds, payment } = await paid()
  await mode("failed")
  await refund(159_800, "A")
  assert.deepEqual(await refunds(), [[159_800, "A", "failed"]])
  const { status, amount_refunded, refund_status } = await payment()
  assert.deepEqual([status, amount_refunded, refund_status], ["captured", 0, null])
  await mode("processed")
  assert.equal((await refund(159_800, "A"))[0], 400)
  assert.deepEqual(await refund(159_800, "A_2"), [200, "pending"])
})
