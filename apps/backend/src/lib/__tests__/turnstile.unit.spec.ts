import {
  COD_TURNSTILE_ACTION,
  TURNSTILE_TOKEN_HEADER,
  type PaymentAttemptBody,
} from "@artisankatha/shared"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { config } from "../../config/env"
import {
  SITEVERIFY_URL,
  requireCodTurnstile,
  turnstileCheckFor,
  verifyTurnstile,
  type TurnstileCheck,
} from "../turnstile"

// The old file comes whole (ADR 0135), with the shared body's type under its name here,
// PaymentAttemptBody. The store's own cases at the end check what a store without a secret does.

// The salvaged siteverify client (04 F.8; the old backend's
// utils/turnstile.ts and its tests, B.6): the seam is the network, a fetch
// the test answers, so every answer Cloudflare gives is played back here
// without a request leaving the machine. The answers' shapes are Cloudflare's
// own, those of its test secrets read from the live endpoint on 2026-10-03
// (ADR-119).

const LIVE: TurnstileCheck = {
  secret: "0x4AAAAAAAExampleSecretKey",
  hostname: "artisankatha.com",
  action: COD_TURNSTILE_ACTION,
}
const TEST_SECRET: TurnstileCheck = { ...LIVE, secret: "1x0000000000000000000000000000000AA" }
const IP = "203.0.113.7"
const CART = "cart_01K7Q5N1V2W3X4Y5Z6A7B8C9D0"
const OTHER_CART = "cart_01K7Q5N1V2W3X4Y5Z6A7B8C9D1"

type Call = { url: string; init: RequestInit; body: Record<string, unknown> }

function answering(answer: () => Promise<Response> | Response) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      init: init ?? {},
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    })
    return answer()
  }) as typeof fetch
  return { fetchImpl, calls }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const live = (overrides: Record<string, unknown> = {}) =>
  json({
    success: true,
    "error-codes": [],
    challenge_ts: "2026-10-03T05:11:38.557Z",
    hostname: "artisankatha.com",
    action: COD_TURNSTILE_ACTION,
    ...overrides,
  })

// What Cloudflare's always-passing test secret answers, for any token.
const testKeyAnswer = () =>
  json({
    success: true,
    "error-codes": [],
    challenge_ts: "2026-10-03T05:11:38.557Z",
    hostname: "example.com",
    metadata: { result_with_testing_key: true },
  })

