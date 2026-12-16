// npm test: the one server of the fake services (ADR 0118). It answers the health check that
// Playwright waits for, sends each request to the fake its first path segment names, and listens on
// this machine only. Each fake's own calls have their own test beside it. Runs under node:test, with
// no dependency.
import assert from "node:assert/strict"
import { after, before, test } from "node:test"

import { startFakes } from "./server.mjs"

// Any key id that starts with rzp_, with a secret: the Razorpay fake signs with that secret.
const RAZORPAY_KEY = `Basic ${Buffer.from("rzp_test_FakeKey:fake-key-secret").toString("base64")}`

let server
let base
before(async () => {
  server = await startFakes(0)
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const post = (path, body, headers = {}) =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
const newOrder = () =>
  post(
    "/razorpay/orders",
    { amount: 75_000, currency: "INR", receipt: "payses_test" },
    { authorization: RAZORPAY_KEY }
  )

test("answers the health check that Playwright waits for", async () => {
  const response = await fetch(`${base}/health`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { status: "ok" })
})

test("listens on this machine only", () => {
  assert.equal(server.address().address, "127.0.0.1")
})

test("sends each request to the fake its first path segment names", async () => {
  const order = await newOrder()
  assert.equal(order.status, 200)
  assert.match((await order.json()).id, /^order_/)

  const login = await post("/shiprocket/auth/login", { email: "api@example.com", password: "x" })
  assert.equal(login.status, 200)

  const certs = await fetch(`${base}/google/oauth2/v3/certs`)
  assert.equal((await certs.json()).keys.length, 1)

  const siteverify = await post("/cloudflare/turnstile/v0/siteverify", {
    secret: "1x0000000000000000000000000000000AA",
    response: "XXXX.DUMMY.TOKEN.XXXX",
  })
  assert.equal((await siteverify.json()).success, true)

  const sent = await fetch(`${base}/ses/sent?to=nobody%40example.com`)
  assert.deepEqual(await sent.json(), { messages: [] })
})

test("answers 404 for a path no fake answers", async () => {
  const response = await fetch(`${base}/stripe/v1/charges`)
  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { error: "no fake answers this path" })
})
