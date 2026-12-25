// The Razorpay stub (04 F.1, F.9, ADR-37), mounted under /razorpay by
// server.mjs and selected by RAZORPAY_API_BASE_URL, which stands for the
// live root https://api.razorpay.com/v1. It answers the calls the store
// makes, in the shapes of the live API, with HTTP basic authentication by
// the key id and secret: create and read an order, list an order's
// payments, read, capture and refund a payment, and list or read a
// payment's refunds.
//
// The orders live in memory, keyed by their id, so a test touches only its
// own orders and any two can run at once. What happens to an order is the
// scenario its test chooses, through the control paths under /razorpay/_fake
// that stand for the shopper in Razorpay Checkout and for Razorpay's
// dashboard:
//
//   POST /_fake/orders/:id/pay { scenario, notes?, webhook_secret?, refund? }
//        the shopper pays (or fails to). Scenarios (04 F.1's list):
//          paid                  one payment, captured by auto-capture
//          authorized            one payment, not yet captured
//          failed                one failed payment, the order unpaid
//          failed_then_captured  a failed UPI attempt, then a captured one
//          two_captured          two captured payments on the one order
//        A late payment is `paid` called after the attempt's deadline: the
//        fake keeps no clock. A dismissed Checkout is no call at all.
//        `refund: "refused"` sets the order's refund mode (below). The
//        answer holds the payments, the fields Checkout hands the browser's
//        handler (signed with the key secret that created the order), and,
//        when `webhook_secret` is given, the webhook deliveries Razorpay
//        would send, each with its raw body and its X-Razorpay-Signature,
//        for the caller to post in any order, twice, or not at all.
//   POST /_fake/orders/:id/refunds { mode }
//        the refund mode of the order's payments: `processed` (the default:
//        a refund is created `pending`, and the next read through the API
//        finds it `processed` with an ARN, as the reconciler's re-read and
//        Order operations do), `failed` (created `pending`, and the next
//        read finds it `failed`, as when the bank sends it back, and the
//        payment has its amount to give again), `refused` (Razorpay refuses
//        every refund for its low balance, until the mode is set back for a
//        re-drive), `unheard` (the refund is made, and the connection closes
//        with no answer) or `away` (503, and no refund is made).
//
//        A refund is answered as the real Razorpay answered in test mode on
//        23 December 2026 (ADR 0191): a receipt is taken once, whatever the
//        amount, no more is given back than was captured, the words of each
//        refusal are its own, and a list has the newest refund first, 100 of
//        them at most, though Razorpay's documents say 10 by default. While
//        it makes one, which took the real one some 2 seconds, another of the
//        same payment is "invalid request sent" (24 December 2026). That a
//        failed refund keeps its receipt is a guess, the harder way: test
//        mode never fails one.
//   POST /_fake/orders/:id/outage { reads, after? }
//        Razorpay down for this order's payments: with `reads: "down"`, the
//        list of the order's payments and every read of their refunds
//        answer 503 once `after` more of those reads (0 by default) have
//        been answered as usual, until `reads: "up"` brings it back. A read
//        the store makes before an outage begins, and the next one failing,
//        stand for Razorpay going down between settle's look at the payment
//        and Medusa's authorisation of it. With `reads: "slow"` each of
//        those reads is answered 3 seconds late: longer than the checkout
//        waits as it opens (ADR 0196), and less than the store's client does.
//   GET  /_fake/checkout/redirect?order_id&callback_url&scenario
//        redirect mode (in-app browsers): pays, then answers the page that
//        posts the handler's fields to callback_url as a form, or, when the
//        scenario pays nothing, Razorpay's error fields.
//   GET  /_fake/orders/:id
//        the order, its payments and its refunds, for a test to read.
//
// Razorpay down at Pay: an order for an amount whose rupees end in 503
// (₹1,503, ₹2,503, …) is answered 503, as the Shiprocket fake's PIN 990503
// is.

import { createHmac, randomBytes } from "node:crypto"
import { setTimeout } from "node:timers/promises"

const orders = new Map()
const payments = new Map()

const SCENARIOS = {
  paid: ["captured"],
  authorized: ["authorized"],
  failed: ["failed"],
  failed_then_captured: ["failed", "captured"],
  two_captured: ["captured", "captured"],
}

const OUTAGE_RUPEES = 503

const OUTAGES = ["down", "slow", "up"]

const REFUND_MODES = ["processed", "failed", "refused", "unheard", "away"]

