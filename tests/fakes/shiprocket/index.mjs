// The Shiprocket stub (04 F.3, F.9, ADR-37, ADR-131), mounted under
// /shiprocket by server.mjs and selected by SHIPROCKET_API_BASE_URL. It
// answers in the shapes of the live API (apiv2.shiprocket.in/v1/external, as
// Shiprocket's published API collection documents them): the login, the
// postcode directory and courier serviceability for the pincode lookup; the
// adhoc order, the AWB, the pickup request, the label, the cancel and the
// order search for `prepareShipmentWorkflow`; the pickup locations for
// setup-store --check; and the tracking read by AWB, which confirms a
// courier event (ADR-132).
//
// The scenario is chosen by the delivery PIN, so any two tests can run at
// once:
//
//   700029 Kolkata, 110001 Central Delhi, 400001 Mumbai, 560001 Bengaluru
//          served, cash on delivery available
//   723155 Purulia, the pickup PIN: served, 1 to 2 days
//   411001 Pune: served, and the first AWB request for each of its
//          shipments fails, as a courier with no capacity answers
//   781001 Guwahati: served by prepaid couriers only (COD off)
//   794001 Tura: known to the directory, no courier serves it
//   990503 the courier API is down: 503 on every authenticated call
//   990429 the courier API is throttling: 429 on every authenticated call
//   any other PIN: unknown to the directory, no courier serves it
//
// A PIN no courier serves is answered as the live API answered 999999 on 15 December 2026: a 200
// with the 404 in its body, and a 500 from the directory. The old store's fake said 404 to both.
//
// The pickup locations carry no PIN to key a scenario on, so the fake
// answers one list, whose location under the business record's placeholder
// nickname matches setup-store's demo warehouse; the mismatch test moves the
// warehouse instead (ADR-87). The fake keeps the orders it was sent, as the
// Razorpay fake keeps its own, so a suite reads back what Shiprocket
// received (GET /_fake/orders/:id) and a Pune shipment's AWB fails once.
//
// The courier's progress is the caller's to tell: POST
// /_fake/shipments/:awb/events with `{ "status": "DELIVERED" }` records
// that scan, which the tracking read then answers, and answers the body of
// the webhook Shiprocket sends for it, which the caller posts to the store's
// /webhooks/courier-events with the token. Any label goes, so an unknown
// one, Delivered and RTO delivered are scenarios of their own; a Delivered
// the fake never recorded is a webhook the tracking read does not confirm.
// POST /_fake/shipments/:awb/reassign gives the parcel to another courier, and
// answers its new AWB (ADR 0207). The old one's scans can still be told of.
// The fake does not post the webhook itself, because it cannot reach a
// backend that a test runner booted on the host.

const POSTCODES = {
  700029: { city: "Kolkata", state: "West Bengal", etd: [2, 4] },
  723155: { city: "Purulia", state: "West Bengal", etd: [1, 2] },
  110001: { city: "Central Delhi", state: "Delhi", etd: [4, 6] },
  400001: { city: "Mumbai", state: "Maharashtra", etd: [4, 7] },
  560001: { city: "Bengaluru", state: "Karnataka", etd: [5, 7] },
  411001: { city: "Pune", state: "Maharashtra", etd: [3, 5], awbFailsOnce: true },
  781001: { city: "Guwahati", state: "Assam", etd: [6, 9], cod: false },
  794001: { city: "Tura", state: "Meghalaya", unserviceable: true },
}

const OUTAGES = { 990503: 503, 990429: 429 }

const TOKEN_PREFIX = "fake-token-"

// The account's pickup locations, as GET /settings/company/pickup lists
// them. The first is setup-store's demo warehouse under the business
// record's nickname.
const PICKUP_LOCATIONS = [
  {
    id: 4984500,
    pickup_location: "Para, Purulia",
    address: "Demo studio, not the pickup address",
    address_2: "",
    city: "Purulia",
    state: "West Bengal",
    country: "India",
    pin_code: "723155",
    phone: "9000000000",
    is_primary_location: 1,
  },
  {
    id: 4984501,
    pickup_location: "Kolkata returns desk",
    address: "4 Gariahat Road",
    address_2: "",
    city: "Kolkata",
    state: "West Bengal",
    country: "India",
    pin_code: "700029",
    phone: "9000000001",
    is_primary_location: 0,
  },
]

