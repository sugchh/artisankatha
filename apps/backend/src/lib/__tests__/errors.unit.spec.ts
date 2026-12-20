import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ERROR_CODES, customerMessage } from "@artisankatha/shared"
import * as Sentry from "@sentry/node"

import { Refusal, causeOf, handleError } from "../errors"

// The seam is the error handler at the end of the request: an error in, a
// status, headers, a JSON body and any Sentry event out. Medusa's own handler
// is the fallback for every error that carries none of the shared codes. The
// SDK is started here with a DSN that names nowhere and a transport that sends
// nothing, and every event it would send is kept as `beforeSend` sees it; the
// backend starts its own only when nothing has.
//
// The old file, which came with Sentry (ADR 0075, ADR 0150). The store's refusal is the class
// Refusal where the old one was made by a function, and the seconds to wait go in the Retry-After
// header alone, never in the body. The last describe is the store's own: the words a failure's log
// line may carry (ADR 0144).
const events: Sentry.ErrorEvent[] = []

beforeAll(() => {
  Sentry.initWithoutDefaultIntegrations({
    dsn: "https://public@sentry.invalid/1",
    transport: (options) => Sentry.createTransport(options, async () => ({})),
    beforeSend(event) {
      events.push(event)
      return null
    },
  })
})

beforeEach(() => {
  events.length = 0
})

afterAll(async () => {
  await Sentry.close()
})

function harness() {
  const headers: Record<string, string> = {}
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code
      return this
    },
    set(name: string, value: string) {
      headers[name.toLowerCase()] = value
      return this
    },
    json(body: unknown) {
      this.body = body
    },
  }
  const logger = { error: jest.fn(), info: jest.fn() }
  const req = {
    scope: { resolve: () => logger },
    method: "GET",
    path: "/store/pincodes/700001",
    route: { path: "/store/pincodes/:pincode" },
  }
  const next = jest.fn()
  return {
    res,
    headers,
    logger,
    handle: (error: unknown) =>
      handleError(
        error,
        req as unknown as MedusaRequest,
        res as unknown as MedusaResponse,
        next as unknown as MedusaNextFunction
      ),
  }
}

describe("Refusal", () => {
  it("is a MedusaError carrying the shared code, the shared copy and the row's details", () => {
    const error = new Refusal("rate_limited", { retry_after: 7 })

    expect(MedusaError.isMedusaError(error)).toBe(true)
    expect(error.code).toBe("rate_limited")
    expect(error.message).toBe(customerMessage("rate_limited"))
    expect(error.details).toEqual({ retry_after: 7 })
    expect(new Refusal("ordering_paused").details).toBeUndefined()
  })
})

