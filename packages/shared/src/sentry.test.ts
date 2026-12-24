import { afterEach, describe, expect, it, vi } from "vitest"

import { EVENTS_AN_HOUR, VISITORS_A_DAY, scrubForSentry, sentryServerOptions } from "./sentry"

// The seam is the event or breadcrumb as Sentry hands it to beforeSend and
// beforeBreadcrumb: a JSON-like value whose personal keys must go and whose
// strings must lose an order link's token, an email address and a mobile
// number, wherever in the value they sit (04 F.9).
//
// The old file, with two changes (ADR 0150). Its last line but one held `beforeSend` to be the
// scrubber itself; here the same function also keeps an hourly limit, so the case reads what it
// does. And the store's own cases, each marked so.
const TOKEN = "eyJvIjoib3JkZXJfMDEiLCJzIjoidmlldyIsImUiOjE3OTk5OTk5OTl9.q1w2-E3r4_T5y6"

describe("scrubForSentry", () => {
  it("removes address, phone, email and PIN keys at any depth and keeps the ids", () => {
    const event = {
      extra: {
        order_id: "order_01",
        attempt_id: "pa_01",
        email: "asha@example.com",
        shipping_address: { address_1: "12 Park Street", city: "Kolkata", postal_code: "700016" },
        contact: { phone: "9876543210", mobileNumber: "9876543210", label: "home" },
        pin: "700016",
        delivery_postcode: "700016",
        billingAddress: { city: "Kolkata" },
        addresses: [{ city: "Kolkata" }],
        pinned: true,
        shipping: "standard",
      },
      user: { id: "cus_01", ip_address: "203.0.113.7", email: "asha@example.com" },
    }

    expect(scrubForSentry(event)).toEqual({
      extra: {
        order_id: "order_01",
        attempt_id: "pa_01",
        contact: { label: "home" },
        pinned: true,
        shipping: "standard",
      },
      user: { id: "cus_01" },
    })
  })

  it("writes an order link's token as [token] in every string, the storefront's page and the backend's route alike", () => {
    const event = {
      request: {
        url: `https://artisankatha.com/order/${TOKEN}`,
        headers: { Referer: `https://artisankatha.com/order/${TOKEN}?from=email` },
      },
      transaction: `GET /order/${TOKEN}`,
      contexts: { nextjs: { request_path: `/order/${TOKEN}`, router_path: "/order/[token]" } },
      exception: {
        values: [{ value: `fetch failed: http://backend:9000/store/order-links/${TOKEN}` }],
      },
    }

    expect(scrubForSentry(event)).toEqual({
      request: {
        url: "https://artisankatha.com/order/[token]",
        headers: { Referer: "https://artisankatha.com/order/[token]?from=email" },
      },
      transaction: "GET /order/[token]",
      contexts: { nextjs: { request_path: "/order/[token]", router_path: "/order/[token]" } },
      exception: {
        values: [{ value: "fetch failed: http://backend:9000/store/order-links/[token]" }],
      },
    })
  })

  it("writes a password link's token as [token], the email's link and the exchange's path alike", () => {
    const reset = "eyJhbGciOiJIUzI1NiJ9.eyJlbnRpdHlfaWQiOiJhIn0.c2lnbmF0dXJl"
    const event = {
      request: { url: `https://artisankatha.com/reset-password/${reset}` },
      transaction: `GET /reset-password/${reset}`,
      exception: { values: [{ value: `send failed: {"reset_link":"/reset-password/${reset}"}` }] },
    }

    expect(scrubForSentry(event)).toEqual({
      request: { url: "https://artisankatha.com/reset-password/[token]" },
      transaction: "GET /reset-password/[token]",
      exception: { values: [{ value: 'send failed: {"reset_link":"/reset-password/[token]"}' }] },
    })
    expect(scrubForSentry(["/reset-password", "/forgot-password"])).toEqual([
      "/reset-password",
      "/forgot-password",
    ])
  })

  it("leaves the order pages that carry no token as they are", () => {
    const paths = ["/order/confirmed/1042", "/order/confirmed/pending?attempt=pa_01", "/order/view"]

    expect(scrubForSentry(paths)).toEqual(paths)
  })

  it("masks an email address and an Indian mobile number inside a message", () => {
    const breadcrumb = {
      message: "duplicate key value: Key (email)=(asha.d+1@example.co.in) already exists",
      data: { note: "call +91-9876543210 or 9876543210 before noon" },
    }

    expect(scrubForSentry(breadcrumb)).toEqual({
      message: "duplicate key value: Key (email)=([email]) already exists",
      data: { note: "call [phone] or [phone] before noon" },
    })
  })

  // The store's own (ADR 0150): its pages and emails write a number this way.
  it("masks a mobile number with a space or a dash inside it, with +91, 91 or 0 before it", () => {
    for (const number of ["+91 98300 12345", "98300-12345", "919830012345", "09830012345"]) {
      expect(scrubForSentry(`call ${number} before noon`)).toBe("call [phone] before noon")
    }
    expect(scrubForSentry("order 12345 67890, invoice AK/26-27/000123")).toBe(
      "order 12345 67890, invoice AK/26-27/000123"
    )
  })

  // The store's own (ADR 0150): MikroORM writes every value into the query it puts in the message.
  it("takes a database error's query out, which holds a shopper's name and street, and keeps what went wrong", () => {
    const insert = `insert into "cart_address" ("first_name", "address_1") values ('Asha Sen', '12 Lake Road - 2nd floor')`
    const select = `select "c0".* from "customer" as "c0" where "c0"."last_name" = 'Sen' limit 1`

    expect(scrubForSentry(`${insert} - canceling statement due to statement timeout`)).toBe(
      "[query] - canceling statement due to statement timeout"
    )
    expect(scrubForSentry(`Job failed: ${select} - Connection terminated unexpectedly`)).toBe(
      "Job failed: [query] - Connection terminated unexpectedly"
    )
    // Medusa reads an order with some two hundred columns before it says from where.
    const columns = Array.from({ length: 200 }, (_, at) => `"o0"."column_${at}" as "o0__${at}"`)
    const read = `select ${columns.join(", ")} from "order" as "o0" where "o0"."email" = 'Asha Sen'`
    expect(scrubForSentry(`${read} - invalid byte sequence`)).toBe(
      "[query] - invalid byte sequence"
    )
    for (const count of [
      `select count(*) from "x" where "y" = 'Sen'`,
      `select distinct "x" from "y"`,
    ])
      expect(scrubForSentry(`${count} - boom`)).toBe("[query] - boom")
    for (const said of [
      `Product with handle: "asha", already exists - choose another from "Pieces"`,
      "The parcel left with (2) pieces - Shiprocket refused it",
    ])
      expect(scrubForSentry(said)).toBe(said)
  })

  // The store's own (ADR 0150): a report that hides which file failed, or which parcel, is no help.
  it("leaves the store's own file names in a stack, and a parcel's number", () => {
    const event = {
      tags: { label: "courier_event_failed", awb: "9830012345" },
      frames: [
        { filename: "../../apps/storefront/src/components/order/pending-page.tsx" },
        { filename: "../../apps/storefront/src/app/reset-password/page.tsx" },
        { filename: "/app/node_modules/@medusajs/core-flows/dist/order/index.js" },
      ],
    }

    expect(scrubForSentry(event)).toEqual(event)
  })

  // The store's own (ADR 0150): the store takes an email in any script, and a shopper's session or the
  // database's password would open more than an address.
  it("masks an email in any script, a session and a database's password", () => {
    for (const email of ["आशा@example.com", "asha@उदाहरण.भारत", "asha!sen&co@example.com"]) {
      expect(scrubForSentry(`Customer with email: ${email}, already exists.`)).toBe(
        "Customer with email: [email], already exists."
      )
    }
    const session = "eyJhbGciOiJIUzI1NiJ9.eyJhY3Rvcl9pZCI6ImN1cyJ9.c2lnbmF0dXJl"
    expect(scrubForSentry(`Bearer ${session} refused`)).toBe("Bearer [token] refused")
    expect(scrubForSentry("postgres://artisankatha:a1b2c3@postgres:5432/artisankatha")).toBe(
      "postgres://[password]@postgres:5432/artisankatha"
    )
  })

  it("takes no time over a long run of letters", () => {
    const start = performance.now()
    scrubForSentry("a".repeat(100_000))
    expect(performance.now() - start).toBeLessThan(1_000)
  })

  it("leaves ids, hashes and longer numbers that hold ten digits in a row alone", () => {
    const event = {
      event_id: "a6123456789b4c2d9e8f7a6b5c4d3e2f",
      tags: { attempt_id: "pa_01J9X6123456789KQ" },
      timestamp: 1_799_999_999.123,
      breadcrumbs: [{ data: { status_code: 503, started_ms: "17999999991234" } }],
    }

    expect(scrubForSentry(event)).toEqual(event)
  })

  it("returns a copy and never changes what it was given", () => {
    const event = { extra: { email: "asha@example.com", path: `/order/${TOKEN}` } }
    const before = structuredClone(event)

    const scrubbed = scrubForSentry(event)

    expect(event).toEqual(before)
    expect(scrubbed).not.toBe(event)
  })
})