// A consignment worth ₹50,000 or more travels with an e-way bill.
const EWAY_BILL_RUPEES = 50000

// What the fake was sent, by Shiprocket's ids. Each id is new for the
// process and the time it started, so no two runs share one.
//
// The orders belong to an account. /shiprocket is one, and so is each
// /shiprocket/account-<name>: two of the backend's test files that run at
// once, each numbering its orders from the same start, would find each
// other's in one. POST /_fake/forget starts an account anew, as the test
// runner starts the file's database anew for each case.
const orders = new Map()
const shipments = new Map()
let nextId = Date.now() % 1_000_000_000

export async function shiprocket(request, response, url) {
  const [, account = "", rest] = url.pathname.match(/^\/shiprocket(?:\/account-(\w+))?(\/.*)?$/)
  const path = (rest ?? "").replace(/\/$/, "")

  if (request.method === "POST" && path === "/auth/login") return login(request, response)

  // The fake's own paths, unauthenticated: what an order was sent, and the
  // label a shipment's link opens.
  let match
  if (request.method === "GET" && (match = path.match(/^\/_fake\/orders\/(\d+)$/))) {
    const order = orders.get(match[1])
    return order ? json(response, 200, order) : json(response, 404, { message: "no such order" })
  }
  if (request.method === "GET" && (match = path.match(/^\/_fake\/labels\/(\d+)\.pdf$/))) {
    response.writeHead(200, { "content-type": "application/pdf" })
    return response.end(LABEL_PDF)
  }
  if (request.method === "POST" && (match = path.match(/^\/_fake\/shipments\/(\d+)\/events$/))) {
    return scan(response, match[1], await readJson(request))
  }
  if (request.method === "POST" && (match = path.match(/^\/_fake\/shipments\/(\d+)\/reassign$/))) {
    return reassign(response, match[1])
  }

  if (request.method === "POST" && path === "/_fake/forget") {
    for (const [id, order] of orders) if (order.account === account) orders.delete(id)
    response.writeHead(204)
    return response.end()
  }

  const token = request.headers.authorization ?? ""
  if (!token.startsWith(`Bearer ${TOKEN_PREFIX}`)) {
    return json(response, 401, { message: "Unauthenticated." })
  }

  if (request.method === "GET" && path === "/open/postcode/details") {
    return postcode(response, url.searchParams.get("postcode") ?? "")
  }
  if (request.method === "GET" && path === "/courier/serviceability") {
    return serviceability(response, url.searchParams)
  }
  if (request.method === "GET" && path === "/settings/company/pickup") {
    return json(response, 200, {
      data: {
        shipping_address: PICKUP_LOCATIONS,
        allow_more: "true",
        is_blackbox_seller: false,
        company_name: "Fake company",
        recent_addresses: [],
      },
    })
  }
  if (request.method === "GET" && (match = path.match(/^\/courier\/track\/awb\/(\d+)$/))) {
    return track(response, match[1])
  }
  if (request.method === "GET" && path === "/orders") {
    return searchOrders(response, account, url.searchParams.get("search") ?? "")
  }
  if (request.method === "POST" && path === "/orders/create/adhoc") {
    return createOrder(response, account, await readJson(request))
  }
  if (request.method === "POST" && path === "/courier/assign/awb") {
    return assignAwb(response, await readJson(request))
  }
  if (request.method === "POST" && path === "/courier/generate/pickup") {
    return requestPickup(response, await readJson(request))
  }
  if (request.method === "POST" && path === "/courier/generate/label") {
    return generateLabel(request, response, await readJson(request))
  }
  if (request.method === "POST" && path === "/orders/cancel") {
    return cancelOrders(response, await readJson(request))
  }
  return json(response, 404, { message: "the Shiprocket fake does not answer this path" })
}

const REQUIRED_ORDER_FIELDS = [
  "order_id",
  "order_date",
  "pickup_location",
  "billing_customer_name",
  "billing_address",
  "billing_city",
  "billing_pincode",
  "billing_state",
  "billing_country",
  "billing_email",
  "billing_phone",
  "payment_method",
  "sub_total",
  "length",
  "breadth",
  "height",
  "weight",
]