const MOST_REFUNDS = 100
/** What a slow read of an order's payments takes. */
const SLOW_MS = 3_000
/** Long enough for a second request of the same moment to meet the first. */
const MAKING_MS = 25

const LOW_BALANCE =
  "Your account does not have enough balance to carry out the refund operation. You can add funds to your account from your Razorpay dashboard or capture new payments."

export async function razorpay(request, response, url) {
  const path = url.pathname.replace(/^\/razorpay/, "").replace(/\/$/, "")

  if (path.startsWith("/_fake/")) return control(request, response, url, path)

  const secret = keySecretOf(request.headers.authorization ?? "")
  if (!secret) {
    return error(response, 401, "BAD_REQUEST_ERROR", "Authentication failed")
  }

  let match
  if (request.method === "POST" && path === "/orders") {
    return createOrder(response, await readJson(request), secret)
  }
  // The store reads the order before it takes a payment, to check it is the session's (ADR 0118).
  if (request.method === "GET" && (match = path.match(/^\/orders\/([^/]+)$/))) {
    const entry = orders.get(match[1])
    if (!entry) return error(response, 400, "BAD_REQUEST_ERROR", "The id provided does not exist")
    return json(response, 200, entry.order)
  }
  if (request.method === "GET" && (match = path.match(/^\/orders\/([^/]+)\/payments$/))) {
    const order = orders.get(match[1])
    // The real one lists no payment of an order it doesn't know, and refuses to read that order (seen
    // in test mode, 23 December 2026).
    if (!order) return json(response, 200, { entity: "collection", count: 0, items: [] })
    if (await down(order))
      return error(response, 503, "SERVER_ERROR", "The server encountered an error")
    const items = order.payments.map((id) => payments.get(id)).reverse()
    return json(response, 200, { entity: "collection", count: items.length, items })
  }
  if (request.method === "GET" && (match = path.match(/^\/payments\/([^/]+)$/))) {
    const payment = payments.get(match[1])
    if (!payment) return error(response, 400, "BAD_REQUEST_ERROR", "The id provided does not exist")
    return json(response, 200, payment)
  }
  if (request.method === "POST" && (match = path.match(/^\/payments\/([^/]+)\/capture$/))) {
    return capture(response, match[1], await readJson(request))
  }
  if (request.method === "POST" && (match = path.match(/^\/payments\/([^/]+)\/refund$/))) {
    return refund(response, match[1], await readJson(request))
  }
  if (request.method === "GET" && (match = path.match(/^\/payments\/([^/]+)\/refunds$/))) {
    const payment = payments.get(match[1])
    if (!payment) return error(response, 400, "BAD_REQUEST_ERROR", "The id provided does not exist")
    const entry = orders.get(payment.order_id)
    if (await down(entry))
      return error(response, 503, "SERVER_ERROR", "The server encountered an error")
    const items = entry.refunds
      .filter((r) => r.payment_id === payment.id)
      .map((r) => settled(entry, r))
      .reverse()
      .slice(0, Math.min(Number(url.searchParams.get("count") ?? MOST_REFUNDS), MOST_REFUNDS))
    return json(response, 200, { entity: "collection", count: items.length, items })
  }
  if (request.method === "GET" && (match = path.match(/^\/payments\/([^/]+)\/refunds\/([^/]+)$/))) {
    const payment = payments.get(match[1])
    const entry = payment && orders.get(payment.order_id)
    const found = entry?.refunds.find((r) => r.id === match[2])
    if (!found) return error(response, 400, "BAD_REQUEST_ERROR", "The id provided does not exist")
    if (await down(entry))
      return error(response, 503, "SERVER_ERROR", "The server encountered an error")
    return json(response, 200, settled(entry, found))
  }
  return error(response, 404, "NOT_FOUND", "the Razorpay fake does not answer this path")
}