describe("verifyTurnstile", () => {
  it("passes a token Cloudflare vouches for, for this action on the storefront's host", async () => {
    const { fetchImpl, calls } = answering(() => live())
    expect(await verifyTurnstile(" token-1 ", CART, IP, LIVE, fetchImpl)).toBe("passed")

    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call?.url).toBe(SITEVERIFY_URL)
    expect(call?.init.method).toBe("POST")
    expect(call?.init.signal).toBeInstanceOf(AbortSignal)
    expect(call?.body).toEqual({
      secret: LIVE.secret,
      response: "token-1",
      remoteip: IP,
      idempotency_key: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      ),
    })
  })

  it("asks again with the same idempotency key for the same token on the same cart, so a repeated placement gets the same answer", async () => {
    const { fetchImpl, calls } = answering(() => live())
    await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)
    await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)
    await verifyTurnstile("token-2", CART, IP, LIVE, fetchImpl)
    const keys = calls.map((call) => call.body["idempotency_key"])
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[0])
  })

  // One solved widget is one cart's placement: Cloudflare refuses the fresh
  // request as timeout-or-duplicate instead of playing its first answer back
  // (ADR-225).
  it("asks afresh, under another idempotency key, about the same token on another cart", async () => {
    const { fetchImpl, calls } = answering(() => live())
    await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)
    await verifyTurnstile("token-1", OTHER_CART, IP, LIVE, fetchImpl)
    const keys = calls.map((call) => call.body["idempotency_key"])
    expect(keys[1]).not.toBe(keys[0])
  })

  it("sends no remote IP when the edge could not name one", async () => {
    const { fetchImpl, calls } = answering(() => live())
    await verifyTurnstile("token-1", CART, "unknown", LIVE, fetchImpl)
    expect(calls[0]?.body).not.toHaveProperty("remoteip")
  })

  it("refuses a missing or malformed token before asking Cloudflare", async () => {
    const { fetchImpl, calls } = answering(() => live())
    for (const token of [undefined, "", "   ", ["token-1"], "x".repeat(2049), "token\r\n-1"]) {
      expect(await verifyTurnstile(token, CART, IP, LIVE, fetchImpl)).toBe("missing_token")
    }
    expect(calls).toEqual([])
  })

  it("rejects a token Cloudflare refuses, and a live answer for another action or host", async () => {
    const answers = [
      () => json({ success: false, "error-codes": ["invalid-input-response"] }),
      () => json({ success: false, "error-codes": ["timeout-or-duplicate"] }),
      () => live({ action: "login" }),
      () => live({ action: undefined }),
      () => live({ hostname: "evil.example" }),
      () => live({ hostname: undefined }),
    ]
    for (const answer of answers) {
      const { fetchImpl } = answering(answer)
      expect(await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)).toBe("rejected")
    }
    const { fetchImpl } = answering(() => live({ hostname: "ArtisanKatha.com" }))
    expect(await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)).toBe("passed")
  })

  it("takes Cloudflare's test secret at its word, which names no action and a host of its own", async () => {
    const { fetchImpl } = answering(testKeyAnswer)
    expect(await verifyTurnstile("XXXX.DUMMY.TOKEN.XXXX", CART, IP, TEST_SECRET, fetchImpl)).toBe(
      "passed"
    )
    // A live secret never accepts that answer.
    expect(await verifyTurnstile("XXXX.DUMMY.TOKEN.XXXX", CART, IP, LIVE, fetchImpl)).toBe(
      "rejected"
    )
    const { fetchImpl: failing } = answering(() =>
      json({ success: false, "error-codes": ["invalid-input-response"] })
    )
    expect(await verifyTurnstile("token-1", CART, IP, TEST_SECRET, failing)).toBe("rejected")
  })

  it("asks once more, under the same idempotency key, when Cloudflare cannot be reached, and takes its second answer", async () => {
    const answers = [() => Promise.reject(new TypeError("fetch failed")), () => live()]
    const { fetchImpl, calls } = answering(() => answers.shift()!())
    expect(await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)).toBe("passed")
    expect(calls).toHaveLength(2)
    expect(calls[1]!.body.idempotency_key).toBe(calls[0]!.body.idempotency_key)
  })

  it("asks only once about an answer Cloudflare gave", async () => {
    const { fetchImpl, calls } = answering(() =>
      json({ success: false, "error-codes": ["invalid-input-response"] })
    )
    expect(await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)).toBe("rejected")
    expect(calls).toHaveLength(1)
  })

  it("fails closed while Cloudflare cannot be reached or answers with nonsense", async () => {
    const answers = [
      () => Promise.reject(new TypeError("fetch failed")),
      () => json({ error: "bad gateway" }, 502),
      () => new Response("<html>", { status: 200 }),
      () => json(null),
      () => json([true]),
      () => json({ success: "yes" }),
      () => json({ success: true, hostname: 7, action: COD_TURNSTILE_ACTION }),
    ]
    for (const answer of answers) {
      const { fetchImpl, calls } = answering(answer)
      expect(await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)).toBe("unavailable")
      expect(calls).toHaveLength(2)
    }
  })

  it("gives up after two tries of five seconds each", async () => {
    jest.useFakeTimers()
    try {
      const fetchImpl = ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))
        })) as typeof fetch
      let settled = false
      const verdict = verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl).finally(() => {
        settled = true
      })
      await jest.advanceTimersByTimeAsync(5_000)
      expect(settled).toBe(false)
      await jest.advanceTimersByTimeAsync(5_000)
      expect(await verdict).toBe("unavailable")
    } finally {
      jest.useRealTimers()
    }
  })

  it("says when the secret itself is wrong, which is the store's fault, not the shopper's", async () => {
    for (const code of ["invalid-input-secret", "missing-input-secret"]) {
      const { fetchImpl } = answering(() => json({ success: false, "error-codes": [code] }))
      expect(await verifyTurnstile("token-1", CART, IP, LIVE, fetchImpl)).toBe("misconfigured")
    }
  })
})