// POST /orders/create/adhoc, with the checks the collection documents: the
// required fields, a pickup location the account has, a city of at most 30
// characters, COD or Prepaid, sides over half a centimetre and a weight,
// and an e-way bill number on a consignment of ₹50,000 or more.
//
// An order id that the account has had makes no order and is no refusal: "the
// existing order is returned", as it is, and "this also applies to cancelled
// orders" (https://apidocs.shiprocket.in/api/v1/ops/createOrder.md, read on 23
// December 2026).
function createOrder(response, account, body) {
  const invalid = (field, message) =>
    json(response, 422, {
      message: "Oops! Invalid Data.",
      errors: { [field]: [message] },
      status_code: 422,
    })
  if (!body) return invalid("order_id", "The order id field is required.")
  for (const field of REQUIRED_ORDER_FIELDS) {
    if (body[field] === undefined || body[field] === null || body[field] === "") {
      return invalid(field, `The ${field.replaceAll("_", " ")} field is required.`)
    }
  }
  if (!PICKUP_LOCATIONS.some((location) => location.pickup_location === body.pickup_location)) {
    return json(response, 422, {
      message: "Wrong Pickup location entered. Please choose one location from data given",
      status_code: 422,
    })
  }
  if (String(body.billing_city).length > 30) {
    return invalid("billing_city", "The billing city may not be greater than 30 characters.")
  }
  if (!["COD", "Prepaid"].includes(body.payment_method)) {
    return invalid("payment_method", "The selected payment method is invalid.")
  }
  for (const side of ["length", "breadth", "height"]) {
    if (!(Number(body[side]) > 0.5)) return invalid(side, `The ${side} must be greater than 0.5.`)
  }
  if (!(Number(body.weight) > 0)) return invalid("weight", "The weight must be greater than 0.")
  const items = Array.isArray(body.order_items) ? body.order_items : []
  if (items.length === 0 || items.some((item) => !item.name || !item.sku || !item.units)) {
    return invalid("order_items", "The order items field is required.")
  }
  const value = Number(body.sub_total) + Number(body.shipping_charges ?? 0)
  if (value >= EWAY_BILL_RUPEES && !body.ewaybill_no) {
    return invalid("ewaybill_no", "Eway bill number is required for orders above Rs 50000.")
  }

  const had = [...orders].find(
    ([, order]) => order.account === account && order.order_id === body.order_id
  )
  if (had) return json(response, 200, createdOrder(...had))
  const orderId = String((nextId += 1))
  const shipmentId = String((nextId += 1))
  orders.set(orderId, { ...body, account, shipment_id: shipmentId, status: "NEW" })
  shipments.set(shipmentId, {
    ...{ orderId, awb: null, failedOnce: false, pickup: false, scans: [] },
    earlier: [],
  })
  return json(response, 200, createdOrder(orderId, orders.get(orderId)))
}

/** An order as Create Custom Order answers it, new or not. */
function createdOrder(orderId, order) {
  const { awb } = shipments.get(order.shipment_id)
  const [status, status_code] = statusOf(order)
  return {
    order_id: Number(orderId),
    shipment_id: Number(order.shipment_id),
    status,
    status_code,
    onboarding_completed_now: 0,
    awb_code: awb,
    courier_company_id: awb ? 1 : null,
    courier_name: awb ? "Fake Surface" : null,
  }
}

/** An order's status by its name and its code: one with an AWB is no longer new. */
function statusOf({ status, shipment_id }) {
  if (status === "CANCELED") return [status, 5]
  return shipments.get(shipment_id).awb ? ["READY TO SHIP", 3] : ["NEW", 1]
}

const shipmentOf = (id) => shipments.get(String(Array.isArray(id) ? id[0] : id))

// GET /orders?search=: the orders whose channel order id (ours) or AWB is
// the term, in the collection's "Get all Orders" shape, the cancelled ones too.
function searchOrders(response, account, term) {
  const data = [...orders.entries()]
    .filter(([, order]) => {
      const shipment = shipments.get(order.shipment_id)
      if (term === "" || order.account !== account) return false
      return order.order_id === term || shipment?.awb === term
    })
    .map(([id, order]) => {
      const shipment = shipments.get(order.shipment_id)
      return {
        id: Number(id),
        channel_order_id: order.order_id,
        status: statusOf(order)[0],
        comment: order.comment ?? "",
        payment_method: order.payment_method === "COD" ? "cod" : "prepaid",
        total: (Number(order.sub_total) + Number(order.shipping_charges ?? 0)).toFixed(2),
        customer_pincode: String(order.billing_pincode),
        customer_name: `${order.billing_customer_name} ${order.billing_last_name ?? ""}`.trim(),
        customer_phone: String(order.billing_phone),
        channel_created_at: order.order_date,
        shipments: [
          {
            id: Number(order.shipment_id),
            awb: shipment.awb ?? "",
            pickup_scheduled_date: shipment.pickup ? "2026-10-07 14:00:00" : null,
            pickup_token_number: shipment.pickup ? `Reference No: FAKE ${shipment.awb}` : null,
          },
        ],
      }
    })
  return json(response, 200, { data, meta: { pagination: { total: data.length } } })
}

