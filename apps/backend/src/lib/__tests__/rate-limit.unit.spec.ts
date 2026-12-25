import { createHash } from "node:crypto"

import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { CLIENT_IP_HEADER } from "@artisankatha/shared"

import { now } from "../clock"
import { orderEmailToken } from "../order-link"

import {
  RATE_LIMITS,
  checkRateLimit,
  enforceAccountRateLimits,
  enforceRateLimit,
  clearSignInLimits,
  forgetSignIn,
  rateLimitByCustomer,
  rateLimitByIp,
  rateLimitByLinkedOrder,
  rateLimitByPathId,
  rateLimitKey,
  type RateLimitCounter,
  type RateLimitScope,
} from "../rate-limit"

// The seam is the counter: the limiter asks it to count one hit on a key
// inside a window and decides from the count and the time left. This
// in-memory counter has a clock the tests move; the Redis one is proved by
// integration-tests/http/rate-limit.spec.ts.
//
// The old file comes whole (ADR 0091). Its case that forgets a sign-in that
// succeeded runs since Sign in counts its tries (ADR 0093).
class MemoryCounter implements RateLimitCounter {
  now = 0
  private readonly entries = new Map<string, { count: number; expiresAt: number }>()

  async hit(key: string, windowMs: number) {
    const entry = this.entries.get(key)
    if (!entry || entry.expiresAt <= this.now) {
      this.entries.set(key, { count: 1, expiresAt: this.now + windowMs })
      return { count: 1, ttlMs: windowMs }
    }
    entry.count += 1
    return { count: entry.count, ttlMs: entry.expiresAt - this.now }
  }

  async count(key: string) {
    const entry = this.entries.get(key)
    return entry && entry.expiresAt > this.now ? entry.count : 0
  }

  async unhit(key: string, _windowMs: number, hits = 1) {
    const entry = this.entries.get(key)
    if (entry) entry.count -= hits
  }

  async clear(key: string) {
    this.entries.delete(key)
  }

  keys() {
    return [...this.entries.keys()]
  }
}

const scopes = Object.keys(RATE_LIMITS) as RateLimitScope[]

describe("RATE_LIMITS", () => {
  it("holds the rows of 04 D.7 with their windows", () => {
    expect(RATE_LIMITS).toEqual({
      "payment_attempt_start:cart": { limit: 10, windowMs: 600_000 },
      "payment_attempt_start:ip": { limit: 300, windowMs: 600_000 },
      "payment_attempt_confirm:attempt": { limit: 20, windowMs: 600_000 },
      "payment_attempt_confirm:ip": { limit: 600, windowMs: 600_000 },
      "payment_attempt_read:ip": { limit: 2_400, windowMs: 600_000 },
      "pincode_lookup:ip": { limit: 120, windowMs: 60_000 },
      "sign_in:ip": { limit: 5, windowMs: 900_000 },
      "sign_in:email": { limit: 5, windowMs: 900_000 },
      "account_request:ip": { limit: 10, windowMs: 3_600_000 },
      "account_request:email": { limit: 10, windowMs: 3_600_000 },
      "code_confirm:email": { limit: 10, windowMs: 3_600_000 },
      "google_connect:ip": { limit: 10, windowMs: 3_600_000 },
      "invoice_download:customer": { limit: 20, windowMs: 600_000 },
      "invoice_download:order": { limit: 20, windowMs: 600_000 },
    })
  })
})

describe("rateLimitKey", () => {
  it("names the scope and hides the subject behind its sha256", () => {
    const key = rateLimitKey("pincode_lookup:ip", "203.0.113.7")

    expect(key).toBe(
      `rl:pincode_lookup:ip:${createHash("sha256").update("203.0.113.7").digest("hex")}`
    )
    expect(key).not.toContain("203.0.113.7")
  })
})

