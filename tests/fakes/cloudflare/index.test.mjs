// npm run test:scripts: holds the siteverify stand-in (ADR-345) to the
// answers Cloudflare's live endpoint gave on 2026-11-01 for the bodies the
// backend's client sends (apps/backend/src/lib/turnstile.ts): the
// always-passing and always-failing test secrets, a secret Cloudflare does
// not know, a body missing its token or its secret, and a request that is not
// a POST. Runs under node:test, with no dependency.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, before, test } from "node:test"

import { cloudflare } from "./index.mjs"

const TOKEN = "XXXX.DUMMY.TOKEN.XXXX"
const PASSING_SECRET = "1x0000000000000000000000000000000AA"
const FAILING_SECRET = "2x0000000000000000000000000000000AA"

let base
const server = createServer((request, response) =>
  cloudflare(request, response, new URL(`/cloudflare${request.url}`, "https://fakes"))
)
before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const siteverify = (init) => fetch(`${base}/turnstile/v0/siteverify`, init)
const post = (body) =>
  siteverify({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

test("the always-passing test secret vouches for the token as Cloudflare's own test host", async () => {
  const response = await post({
    secret: PASSING_SECRET,
    response: TOKEN,
    idempotency_key: "6ba7b811-9dad-51d1-80b4-00c04fd430c8",
    remoteip: "203.0.113.7",
  })
  assert.equal(response.status, 200)
  const { challenge_ts: solvedAt, ...answer } = await response.json()
  assert.equal(Number.isNaN(Date.parse(solvedAt)), false)
  assert.deepEqual(answer, {
    "error-codes": [],
    hostname: "example.com",
    metadata: { result_with_testing_key: true },
    success: true,
  })
})

test("the always-failing test secret refuses the token", async () => {
  const response = await post({ secret: FAILING_SECRET, response: TOKEN })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    "error-codes": ["invalid-input-response"],
    success: false,
    messages: [],
    metadata: { result_with_testing_key: true },
  })
})

test("a secret that is no test secret is refused, since the stand-in vouches for no real widget", async () => {
  const response = await post({ secret: "0x4AAAAAAAnotarealsecretatall000", response: TOKEN })
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), {
    "error-codes": ["invalid-input-secret"],
    success: false,
    messages: [],
  })
})

test("a body without its token or its secret names what is missing", async () => {
  const noToken = await post({ secret: PASSING_SECRET })
  assert.equal(noToken.status, 200)
  assert.deepEqual(await noToken.json(), {
    "error-codes": ["missing-input-response"],
    success: false,
    messages: [],
  })
  const noSecret = await post({ response: TOKEN })
  assert.equal(noSecret.status, 400)
  assert.deepEqual(await noSecret.json(), {
    "error-codes": ["missing-input-secret"],
    success: false,
    messages: [],
  })
})

test("anything but a POST is refused as Cloudflare refuses it", async () => {
  const response = await siteverify()
  assert.equal(response.status, 405)
  assert.deepEqual(await response.json(), {
    "error-codes": ["bad-request"],
    success: false,
    messages: ["This API expects POST requests."],
  })
})