function assignAwb(response, body) {
  const shipment = shipmentOf(body?.shipment_id)
  if (!shipment) return json(response, 400, { message: "Invalid shipment id", status_code: 400 })
  if (shipment.awb) {
    return json(response, 400, {
      message: "Oops! Cannot reassign courier for this shipment.",
      status_code: 400,
    })
  }
  const order = orders.get(shipment.orderId)
  if (POSTCODES[order.billing_pincode]?.awbFailsOnce && !shipment.failedOnce) {
    shipment.failedOnce = true
    return json(response, 200, {
      awb_assign_status: 0,
      response: { data: { awb_assign_error: "No courier has capacity for this shipment today" } },
    })
  }
  shipment.awb = `7${String(body.shipment_id).padStart(11, "0")}`
  return json(response, 200, {
    awb_assign_status: 1,
    response: {
      data: {
        courier_company_id: 1,
        awb_code: shipment.awb,
        cod: order.payment_method === "COD" ? 1 : 0,
        order_id: Number(shipment.orderId),
        shipment_id: Number(body.shipment_id),
        awb_code_status: 1,
        applied_weight: Number(order.weight),
        courier_name: "Fake Express",
        invoice_no: order.invoice_number ?? "",
      },
    },
  })
}

function requestPickup(response, body) {
  const shipment = shipmentOf(body?.shipment_id)
  if (!shipment?.awb)
    return json(response, 400, { message: "Invalid shipment id", status_code: 400 })
  if (shipment.pickup) {
    return json(response, 400, { message: "Already in Pickup Queue.", status_code: 400 })
  }
  shipment.pickup = true
  return json(response, 200, {
    pickup_status: 1,
    response: {
      pickup_scheduled_date: new Date().toISOString().slice(0, 10) + " 14:00:00",
      pickup_token_number: `Reference No: FAKE ${shipment.awb}`,
      status: 3,
      data: `Pickup is confirmed by Fake Express For AWB :- ${shipment.awb}`,
    },
  })
}

function generateLabel(request, response, body) {
  const shipment = shipmentOf(body?.shipment_id)
  if (!shipment?.awb) {
    return json(response, 200, {
      label_created: 0,
      not_created: [],
      response: "No valid shipment ids to print label",
    })
  }
  const id = String(body.shipment_id[0])
  return json(response, 200, {
    label_created: 1,
    label_url: `http://${request.headers.host}/shiprocket/_fake/labels/${id}.pdf`,
    response: "Label has been created and uploaded successfully!",
    not_created: [],
  })
}

function cancelOrders(response, body) {
  const ids = Array.isArray(body?.ids) ? body.ids.map(String) : []
  if (ids.length === 0) {
    return json(response, 422, {
      message: "Required field missing",
      errors: { ids: ["The ids field is required."] },
      status_code: 422,
    })
  }
  for (const id of ids) {
    const order = orders.get(id)
    if (order) order.status = "CANCELED"
  }
  response.writeHead(204)
  response.end()
}

// Shiprocket's statuses by the label the webhook shouts: the id its
// tracking table gives, which the store never reads (the ids differ between
// endpoints), and the words its tracking read uses, "Delivered" for
// DELIVERED.
const STATUSES = {
  "PICKED UP": { id: 42, words: "Picked Up" },
  SHIPPED: { id: 6, words: "Shipped" },
  "IN TRANSIT": { id: 18, words: "In Transit" },
  "OUT FOR DELIVERY": { id: 17, words: "Out For Delivery" },
  DELIVERED: { id: 7, words: "Delivered" },
  UNDELIVERED: { id: 21, words: "Undelivered" },
  "RTO INITIATED": { id: 9, words: "RTO Initiated" },
  "RTO DELIVERED": { id: 10, words: "RTO Delivered" },
  CANCELED: { id: 8, words: "Canceled" },
}
const statusId = (status) => STATUSES[status]?.id ?? 0
const statusWords = (status) => STATUSES[status]?.words ?? status

