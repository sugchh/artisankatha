// npm test: the Razorpay fake's calls that the store's own code adds to the old store's (ADR 0118).
// The store reads Razorpay's order before it takes a payment. Runs under node:test, with no
// dependency.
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

// ADR 0169: so a payment's own event names the payment session too, and makes the order alone.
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