describe("requireCodTurnstile", () => {
  const request = (provider: string, headers: Record<string, string> = {}, cart = CART) =>
    ({
      validatedBody: { provider },
      headers,
      params: { id: cart },
      scope: { resolve: () => console },
    }) as unknown as MedusaRequest<PaymentAttemptBody>

  async function run(req: MedusaRequest<PaymentAttemptBody>, fetchImpl: typeof fetch) {
    let passed: unknown = "not called"
    const next = ((error?: unknown) => {
      passed = error
    }) as MedusaNextFunction
    await requireCodTurnstile(fetchImpl)(req, {} as MedusaResponse, next)
    return passed
  }

  it("lets a prepaid start through without asking anyone", async () => {
    const { fetchImpl, calls } = answering(() => live())
    expect(await run(request("razorpay"), fetchImpl)).toBeUndefined()
    expect(calls).toEqual([])
  })

  // The middleware checks against the running config, whose secret is a
  // test secret or a development widget's live one, depending on the
  // machine's .env; an answer for the storefront's own host and the
  // placement's action passes under either.
  it("lets a placement through with a token Cloudflare vouches for", async () => {
    if (config.phase !== "run") throw new Error("the unit tier loads a run's config")
    const hostname = new URL(config.storefrontUrl).hostname
    const { fetchImpl, calls } = answering(() => live({ hostname }))
    const req = request("cod", { [TURNSTILE_TOKEN_HEADER]: "token-1" })
    expect(await run(req, fetchImpl)).toBeUndefined()
    expect(calls).toHaveLength(1)
  })

  it("asks about a token for the cart in the path, so the same token on another cart is asked afresh", async () => {
    const { fetchImpl, calls } = answering(() => json({ success: false, "error-codes": [] }))
    const token = { [TURNSTILE_TOKEN_HEADER]: "token-1" }
    await run(request("cod", token), fetchImpl)
    await run(request("cod", token), fetchImpl)
    await run(request("cod", token, OTHER_CART), fetchImpl)
    const keys = calls.map((call) => call.body["idempotency_key"])
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })

  it("refuses a placement without a token, or with one Cloudflare refuses or cannot check, with turnstile_failed", async () => {
    const refused: {
      headers: Record<string, string>
      answer: () => Promise<Response> | Response
    }[] = [
      { headers: {}, answer: () => live() },
      {
        headers: { [TURNSTILE_TOKEN_HEADER]: "token-1" },
        answer: () => json({ success: false, "error-codes": ["invalid-input-response"] }),
      },
      {
        headers: { [TURNSTILE_TOKEN_HEADER]: "token-1" },
        answer: () => Promise.reject(new TypeError("fetch failed")),
      },
    ]
    for (const { headers, answer } of refused) {
      const { fetchImpl } = answering(answer)
      expect(await run(request("cod", headers), fetchImpl)).toMatchObject({
        code: "turnstile_failed",
      })
    }
  })
})

// The store's own cases (ADR 0135): a development store without Cloudflare's keys checks nothing,
// and the tests' fake answers in Cloudflare's place.
describe("turnstileCheckFor", () => {
  it("checks nothing without a secret", () => {
    expect(turnstileCheckFor(undefined, "http://localhost:3000", COD_TURNSTILE_ACTION)).toBe(
      undefined
    )
  })

  it("checks a token for the form's action on the storefront's host, at Cloudflare or the fake", () => {
    const secretKey = "0x4AAAAAAAExampleSecretKey"
    expect(
      turnstileCheckFor(
        { secretKey, apiBaseUrl: undefined },
        "https://www.artisankatha.com",
        "register"
      )
    ).toEqual({ secret: secretKey, hostname: "www.artisankatha.com", action: "register" })
    expect(
      turnstileCheckFor(
        { secretKey, apiBaseUrl: "http://127.0.0.1:4010/cloudflare" },
        "http://localhost:3000",
        "register"
      )?.url
    ).toBe("http://127.0.0.1:4010/cloudflare/turnstile/v0/siteverify")
  })
})