const shipmentByAwb = (awb) => [...shipments.entries()].find(([, shipment]) => shipment.awb === awb)

/** What a shipment has of an AWB that was its own until another courier took it: that AWB's scans. */
const earlierOf = (shipment, awb) => shipment.earlier.find((one) => one.awb === awb)
const shipmentThatHad = (awb) => [...shipments.entries()].find(([, one]) => earlierOf(one, awb))

// Shiprocket's clock: IST without a zone, day first in the webhook
// ("23 05 2023 11:43:52"), year first in its scans and the tracking read.
function istParts(date) {
  const ist = new Date(date.getTime() + 330 * 60 * 1000)
  const two = (value) => String(value).padStart(2, "0")
  return {
    day: two(ist.getUTCDate()),
    month: two(ist.getUTCMonth() + 1),
    year: String(ist.getUTCFullYear()),
    time: `${two(ist.getUTCHours())}:${two(ist.getUTCMinutes())}:${two(ist.getUTCSeconds())}`,
  }
}
const yearFirst = (date) => {
  const { day, month, year, time } = istParts(date)
  return `${year}-${month}-${day} ${time}`
}
const dayFirst = (date) => {
  const { day, month, year, time } = istParts(date)
  return `${day} ${month} ${year} ${time}`
}

// One scan as the webhook's `scans` and the tracking read's activities list
// it.
const scanEntry = (entry) => ({
  date: yearFirst(entry.at),
  status: "X-FAKE",
  activity: statusWords(entry.status),
  location: "Purulia (West Bengal)",
  "sr-status": String(STATUSES[entry.status]?.id ?? "NA"),
  "sr-status-label": entry.status,
})

// POST /_fake/shipments/:awb/events: the courier scans the parcel. The scan
// is recorded for the tracking read, and the answer is the webhook body
// Shiprocket sends for it, in the shape its collection documents. A scan of an
// AWB that the parcel no longer has names the same order.
function scan(response, awb, body) {
  const found = shipmentByAwb(awb) ?? shipmentThatHad(awb)
  const status = typeof body?.status === "string" ? body.status.trim() : ""
  if (!found) return json(response, 404, { message: "no shipment holds this AWB" })
  if (status === "") return json(response, 422, { message: "a status is required" })
  const [shipmentId, shipment] = found
  const order = orders.get(shipment.orderId)
  const at = new Date()
  const { scans } = shipment.awb === awb ? shipment : earlierOf(shipment, awb)
  scans.push({ status, at })
  return json(response, 200, {
    awb,
    courier_name: "Fake Express",
    current_status: status,
    current_status_id: statusId(status),
    shipment_status: status,
    shipment_status_id: statusId(status),
    current_timestamp: dayFirst(at),
    order_id: order.order_id,
    sr_order_id: Number(shipment.orderId),
    shipment_id: Number(shipmentId),
    awb_assigned_date: yearFirst(at),
    pickup_scheduled_date: yearFirst(at),
    etd: yearFirst(new Date(at.getTime() + 3 * 24 * 3600 * 1000)),
    scans: scans.map(scanEntry),
    is_return: 0,
    channel_id: 1,
    pod_status: "",
    pod: "Not Available",
    qc_image: "",
    qc_failure_reason: "",
  })
}

// POST /_fake/shipments/:awb/reassign: what the panel's change of courier, or
// Generate AWB with `status: "reassign"`, leaves behind. The order and the
// shipment stay, and have another AWB from then on
// (https://apidocs.shiprocket.in/api/v1/ops/assignAwb.md, read on 25 December
// 2026). Shiprocket's API refuses it once the parcel was picked up. The fake
// doesn't, so that a test can say when the store first hears of the new AWB.
function reassign(response, awb) {
  const [shipmentId, shipment] = shipmentByAwb(awb) ?? []
  if (!shipment) return json(response, 404, { message: "no shipment holds this AWB" })
  shipment.earlier.push({ awb, scans: shipment.scans })
  shipment.awb = `7${String((nextId += 1)).padStart(11, "0")}`
  shipment.scans = []
  return json(response, 200, { shipment_id: Number(shipmentId), awb: shipment.awb })
}