describe("checkRateLimit", () => {
  it.each(scopes)(
    "%s allows the row's limit in its window and refuses the next hit",
    async (scope) => {
      const counter = new MemoryCounter()
      const { limit, windowMs } = RATE_LIMITS[scope]

      for (let hit = 1; hit <= limit; hit += 1) {
        expect(await checkRateLimit(counter, scope, "subject-a")).toEqual({ allowed: true })
      }
      expect(await checkRateLimit(counter, scope, "subject-a")).toEqual({
        allowed: false,
        retryAfterSeconds: windowMs / 1000,
      })
    }
  )

  it("keeps a separate bucket per subject and per scope", async () => {
    const counter = new MemoryCounter()
    const { limit } = RATE_LIMITS["pincode_lookup:ip"]

    for (let hit = 0; hit <= limit; hit += 1) {
      await checkRateLimit(counter, "pincode_lookup:ip", "203.0.113.7")
    }

    expect(await checkRateLimit(counter, "pincode_lookup:ip", "203.0.113.7")).toMatchObject({
      allowed: false,
    })
    expect(await checkRateLimit(counter, "pincode_lookup:ip", "203.0.113.8")).toEqual({
      allowed: true,
    })
    expect(await checkRateLimit(counter, "payment_attempt_confirm:ip", "203.0.113.7")).toEqual({
      allowed: true,
    })
  })

  it("says how many whole seconds are left, at least one, and opens a new window when the old one ends", async () => {
    const counter = new MemoryCounter()
    const { limit, windowMs } = RATE_LIMITS["pincode_lookup:ip"]

    for (let hit = 0; hit < limit; hit += 1) {
      await checkRateLimit(counter, "pincode_lookup:ip", "203.0.113.7")
    }

    counter.now = windowMs - 1_500
    expect(await checkRateLimit(counter, "pincode_lookup:ip", "203.0.113.7")).toEqual({
      allowed: false,
      retryAfterSeconds: 2,
    })

    counter.now = windowMs - 1
    expect(await checkRateLimit(counter, "pincode_lookup:ip", "203.0.113.7")).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    })

    counter.now = windowMs
    expect(await checkRateLimit(counter, "pincode_lookup:ip", "203.0.113.7")).toEqual({
      allowed: true,
    })
  })
})

describe("enforceRateLimit", () => {
  it("throws the rate_limited error with retry_after once the limit is spent", async () => {
    const counter = new MemoryCounter()
    const { limit } = RATE_LIMITS["payment_attempt_start:cart"]

    for (let hit = 0; hit < limit; hit += 1) {
      await enforceRateLimit(counter, "payment_attempt_start:cart", "cart_01")
    }

    await expect(
      enforceRateLimit(counter, "payment_attempt_start:cart", "cart_01")
    ).rejects.toMatchObject({ code: "rate_limited", details: { retry_after: 600 } })
  })
})

describe("rateLimitByIp", () => {
  function call(middleware: ReturnType<typeof rateLimitByIp>, ip?: string) {
    const req = {
      headers: ip === undefined ? {} : { [CLIENT_IP_HEADER]: ip },
    } as unknown as MedusaRequest
    const next = jest.fn()
    return middleware(req, {} as MedusaResponse, next as unknown as MedusaNextFunction).then(
      () => next.mock.calls[0] ?? []
    )
  }

  it("counts each forwarded IP in its own bucket and refuses through next(error)", async () => {
    const counter = new MemoryCounter()
    const middleware = rateLimitByIp("pincode_lookup:ip", counter)
    const { limit } = RATE_LIMITS["pincode_lookup:ip"]

    for (let hit = 0; hit < limit; hit += 1) {
      expect(await call(middleware, "203.0.113.7")).toEqual([])
    }
    const [refused] = await call(middleware, "203.0.113.7")
    expect(refused).toMatchObject({ code: "rate_limited", details: { retry_after: 60 } })

    expect(await call(middleware, "203.0.113.8")).toEqual([])
    expect(counter.keys()).toEqual([
      rateLimitKey("pincode_lookup:ip", "203.0.113.7"),
      rateLimitKey("pincode_lookup:ip", "203.0.113.8"),
    ])
  })

  // The bucket one request opens: an address's subject is seen only as the key it counts on.
  async function bucketOf(ip: string) {
    const counter = new MemoryCounter()
    await call(rateLimitByIp("pincode_lookup:ip", counter), ip)
    return counter.keys()[0]
  }

  it("counts an IPv6 client by its /56 network, so rotating the bits below it opens no new bucket", async () => {
    const network = await bucketOf("2405:201:abcd:1200::1")

    expect(await bucketOf("2405:201:abcd:1234::1")).toBe(network)
    expect(await bucketOf("2405:201:abcd:12ff:ffff:ffff:ffff:ffff")).toBe(network)
    expect(await bucketOf("2405:201:abcd:1300::1")).not.toBe(network)
    expect(await bucketOf("2405:201:abce:1200::1")).not.toBe(network)
    expect(await bucketOf("2405:202:abcd:1200::1")).not.toBe(network)
  })

  it("counts every spelling of one IPv6 address alike", async () => {
    const address = await bucketOf("2405:201:abcd:1234::1")

    expect(await bucketOf("2405:0201:ABCD:1234:0000:0000:0000:0001")).toBe(address)
    expect(await bucketOf("2405:201:abcd:1234:0:0::1")).toBe(address)
    expect(await bucketOf("2405:201:abcd:1234::0:0:1")).toBe(address)
    expect(await bucketOf("2405::1200:0:0:0:1")).toBe(await bucketOf("2405:0:0:1200::1"))
    expect(await bucketOf("2405::1200:0:0:0:1")).not.toBe(await bucketOf("2405:0:1200::1"))
  })

  it("counts an IPv4-mapped IPv6 address as its IPv4 address, and IPv4 addresses one by one", async () => {
    const ipv4 = await bucketOf("203.0.113.7")

    expect(await bucketOf("::ffff:203.0.113.7")).toBe(ipv4)
    expect(await bucketOf("::FFFF:cb00:7107")).toBe(ipv4)
    expect(await bucketOf("0:0:0:0:0:ffff:203.0.113.7")).toBe(ipv4)
    expect(await bucketOf("::ffff:203.0.113.8")).not.toBe(ipv4)
    expect(await bucketOf("203.0.113.8")).not.toBe(ipv4)
  })

  it("puts every request without a forwarded IP in the one unknown bucket", async () => {
    const counter = new MemoryCounter()
    const middleware = rateLimitByIp("pincode_lookup:ip", counter)

    await call(middleware)
    await call(middleware, "not an ip")

    expect(counter.keys()).toEqual([rateLimitKey("pincode_lookup:ip", "unknown")])
  })
})

