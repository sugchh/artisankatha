import assert from "node:assert/strict"
import { after, before, test } from "node:test"

import { startFakes } from "../server.mjs"

// What the fake Shiprocket does with an order id that it has had, as Shiprocket's documentation has it
// (https://apidocs.shiprocket.in/api/v1/ops/createOrder.md): the store must never take another
// shopper's order for its own (ADR 0192).

let server
let base

before(async () => {
  server = await startFakes(0)
  base = `http://127.0.0.1:${server.address().port}/shiprocket`
})
after(() => server.close())

const call = async (path, body, account = "") => {
  const response = await fetch(`${base}${account}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: "Bearer fake-token-1", "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  })
  return response.status === 204 ? null : response.json()
}
const order = (more = {}) => ({
  ...{ order_id: "AK-1042", order_date: "2026-10-06 11:30", pickup_location: "Para, Purulia" },
  ...{ billing_customer_name: "Asha", billing_last_name: "Sen", billing_phone: "9876543210" },
  ...{ billing_address: "12 Lake Road", billing_city: "Kolkata", billing_pincode: "700029" },
  ...{ billing_state: "West Bengal", billing_country: "India", billing_email: "a@example.com" },
  ...{ shipping_is_billing: true, order_items: [{ name: "Stole", sku: "S1", units: 1 }] },
  ...{ payment_method: "COD", sub_total: 1499, shipping_charges: 99 },
  ...{ length: 30, breadth: 25, height: 5, weight: 0.5 },
  ...more,
})
const create = (more, account) => call("/orders/create/adhoc", order(more), account)
const listed = async (account) => (await call("/orders?search=AK-1042", null, account)).data

test("answers an order id that it has had with the order it has, unchanged, and makes none", async () => {
  const first = await create()
  assert.equal(first.status, "NEW")
  const second = await create({ billing_pincode: "400001", payment_method: "Prepaid" })
  assert.deepEqual(second, first)
  const [only, ...rest] = await listed()
  assert.deepEqual([only.customer_pincode, only.payment_method, rest.length], ["700029", "cod", 0])

  // With its AWB, and cancelled.
  await call("/courier/assign/awb", { shipment_id: first.shipment_id })
  const shipped = await create()
  assert.equal(shipped.order_id, first.order_id)
  assert.notEqual(shipped.awb_code, null)
  assert.notEqual(shipped.status, "NEW")
  await call("/orders/cancel", { ids: [first.order_id] })
  assert.equal((await create()).status, "CANCELED")
  assert.equal((await listed())[0].status, "CANCELED")
})

test("keeps each account's orders apart, and forgets one's when it is asked to", async () => {
  const one = await create({}, "/account-1")
  assert.notEqual((await create({}, "/account-2")).order_id, one.order_id)
  await fetch(`${base}/account-1/_fake/forget`, { method: "POST" })
  assert.deepEqual(await listed("/account-1"), [])
  assert.equal((await listed("/account-2")).length, 1)
})

// As the documentation has a change of courier (Generate AWB with `status: "reassign"`, Get Tracking
// through AWB, https://apidocs.shiprocket.in/api/v1/openapi.yaml): the shipment gets another AWB, and the
// old one is no longer tracked.
test("gives a parcel another AWB on the same order, and goes on telling of the old one's scans", async () => {
  const { order_id, shipment_id } = await create({ order_id: "AK-1043" })
  const assigned = await call("/courier/assign/awb", { shipment_id })
  const old = assigned.response.data.awb_code
  const scanned = (awb, status) => call(`/_fake/shipments/${awb}/events`, { status })
  const tracked = async (awb) => (await call(`/courier/track/awb/${awb}`)).tracking_data
  await scanned(old, "PICKED UP")

  const { awb } = await call(`/_fake/shipments/${old}/reassign`, {})
  assert.notEqual(awb, old)
  const [listing] = (await call("/orders?search=AK-1043")).data
  assert.deepEqual([listing.id, listing.shipments[0].awb], [order_id, awb])
  assert.equal((await tracked(awb)).track_status, 0)

  const under = await scanned(awb, "DELIVERED")
  const late = await scanned(old, "IN TRANSIT")
  for (const [body, its, scans] of [
    [under, awb, ["DELIVERED"]],
    [late, old, ["PICKED UP", "IN TRANSIT"]],
  ]) {
    assert.deepEqual([body.awb, body.sr_order_id, body.order_id], [its, order_id, "AK-1043"])
    assert.deepEqual(
      body.scans.map((scan) => scan["sr-status-label"]),
      scans
    )
  }
  assert.equal((await tracked(awb)).shipment_track[0].current_status, "Delivered")
  assert.deepEqual(await tracked(old), { track_status: 0, error: "Ohh! AWB has been cancelled." })
})