// GET /courier/track/awb/:awb ("Get Tracking through AWB"): the latest scan
// as the shipment's current status, or track_status 0 before the first, and
// for an AWB that "is no longer the shipment's current AWB"
// (https://apidocs.shiprocket.in/api/v1/ops/trackAwb.md).
function track(response, awb) {
  const found = shipmentByAwb(awb)
  if (!found && shipmentThatHad(awb)) {
    return json(response, 200, {
      tracking_data: { track_status: 0, error: "Ohh! AWB has been cancelled." },
    })
  }
  const scans = found?.[1].scans ?? []
  const latest = scans[scans.length - 1]
  if (!latest) {
    return json(response, 200, {
      tracking_data: {
        track_status: 0,
        error:
          "Aahh! There is no activities found in our DB. Please have some patience it will be updated soon.",
      },
    })
  }
  const [shipmentId, shipment] = found
  return json(response, 200, {
    tracking_data: {
      track_status: 1,
      shipment_status: statusId(latest.status),
      shipment_track: [
        {
          id: Number(shipmentId),
          awb_code: awb,
          courier_company_id: 1,
          shipment_id: Number(shipmentId),
          order_id: Number(shipment.orderId),
          pickup_date: yearFirst(scans[0].at),
          delivered_date: latest.status === "DELIVERED" ? yearFirst(latest.at) : null,
          weight: String(orders.get(shipment.orderId).weight),
          packages: 1,
          current_status: statusWords(latest.status),
          courier_name: "Fake Express",
        },
      ],
      shipment_track_activities: [...scans].reverse().map(scanEntry),
      track_url: `https://shiprocket.co//tracking/${awb}`,
    },
  })
}

// A one-page PDF with no text: what a label link opens in development.
const LABEL_PDF = [
  "%PDF-1.4",
  "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
  "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
  "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 288 432]>>endobj",
  "trailer<</Root 1 0 R>>",
  "%%EOF",
].join("\n")

async function login(request, response) {
  const body = await readJson(request)
  if (!body?.email || !body?.password) {
    return json(response, 400, { message: "The email field is required." })
  }
  return json(response, 200, {
    id: 1,
    first_name: "Fake",
    last_name: "API user",
    email: body.email,
    company_id: 1,
    created_at: "2026-01-01 00:00:00",
    token: `${TOKEN_PREFIX}${Date.now()}`,
  })
}

function outage(response, pin) {
  const status = OUTAGES[pin]
  if (!status) return false
  json(response, status, { message: status === 429 ? "Too Many Attempts." : "Service Unavailable" })
  return true
}

function postcode(response, pin) {
  if (outage(response, pin)) return
  const entry = POSTCODES[pin]
  if (!entry) {
    return json(response, 500, { message: `City/State not found for this pincode : ${pin}` })
  }
  return json(response, 200, {
    success: true,
    postcode_details: {
      postcode: pin,
      city: entry.city,
      locality: [],
      state: entry.state,
      country: "India",
    },
  })
}

function serviceability(response, params) {
  const pin = params.get("delivery_postcode") ?? ""
  if (outage(response, pin)) return
  const entry = POSTCODES[pin]
  const wantsCod = params.get("cod") === "1"
  if (!entry || entry.unserviceable || (wantsCod && entry.cod === false)) {
    const from = params.get("pickup_postcode")
    return json(response, 200, {
      status: 404,
      message: `No courier service available between ${from} and ${pin}`,
    })
  }
  const cod = entry.cod === false ? 0 : 1
  const [min, max] = entry.etd
  const couriers = [
    courier(1, "Fake Express", cod, min, 62),
    courier(2, "Fake Surface", cod, max, 48),
  ]
  return json(response, 200, {
    status: 200,
    data: {
      available_courier_companies: couriers,
      recommended_courier_company_id: 1,
      shiprocket_recommended_courier_id: 1,
    },
  })
}

function courier(id, name, cod, days, rate) {
  return {
    courier_company_id: id,
    courier_name: name,
    cod,
    estimated_delivery_days: String(days),
    etd: `${days} days`,
    rate,
    freight_charge: rate,
    cod_charges: 0,
  }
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

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(body))
}