// The store's own case: the cash route counts each cart's presses apart (ADR 0100).
describe("rateLimitByPathId", () => {
  it("counts each id in the path in its own bucket and refuses through next(error)", async () => {
    const counter = new MemoryCounter()
    const middleware = rateLimitByPathId("payment_attempt_start:cart", counter)
    const call = (id: string) => {
      const req = { headers: {}, params: { id } } as unknown as MedusaRequest
      const next = jest.fn()
      return middleware(req, {} as MedusaResponse, next as unknown as MedusaNextFunction).then(
        () => next.mock.calls[0] ?? []
      )
    }
    const { limit } = RATE_LIMITS["payment_attempt_start:cart"]

    for (let hit = 0; hit < limit; hit += 1) expect(await call("cart_01")).toEqual([])
    const [refused] = await call("cart_01")
    expect(refused).toMatchObject({ code: "rate_limited", details: { retry_after: 600 } })

    expect(await call("cart_02")).toEqual([])
    expect(counter.keys()).toEqual([
      rateLimitKey("payment_attempt_start:cart", "cart_01"),
      rateLimitKey("payment_attempt_start:cart", "cart_02"),
    ])
  })
})

// The store's own case: an invoice's download counts each signed-in customer apart (ADR 0140).
describe("rateLimitByCustomer", () => {
  function call(middleware: ReturnType<typeof rateLimitByCustomer>, customer?: string) {
    const req = {
      headers: {},
      ...(customer === undefined ? {} : { auth_context: { actor_id: customer } }),
    } as unknown as MedusaStoreRequest
    const next = jest.fn()
    return middleware(req, {} as MedusaResponse, next as unknown as MedusaNextFunction).then(
      () => next.mock.calls[0] ?? []
    )
  }

  it("counts each customer in their own bucket and refuses through next(error)", async () => {
    const counter = new MemoryCounter()
    const middleware = rateLimitByCustomer("invoice_download:customer", counter)
    const { limit } = RATE_LIMITS["invoice_download:customer"]

    for (let hit = 0; hit < limit; hit += 1) expect(await call(middleware, "cus_01")).toEqual([])
    const [refused] = await call(middleware, "cus_01")
    expect(refused).toMatchObject({ code: "rate_limited", details: { retry_after: 600 } })

    expect(await call(middleware, "cus_02")).toEqual([])
    expect(counter.keys()).toEqual([
      rateLimitKey("invoice_download:customer", "cus_01"),
      rateLimitKey("invoice_download:customer", "cus_02"),
    ])
  })

  it("refuses a request without a customer as unauthorized, and counts nothing", async () => {
    const counter = new MemoryCounter()

    const [refused] = await call(rateLimitByCustomer("invoice_download:customer", counter))

    expect(refused).toMatchObject({ type: "unauthorized" })
    expect(counter.keys()).toEqual([])
  })
})