function createOrder(response, body, secret) {
  const amount = body?.amount
  if (!Number.isSafeInteger(amount) || amount < 100) {
    return error(response, 400, "BAD_REQUEST_ERROR", "The amount must be atleast INR 1.00")
  }
  if (body.currency !== "INR") {
    return error(response, 400, "BAD_REQUEST_ERROR", "The currency should be INR")
  }
  if (typeof body.receipt === "string" && body.receipt.length > 40) {
    return error(response, 400, "BAD_REQUEST_ERROR", "receipt: the length must be at most 40")
  }
  if (Math.floor(amount / 100) % 1000 === OUTAGE_RUPEES) {
    return error(response, 503, "SERVER_ERROR", "The server encountered an error")
  }
  const order = {
    id: `order_${token()}`,
    entity: "order",
    amount,
    amount_paid: 0,
    amount_due: amount,
    currency: "INR",
    receipt: body.receipt ?? null,
    offer_id: null,
    status: "created",
    attempts: 0,
    notes: body.notes && Object.keys(body.notes).length > 0 ? body.notes : [],
    created_at: now(),
  }
  orders.set(order.id, { order, secret, payments: [], refunds: [], refundMode: "processed" })
  return json(response, 200, order)
}

function capture(response, paymentId, body) {
  const payment = payments.get(paymentId)
  if (!payment) return error(response, 400, "BAD_REQUEST_ERROR", "The id provided does not exist")
  if (payment.status === "captured") {
    return error(response, 400, "BAD_REQUEST_ERROR", "This payment has already been captured")
  }
  if (payment.status !== "authorized") {
    return error(
      response,
      400,
      "BAD_REQUEST_ERROR",
      "Only payments which have been authorized and not yet captured can be captured"
    )
  }
  if (body?.amount !== payment.amount || body?.currency !== payment.currency) {
    return error(
      response,
      400,
      "BAD_REQUEST_ERROR",
      "Capture amount must be equal to the amount authorized"
    )
  }
  payment.status = "captured"
  payment.captured = true
  markPaid(orders.get(payment.order_id))
  return json(response, 200, payment)
}

async function refund(response, paymentId, body) {
  const payment = payments.get(paymentId)
  if (!payment) return error(response, 400, "BAD_REQUEST_ERROR", "The id provided does not exist")
  const entry = orders.get(payment.order_id)
  const refused = (description) => error(response, 400, "BAD_REQUEST_ERROR", description)
  if (entry.refundMode === "away") {
    return error(response, 503, "SERVER_ERROR", "The server encountered an error")
  }
  if (entry.refundMode === "refused") return refused(LOW_BALANCE)
  if (payment.status === "refunded") return refused("The payment has been fully refunded already")
  if (payment.status !== "captured") {
    return refused("The payment status should be captured for action to be taken")
  }
  const used = (r) => r.payment_id === payment.id && r.receipt === body.receipt
  if (body?.receipt && entry.refunds.some(used)) {
    return refused("Duplicate receipt found for this refund request.")
  }
  const amount = body?.amount ?? payment.amount - payment.amount_refunded
  if (!Number.isSafeInteger(amount) || amount < 100) {
    return refused("The amount must be atleast INR 1.00")
  }
  if (amount > payment.amount - payment.amount_refunded) {
    // Alone it is more than was captured, or it is so beside what went back already.
    return refused(
      amount > payment.amount
        ? "The refund amount provided is greater than amount captured"
        : "The total refund amount is greater than the refund payment amount"
    )
  }
  if (entry.making) return refused("invalid request sent")
  entry.making = true
  await setTimeout(MAKING_MS)
  entry.making = false
  const created = {
    id: `rfnd_${token()}`,
    entity: "refund",
    amount,
    currency: payment.currency,
    payment_id: payment.id,
    notes: body?.notes && Object.keys(body.notes).length > 0 ? body.notes : [],
    receipt: body?.receipt || null,
    acquirer_data: { arn: null },
    created_at: now(),
    batch_id: null,
    status: "pending",
    speed_processed: "normal",
    speed_requested: body?.speed ?? "normal",
  }
  entry.refunds.push(created)
  countRefunds(payment, entry)
  if (entry.refundMode === "unheard") return response.destroy()
  return json(response, 200, created)
}

// What a payment says of its refunds: one that its bank failed gave its amount back.
function countRefunds(payment, entry) {
  payment.amount_refunded = entry.refunds
    .filter((r) => r.payment_id === payment.id && r.status !== "failed")
    .reduce((sum, r) => sum + r.amount, 0)
  const all = payment.amount_refunded === payment.amount
  payment.refund_status = all ? "full" : payment.amount_refunded > 0 ? "partial" : null
  payment.status = all ? "refunded" : "captured"
}