// Stands in for an SDK's integration factories: each names what it made.
const integrations = {
  linkedErrorsIntegration: () => "linked errors",
  onUncaughtExceptionIntegration: () => "uncaught exceptions",
  onUnhandledRejectionIntegration: (options: { mode: "none" }) =>
    `unhandled rejections, mode ${options.mode}`,
}

describe("sentryServerOptions", () => {
  it("starts from the runtime values with errors only, collecting nothing about the shopper or the request and scrubbing every event and breadcrumb", () => {
    const options = sentryServerOptions(
      {
        dsn: "https://public@sentry.invalid/1",
        environment: "test",
        release: "1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439",
      },
      integrations
    )

    expect(options).toMatchObject({
      dsn: "https://public@sentry.invalid/1",
      environment: "test",
      release: "1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439",
      defaultIntegrations: false,
      enableOpenTelemetrySetup: false,
      enableRuntimeChannelInjection: false,
    })
    expect(options.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    })
    const event = { tags: { label: "settle_failed" }, message: "No cart for asha@example.com" }
    expect(options.beforeSend(event)).toEqual({ ...event, message: "No cart for [email]" })
    expect(options.beforeBreadcrumb).toBe(scrubForSentry)
    // What the SDK keeps of a promise rejected with a plain object: the object.
    const rejected = {
      ...event,
      extra: { __serialized__: { detail: "(Asha, Sen, 12 Lake Road)" } },
    }
    expect(options.beforeSend(rejected)).not.toHaveProperty("extra")
  })

  // The store's own (ADR 0150).
  describe("the limits", () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    const optionsAt = (time: string) => {
      vi.useFakeTimers({ now: new Date(time) })
      const dsn = "https://public@sentry.invalid/1"
      return sentryServerOptions({ dsn, environment: "test", release: undefined }, integrations)
    }
    const failure = (label: string) => ({ tags: { label } })

    it("drops a kind of failure past its twelfth event of the hour, and no other kind", () => {
      const { beforeSend } = optionsAt("2026-12-21T04:30:00.000Z")
      const sent = Array.from({ length: 40 }, () => beforeSend(failure("bag_read_failed")))

      expect(sent.filter(Boolean)).toHaveLength(EVENTS_AN_HOUR)
      expect(beforeSend(failure("refund_failed"))).toEqual(failure("refund_failed"))
    })

    it("counts each label, route, page and kind of error apart", () => {
      const { beforeSend } = optionsAt("2026-12-21T04:30:00.000Z")
      const thrown = (type: string) => ({ exception: { values: [{ type }] } })
      const kinds = [
        { tags: { route: "/store/carts/:id" } },
        { tags: { route: "/store/regions" } },
        { transaction: "GET /shop" },
        { transaction: "GET /bag" },
        { ...failure("bag_read_failed"), ...thrown("TypeError") },
        { ...failure("bag_read_failed"), ...thrown("ZodError") },
      ]
      for (const [at, kind] of kinds.entries()) {
        // Each pair in an hour of its own, a day after the one before: a day takes sixty in all.
        vi.setSystemTime(Date.UTC(2026, 11, 21 + Math.floor(at / 2), 5))
        const sent = Array.from({ length: 20 }, () => beforeSend(kind))
        expect(sent.filter(Boolean), JSON.stringify(kind)).toHaveLength(EVENTS_AN_HOUR)
      }
    })

    it("keeps the errors a stranger can set off to sixty a day, and the labelled ones going", () => {
      const { beforeSend } = optionsAt("2026-12-21T00:00:00.000Z")
      const flood = (hour: number) => {
        vi.setSystemTime(Date.UTC(2026, 11, 21, hour))
        const pages = Array.from({ length: 49 }, (_, at) => ({ transaction: `POST /page-${at}` }))
        return pages.filter((page) => beforeSend(page) !== null).length
      }
      const sent = [0, 1, 2, 3].reduce((sum, hour) => sum + flood(hour), 0)

      expect(sent).toBe(VISITORS_A_DAY)
      expect(beforeSend(failure("refund_failed"))).not.toBeNull()
      expect(flood(24)).toBe(49)
    })

    // What nobody outside can set off has a count of its own (ADR 0150), record by record: a dozen
    // refunds that go on failing would otherwise hide the thirteenth.
    it("hears of every record whose money is stuck, whatever else failed that day and however many there are", () => {
      const { beforeSend } = optionsAt("2026-12-21T04:30:00.000Z")
      for (let at = 0; at < 200; at += 1) {
        beforeSend({ transaction: `GET /page-${at}` })
        beforeSend(failure(`page_${at}_failed`))
        beforeSend(failure("limit_reached"))
      }
      const refunds = Array.from({ length: 40 }, (_, at) => ({
        tags: { label: "refund_failed", order_id: `order_${at}` },
      }))

      expect(refunds.map((refund) => beforeSend(refund))).toEqual(refunds)
      expect(beforeSend(failure("checkout_confirm_failed"))).not.toBeNull()
    })

    it("hears what is said of a record twice a day, and whatever else is said of it", () => {
      const { beforeSend } = optionsAt("2026-12-21T04:30:00.000Z")
      const said = (value: string, order_id = "order_1") => ({
        tags: { label: "refund_failed", order_id },
        exception: { values: [{ type: "refund_failed", value }] },
      })
      const heard = (value: string, order?: string) => beforeSend(said(value, order)) !== null
      const hourly = Array.from({ length: 24 }, (_, hour) => {
        vi.setSystemTime(Date.UTC(2026, 11, 22, hour))
        return heard("Razorpay refused it: the balance is low")
      })

      expect(hourly.filter(Boolean)).toHaveLength(2)
      expect(heard("Razorpay refused it: the balance is low", "order_2")).toBe(true)
      expect(heard("It never reached Razorpay")).toBe(true)
      vi.setSystemTime(Date.UTC(2026, 11, 23))
      expect(heard("Razorpay refused it: the balance is low")).toBe(true)
    })

    it("stops at six a day for a record whose words change each time", () => {
      const { beforeSend } = optionsAt("2026-12-21T04:30:00.000Z")
      const sent = Array.from({ length: 48 }, (_, half) => {
        vi.setSystemTime(Date.UTC(2026, 11, 22, 0, half * 30))
        return beforeSend({
          tags: { label: "email_not_sent", template: "email-code" },
          exception: { values: [{ type: "Error", value: `not sent notification=${half}` }] },
        })
      })

      expect(sent.filter(Boolean)).toHaveLength(6)
    })

    it("hears twelve times a day of what a shopper can set off with as many accounts or presses as they like", () => {
      const { beforeSend } = optionsAt("2026-12-21T00:00:00.000Z")
      const day = Array.from({ length: 48 }, (_, half) => {
        vi.setSystemTime(Date.UTC(2026, 11, 21, 0, half * 30))
        return [
          beforeSend({ tags: { label: "limit_reached", customer_id: `cus_${half}` } }),
          beforeSend({ tags: { label: "razorpay_start_failed", attempt_id: `pa_${half}` } }),
        ]
      })

      expect(day.filter(([limit]) => limit)).toHaveLength(12)
      expect(day.filter(([, start]) => start)).toHaveLength(12)
    })

    it("counts a page's failures with a label among the day's sixty", () => {
      const { beforeSend } = optionsAt("2026-12-21T00:00:00.000Z")
      const sent = Array.from({ length: 100 }, (_, at) => [
        beforeSend(failure(`page_${at}_failed`)),
        beforeSend({ transaction: `GET /page-${at}` }),
      ])

      expect(sent.flat().filter(Boolean)).toHaveLength(60)
    })

    it("leaves room in the month for the store's own reports, though both servers are flooded all month", () => {
      const pages = Array.from({ length: 10 }, (_, at) => ({ transaction: `GET /page-${at}` }))
      const labels = {
        backend: ["limit_reached", "razorpay_start_failed", "email_not_sent"],
        storefront: ["sign_in_failed", "register_failed", "address_save_failed"],
      }
      let sent = 0
      for (const its of Object.values(labels)) {
        const { beforeSend } = optionsAt("2026-12-01T00:00:00.000Z")
        const flood = [...pages, ...its.map(failure)]
        for (let hour = 0; hour < 31 * 24; hour += 1) {
          vi.setSystemTime(Date.UTC(2026, 11, 1, hour))
          for (let at = 0; at < 13; at += 1) {
            const said = { exception: { values: [{ type: "Error", value: `${hour} ${at}` }] } }
            sent += flood.filter((event) => beforeSend({ ...event, ...said }) !== null).length
          }
        }
      }

      expect(sent).toBe(4_650)
    })

    it("starts again at the next hour", () => {
      const { beforeSend } = optionsAt("2026-12-21T04:59:00.000Z")
      for (let at = 0; at < 40; at += 1) beforeSend(failure("bag_read_failed"))
      expect(beforeSend(failure("bag_read_failed"))).toBeNull()

      vi.setSystemTime(new Date("2026-12-21T05:00:00.000Z"))
      expect(beforeSend(failure("bag_read_failed"))).not.toBeNull()
    })
  })

  it("adds the SDK's integrations for an error's causes and the process's crashes, observing rejections without changing how the runtime handles them", () => {
    const options = sentryServerOptions(
      { dsn: "https://public@sentry.invalid/1", environment: "test", release: undefined },
      integrations
    )

    expect(options.integrations).toEqual([
      "linked errors",
      "uncaught exceptions",
      "unhandled rejections, mode none",
    ])
  })
})