// The store's own case: the invoice behind an order link counts the order its token names (ADR
// 0145).
describe("rateLimitByLinkedOrder", () => {
  function call(middleware: ReturnType<typeof rateLimitByLinkedOrder>, token: string) {
    const req = { headers: {}, params: { token } } as unknown as MedusaRequest
    const next = jest.fn()
    return middleware(req, {} as MedusaResponse, next as unknown as MedusaNextFunction).then(
      () => next.mock.calls[0] ?? []
    )
  }

  it("counts each order in its own bucket whichever email's token names it, and refuses through next(error)", async () => {
    const counter = new MemoryCounter()
    const middleware = rateLimitByLinkedOrder("invoice_download:order", counter)
    const { limit } = RATE_LIMITS["invoice_download:order"]
    const tokens = [
      orderEmailToken("order_01", now()),
      orderEmailToken("order_01", new Date(now().getTime() - 3_600_000)),
    ]

    for (let hit = 0; hit < limit; hit += 1) {
      expect(await call(middleware, tokens[hit % 2]!)).toEqual([])
    }
    const [refused] = await call(middleware, tokens[0]!)
    expect(refused).toMatchObject({ code: "rate_limited", details: { retry_after: 600 } })

    expect(await call(middleware, orderEmailToken("order_02", now()))).toEqual([])
    expect(counter.keys()).toEqual([
      rateLimitKey("invoice_download:order", "order_01"),
      rateLimitKey("invoice_download:order", "order_02"),
    ])
  })

  it("lets a token that isn't the store's through uncounted, for its route to answer 404", async () => {
    const counter = new MemoryCounter()
    const [body] = orderEmailToken("order_01", now()).split(".")

    expect(
      await call(rateLimitByLinkedOrder("invoice_download:order", counter), `${body}.forged`)
    ).toEqual([])
    expect(counter.keys()).toEqual([])
  })
})

describe("the account rows", () => {
  const req = (ip: string) => ({ headers: { [CLIENT_IP_HEADER]: ip } }) as unknown as MedusaRequest

  it("counts an account request against its address and its email, and refuses either once spent", async () => {
    const counter = new MemoryCounter()
    for (let request = 1; request <= 10; request += 1) {
      await enforceAccountRateLimits(
        req(`203.0.113.${request}`),
        "account_request",
        "asha@example.com",
        counter
      )
    }

    await expect(
      enforceAccountRateLimits(req("203.0.113.99"), "account_request", "asha@example.com", counter)
    ).rejects.toMatchObject({ code: "rate_limited", details: { retry_after: 3600 } })
    await expect(
      enforceAccountRateLimits(req("203.0.113.99"), "account_request", "sen@example.com", counter)
    ).resolves.toBeUndefined()
  })

  it("counts only a sign-in's failures: a success clears the email's and takes its own hit back from the address", async () => {
    const counter = new MemoryCounter()
    const signIn = (email: string) =>
      enforceAccountRateLimits(req("203.0.113.7"), "sign_in", email, counter)

    // Four failures, then the right password: five hits, one of them taken back.
    for (let attempt = 1; attempt <= 5; attempt += 1) await signIn("asha@example.com")
    await forgetSignIn(req("203.0.113.7"), "asha@example.com", counter)
    await signIn("sen@example.com")

    await expect(signIn("asha@example.com")).rejects.toMatchObject({ code: "rate_limited" })
    expect(counter.keys()).not.toContain(rateLimitKey("sign_in:email", "asha@example.com"))
  })

  // The store's own cases (ADR 0131): a password saved through its link.
  it("clears the email's failures once a password is saved, and lets the address that guessed at it sign in", async () => {
    const counter = new MemoryCounter()
    const signIn = () =>
      enforceAccountRateLimits(req("203.0.113.7"), "sign_in", "asha@example.com", counter)
    for (let attempt = 1; attempt <= 5; attempt += 1) await signIn()
    await expect(signIn()).rejects.toMatchObject({ code: "rate_limited" })

    await clearSignInLimits(req("203.0.113.7"), "asha@example.com", counter)

    await expect(signIn()).resolves.toBeUndefined()
    expect(await counter.count(rateLimitKey("sign_in:email", "asha@example.com"))).toBe(1)
  })

  it("never gives back an address's guesses at other emails when it saves a password of its own", async () => {
    const counter = new MemoryCounter()
    const signIn = (email: string) =>
      enforceAccountRateLimits(req("203.0.113.7"), "sign_in", email, counter)
    for (const email of ["one@example.com", "two@example.com", "three@example.com"]) {
      await signIn(email)
    }
    await signIn("mallory@example.com")
    await signIn("mallory@example.com")

    await clearSignInLimits(req("203.0.113.7"), "mallory@example.com", counter)

    // Five tries counted, two of them on the email saved: three stay.
    expect(await counter.count(rateLimitKey("sign_in:ip", "203.0.113.7"))).toBe(3)
    await signIn("four@example.com")
    await signIn("five@example.com")
    await expect(signIn("six@example.com")).rejects.toMatchObject({ code: "rate_limited" })
  })
})