async function control(request, response, url, path) {
  let match
  if (request.method === "POST" && (match = path.match(/^\/_fake\/orders\/([^/]+)\/pay$/))) {
    const entry = orders.get(match[1])
    if (!entry) return error(response, 404, "NOT_FOUND", "no such order at the fake")
    const body = (await readJson(request)) ?? {}
    const paid = pay(entry, body)
    if (!paid) return error(response, 400, "BAD_REQUEST_ERROR", `unknown scenario ${body.scenario}`)
    return json(response, 200, paid)
  }
  if (request.method === "GET" && path === "/_fake/checkout/redirect") {
    const entry = orders.get(url.searchParams.get("order_id") ?? "")
    const callback = url.searchParams.get("callback_url") ?? ""
    if (!entry || !/^https?:\/\//.test(callback)) {
      return error(response, 400, "BAD_REQUEST_ERROR", "order_id and callback_url are required")
    }
    const paid = pay(entry, { scenario: url.searchParams.get("scenario") ?? "paid" })
    if (!paid) return error(response, 400, "BAD_REQUEST_ERROR", "unknown scenario")
    return redirectPage(response, callback, paid.handler ?? failureFields(entry, paid.payments))
  }
  if (request.method === "POST" && (match = path.match(/^\/_fake\/orders\/([^/]+)\/refunds$/))) {
    const entry = orders.get(match[1])
    if (!entry) return error(response, 404, "NOT_FOUND", "no such order at the fake")
    const { mode } = (await readJson(request)) ?? {}
    if (!REFUND_MODES.includes(mode))
      return error(response, 400, "BAD_REQUEST_ERROR", `unknown refund mode ${mode}`)
    entry.refundMode = mode
    return json(response, 200, { refund_mode: mode })
  }
  if (request.method === "POST" && (match = path.match(/^\/_fake\/orders\/([^/]+)\/outage$/))) {
    const entry = orders.get(match[1])
    if (!entry) return error(response, 404, "NOT_FOUND", "no such order at the fake")
    const { reads, after = 0 } = (await readJson(request)) ?? {}
    if (!OUTAGES.includes(reads))
      return error(response, 400, "BAD_REQUEST_ERROR", `unknown reads ${reads}`)
    if (!Number.isSafeInteger(after) || after < 0)
      return error(response, 400, "BAD_REQUEST_ERROR", "after must be a whole number")
    entry.slow = reads === "slow"
    entry.outage = reads === "down" ? { after } : undefined
    return json(response, 200, { reads, after })
  }
  if (request.method === "GET" && (match = path.match(/^\/_fake\/orders\/([^/]+)$/))) {
    const entry = orders.get(match[1])
    if (!entry) return error(response, 404, "NOT_FOUND", "no such order at the fake")
    return json(response, 200, {
      order: entry.order,
      payments: entry.payments.map((id) => payments.get(id)),
      refunds: entry.refunds,
    })
  }
  return error(response, 404, "NOT_FOUND", "the Razorpay fake does not answer this control path")
}

// Whether a read of the order's payments or their refunds meets the outage:
// one more read answered as usual while `after` lasts, then 503. A slow one
// is answered, late.
async function down(entry) {
  if (entry.slow) await setTimeout(SLOW_MS)
  if (!entry.outage) return false
  if (entry.outage.after > 0) {
    entry.outage.after -= 1
    return false
  }
  return true
}

// Razorpay processes a refund after answering it `pending`, or fails it in
// the order's `failed` mode; the fake does so by the time anyone reads it
// again.
function settled(entry, refund) {
  if (refund.status === "pending" && entry.refundMode === "failed") {
    refund.status = "failed"
    countRefunds(payments.get(refund.payment_id), entry)
  } else if (refund.status === "pending") {
    refund.status = "processed"
    refund.acquirer_data = { arn: `${Date.now()}`.padStart(14, "7") }
  }
  return refund
}