describe("handleError", () => {
  it("answers every shared code with its status from the one table, the code and its details", async () => {
    const { res, handle } = harness()

    await handle(new Refusal("rate_limited", { retry_after: 7 }))
    expect(res.statusCode).toBe(429)
    expect(res.body).toEqual({
      type: expect.any(String),
      code: "rate_limited",
      message: customerMessage("rate_limited"),
    })

    for (const [code, { status }] of Object.entries(ERROR_CODES)) {
      const each = harness()
      await each.handle(new Refusal(code as keyof typeof ERROR_CODES))
      expect([code, each.res.statusCode]).toEqual([code, status])
      expect(each.res.body).toEqual({
        type: expect.any(String),
        code,
        message: customerMessage(code as keyof typeof ERROR_CODES),
      })
    }
  })

  it("answers Register's account_exists in the words of how the account signs in", async () => {
    const google = harness()
    await google.handle(new Refusal("account_exists", { sign_in: "google" }))
    expect(google.res.body).toMatchObject({
      code: "account_exists",
      message: "This email signs in with Google.",
      details: { sign_in: "google" },
    })

    const password = harness()
    await password.handle(new Refusal("account_exists", { sign_in: "password" }))
    expect(password.res.body).toMatchObject({
      message: "There's already an account with this email. Sign in, or set a new password.",
    })
  })

  it("adds the Retry-After header to a rate-limited answer", async () => {
    const { headers, handle } = harness()

    await handle(new Refusal("rate_limited", { retry_after: 12 }))

    expect(headers["retry-after"]).toBe("12")
  })

  it("maps Medusa's own stock error through the same table", async () => {
    const { res, handle } = harness()

    await handle(
      new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Some variants do not have the required inventory",
        MedusaError.Codes.INSUFFICIENT_INVENTORY
      )
    )

    // The shared copy, not Medusa's wording: the storefront's SDK error keeps
    // the status and the message alone, and reads the code back from them.
    expect(res.statusCode).toBe(400)
    expect(res.body).toEqual({
      type: "not_allowed",
      code: "insufficient_inventory",
      message: customerMessage("insufficient_inventory"),
    })
  })

  it("leaves every other error to Medusa's handler", async () => {
    const notFound = harness()
    await notFound.handle(new MedusaError(MedusaError.Types.NOT_FOUND, "No such cart"))
    expect(notFound.res.statusCode).toBe(404)
    expect(notFound.res.body).toMatchObject({ type: "not_found", message: "No such cart" })

    const unknown = harness()
    await unknown.handle(new Error("boom"))
    expect(unknown.res.statusCode).toBe(500)
    expect(unknown.res.body).toMatchObject({ type: "unknown_error" })
    expect(unknown.logger.error).toHaveBeenCalled()
  })

  it("logs a refused request by fixed labels and the route's pattern, never the path", async () => {
    const { logger, handle } = harness()

    await handle(new Refusal("rate_limited", { retry_after: 3 }))

    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith("rate_limited 429 GET /store/pincodes/:pincode")
    expect(String(logger.info.mock.calls[0]?.[0])).not.toContain("700001")
  })

  it("raises an error Medusa answers with a 5xx in Sentry, by the method, the route's pattern and the status", async () => {
    const { res, handle } = harness()
    const thrown = new Error("Connection terminated unexpectedly")

    await handle(thrown)
    await Sentry.flush(2_000)

    expect(res.statusCode).toBe(500)
    expect(events).toHaveLength(1)
    expect(events[0]!.tags).toEqual({
      method: "GET",
      route: "/store/pincodes/:pincode",
      status: "500",
    })
    expect(events[0]!.exception?.values?.[0]?.value).toBe("Connection terminated unexpectedly")
    expect(JSON.stringify(events[0])).not.toContain("700001")
  })

  it("raises nothing in Sentry for a refusal: a 4xx, or a shared code whatever its status", async () => {
    const { handle } = harness()

    await handle(new MedusaError(MedusaError.Types.NOT_FOUND, "No such cart"))
    await handle(new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid request"))
    for (const code of Object.keys(ERROR_CODES)) {
      await handle(new Refusal(code as keyof typeof ERROR_CODES))
    }
    await Sentry.flush(2_000)

    expect(events).toEqual([])
  })
})

// A failure's log line gives an error's own words only when the store or Medusa wrote them as a
// MedusaError. A database error's message holds its query and the values bound to it, so it gives
// only its name and code (ADR 0144).
describe("causeOf", () => {
  it("gives a MedusaError's message, and a workflow's plain copy of one", () => {
    const refused = new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The credit note would take back ₹402 more than its invoice has left"
    )
    expect(causeOf(refused)).toBe(
      "The credit note would take back ₹402 more than its invoice has left"
    )
    expect(causeOf({ ...refused, message: refused.message, name: refused.name })).toBe(
      "The credit note would take back ₹402 more than its invoice has left"
    )
  })

  it("gives only the name and code of any other error, never its message", () => {
    const timedOut = Object.assign(
      new Error(
        `insert into "tax_document" ("buyer") values ('{"name":"Asha Sen","phone":"+919876543210"}') - canceling statement due to statement timeout`
      ),
      { name: "DriverException", code: "57014" }
    )
    expect(causeOf(timedOut)).toBe("DriverException 57014")
    expect(causeOf({ ...timedOut, message: timedOut.message, name: timedOut.name })).toBe(
      "DriverException 57014"
    )
    expect(causeOf(new TypeError("fetch failed"))).toBe("TypeError")
  })

  it("gives no words for what isn't an error", () => {
    expect(causeOf("Asha Sen, 12 Lake Road")).toBe("unknown error")
    expect(causeOf(null)).toBe("unknown error")
    expect(causeOf({})).toBe("unknown error")
  })
})