// The shopper pays in Checkout: the scenario's payments, in the order they
// are made, and what Razorpay hands the browser and sends to the webhook.
function pay(entry, body) {
  const statuses = SCENARIOS[body.scenario ?? "paid"]
  if (!statuses) return undefined
  if (body.refund === "refused") entry.refundMode = "refused"
  const made = statuses.map((status) => {
    // Razorpay times payments in seconds; one made after another is later.
    entry.lastPaidAt = Math.max(now(), (entry.lastPaidAt ?? 0) + 1)
    const payment = {
      id: `pay_${token()}`,
      entity: "payment",
      amount: entry.order.amount,
      currency: "INR",
      status,
      order_id: entry.order.id,
      invoice_id: null,
      international: false,
      method: "upi",
      amount_refunded: 0,
      refund_status: null,
      captured: status === "captured",
      description: null,
      card_id: null,
      bank: null,
      wallet: null,
      vpa: "success@razorpay",
      email: "shopper@example.com",
      contact: "+919000090000",
      // A real payment carries its order's notes when the checkout sends none (seen in test mode,
      // 23 December 2026).
      notes: body.notes && Object.keys(body.notes).length > 0 ? body.notes : entry.order.notes,
      fee: status === "captured" ? Math.round(entry.order.amount * 0.02) : null,
      tax: null,
      error_code: status === "failed" ? "BAD_REQUEST_ERROR" : null,
      error_description:
        status === "failed" ? "Payment failed because the UPI app declined it" : null,
      created_at: entry.lastPaidAt,
    }
    payments.set(payment.id, payment)
    entry.payments.push(payment.id)
    entry.order.attempts += 1
    return payment
  })
  const deliveries = []
  for (const payment of made) {
    if (payment.status === "failed") {
      deliveries.push(event("payment.failed", { payment }))
      continue
    }
    deliveries.push(
      event("payment.authorized", {
        payment: { ...payment, status: "authorized", captured: false },
      })
    )
    if (payment.status === "captured") {
      deliveries.push(event("payment.captured", { payment }))
      if (entry.order.status !== "paid") {
        markPaid(entry)
        deliveries.push(event("order.paid", { payment, order: entry.order }))
      }
    }
  }
  if (made.every((payment) => payment.status === "failed")) entry.order.status = "attempted"
  const last = [...made].reverse().find((payment) => payment.status !== "failed")
  return {
    payments: made,
    handler: last
      ? {
          razorpay_order_id: entry.order.id,
          razorpay_payment_id: last.id,
          razorpay_signature: hmac(entry.secret, `${entry.order.id}|${last.id}`),
        }
      : null,
    deliveries: body.webhook_secret
      ? deliveries.map((delivery) => signed(delivery, body.webhook_secret))
      : [],
  }
}

function markPaid(entry) {
  entry.order.status = "paid"
  entry.order.amount_paid = entry.order.amount
  entry.order.amount_due = 0
}

function event(name, entities) {
  const payload = Object.fromEntries(
    Object.entries(entities).map(([key, entity]) => [key, { entity: structuredClone(entity) }])
  )
  return {
    entity: "event",
    account_id: "acc_FakeAccount0001",
    event: name,
    contains: Object.keys(entities),
    payload,
    created_at: now(),
  }
}

function signed(delivery, secret) {
  const body = JSON.stringify(delivery)
  return {
    event: delivery.event,
    headers: {
      "content-type": "application/json",
      "x-razorpay-event-id": token(),
      "x-razorpay-signature": hmac(secret, body),
    },
    body,
  }
}

// What Razorpay posts to callback_url when the payment failed.
function failureFields(entry, made) {
  const failed = made.at(-1)
  return {
    "error[code]": "BAD_REQUEST_ERROR",
    "error[description]": failed?.error_description ?? "Payment failed",
    "error[source]": "customer",
    "error[step]": "payment_authorization",
    "error[reason]": "payment_failed",
    "error[metadata]": JSON.stringify({ order_id: entry.order.id, payment_id: failed?.id }),
  }
}

function redirectPage(response, callback, fields) {
  const inputs = Object.entries(fields)
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`)
    .join("")
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
  response.end(
    `<!doctype html><title>Razorpay fake</title><form method="POST" action="${escapeHtml(callback)}">${inputs}</form><script>document.forms[0].submit()</script>`
  )
}

function keySecretOf(authorization) {
  const [scheme, encoded] = authorization.split(" ")
  if (scheme !== "Basic" || !encoded) return undefined
  const [keyId, ...rest] = Buffer.from(encoded, "base64").toString("utf8").split(":")
  const secret = rest.join(":")
  return keyId?.startsWith("rzp_") && secret ? secret : undefined
}

function hmac(secret, payload) {
  return createHmac("sha256", secret).update(payload).digest("hex")
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"

function token() {
  return Array.from(randomBytes(14), (byte) => ALPHABET[byte % ALPHABET.length]).join("")
}

function now() {
  return Math.floor(Date.now() / 1000)
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]
  )
}

async function readJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
  } catch {
    return undefined
  }
}

function error(response, status, code, description) {
  json(response, status, {
    error: { code, description, source: "NA", step: "NA", reason: "NA", metadata: {} },
  })
}

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(body))
}
