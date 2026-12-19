import { execFile } from "node:child_process"
import { createHash, randomInt } from "node:crypto"
import http from "node:http"
import net from "node:net"
import { join } from "node:path"
import { promisify } from "node:util"

import { expect, test, type APIRequestContext } from "@playwright/test"

import { COURIER_WEBHOOK_TOKEN } from "./stack/addresses"

// The edge's route and header matrix (ADR 0146), through Caddy
// with the production Caddyfile on the CI hostnames. Every storefront
// response that can be a document carries the exact policy, written out
// here rather than read from the storefront's source, and the four security
// headers; the build's static files carry two of them. The private
// revalidation route and every backend-only path answer 404 on each public
// host, beside the one route each host does serve. And the shopper's address
// the backend counts is the one the edge resolved: forged copies of
// X-AK-Edge-IP, x-ak-client-ip and X-Forwarded-For never choose the
// rate-limit bucket. On the VPS the tunnel's peer is cloudflared and
// CF-Connecting-IP is Cloudflare's own header, written over whatever a
// visitor sent; in this stack the runner stands where cloudflared stands, so
// the header it sends is the edge's. The bucket is read in Redis,
// on the stack's loopback port, under the key
// `rl:<scope>:<sha256(subject)>`. The access log Caddy writes is read from
// its container's own log, as journald keeps it on the VPS, and so is
// the backend's, which writes no request line of its own (ADR 0146).

const STOREFRONT = "http://storefront.localhost:8080"
const API = "http://api.localhost:8080"
const ADMIN = "http://admin.localhost:8080"
const WWW = "http://www.localhost:8080"
const SAREE = "/products/yellow-floral-stripe-saree"

const CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://cdn.razorpay.com https://challenges.cloudflare.com https://static.cloudflareinsights.com; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: http://media.localhost:9000 https://*.razorpay.com; " +
  "font-src 'self'; " +
  "connect-src 'self' https://*.razorpay.com https://lumberjack.razorpay.com https://cloudflareinsights.com; " +
  "frame-src https://api.razorpay.com https://checkout.razorpay.com https://challenges.cloudflare.com; " +
  "form-action 'self' https://api.razorpay.com; " +
  "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests"

const SECURITY_HEADERS = {
  "content-security-policy": CSP,
  "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), browsing-topics=()",
}

test.describe("every storefront response", () => {
  for (const [path, status] of [
    ["/", 200],
    ["/shop", 200],
    [SAREE, 200],
    ["/sitemap.xml", 200],
    ["/robots.txt", 200],
    ["/health", 200],
    ["/no-such-page", 404],
  ] as const) {
    test.skip(`slice 81: ${path} carries the exact policy and the security headers`, async ({
      request,
    }) => {
      const response = await request.get(`${STOREFRONT}${path}`)
      expect(response.status()).toBe(status)
      expect(response.headers()).toMatchObject(SECURITY_HEADERS)
    })
  }

  // The build's own static files are never a document, so they carry HSTS
  // and nosniff alone: the policy and the two headers a browser applies to a
  // document would be about a kilobyte on each first-view response.
  test.skip("slice 81: a static file carries HSTS and nosniff, and no document policy", async ({
    request,
  }) => {
    const home = await (await request.get(`${STOREFRONT}/`)).text()
    const script = home.match(/\/_next\/static\/chunks\/[^"]+\.js/)?.[0]
    expect(script).toBeDefined()
    const response = await request.get(`${STOREFRONT}${script}`)
    expect(response.status()).toBe(200)
    const headers = response.headers()
    expect(headers).toMatchObject({
      "strict-transport-security": SECURITY_HEADERS["strict-transport-security"],
      "x-content-type-options": SECURITY_HEADERS["x-content-type-options"],
    })
    for (const name of ["content-security-policy", "referrer-policy", "permissions-policy"]) {
      expect(headers[name]).toBeUndefined()
    }
  })

  // The personal and operational paths are never cached anywhere, whatever
  // the storefront answers.
  for (const path of ["/health", "/bag", "/checkout", "/order/view", "/api/health"]) {
    test.skip(`slice 81: ${path} is never cached anywhere`, async ({ request }) => {
      const response = await request.get(`${STOREFRONT}${path}`)
      expect(response.headers()["cache-control"]).toBe("no-store")
    })
  }
})

/** One request of the matrix: a public host's origin, a method and a path. */
type Probe = readonly [origin: string, method: "GET" | "POST", path: string]

/** The status a host answers a probe with, redirects left unfollowed. */
async function statusOf(
  request: APIRequestContext,
  [origin, method, path]: Probe
): Promise<number> {
  const response = await request.fetch(`${origin}${path}`, {
    method,
    maxRedirects: 0,
    ...(method === "POST" ? { data: { tags: ["catalog"] } } : {}),
  })
  return response.status()
}

test.describe("the public hosts", () => {
  const notFound: readonly Probe[] = [
    [STOREFRONT, "POST", "/api/revalidate"],
    [STOREFRONT, "GET", "/api/revalidate"],
    [STOREFRONT, "POST", "/api/revalidate/catalog"],
    [STOREFRONT, "GET", "/store/catalog"],
    [API, "GET", "/store/catalog"],
    [API, "GET", "/store/products"],
    [API, "GET", "/store/product-categories"],
    [API, "POST", "/store/carts"],
    [API, "POST", "/auth/customer/emailpass"],
    [API, "GET", "/admin/products"],
    [API, "GET", "/app"],
    [API, "POST", "/api/revalidate"],
    [API, "POST", "/hooks/payment/stripe_stripe"],
    [ADMIN, "GET", "/store/catalog"],
    [ADMIN, "POST", "/store/carts"],
    [ADMIN, "POST", "/api/revalidate"],
    [ADMIN, "GET", "/health"],
    [ADMIN, "POST", "/auth/customer/emailpass"],
  ]

  for (const probe of notFound) {
    const [origin, method, path] = probe
    test.skip(`slice 81: ${new URL(origin).hostname} answers ${method} ${path} with 404`, async ({
      request,
    }) => {
      expect(await statusOf(request, probe)).toBe(404)
    })
  }

  test.skip("slice 81: each host still serves its own routes", async ({ request }) => {
    expect(await statusOf(request, [STOREFRONT, "GET", "/health"])).toBe(200)
    expect(await statusOf(request, [API, "GET", "/health"])).toBe(200)
    expect(await statusOf(request, [ADMIN, "GET", "/app"])).toBe(200)
  })

  // Caddy answers a request no site matches with an empty 200. The tunnel
  // routes only the public hosts, so only a request that reached Caddy some
  // other way names another host, and the edge answers it 404.
  test.skip("slice 81: any other host answers 404", async ({ request }) => {
    for (const path of ["/", "/health"]) {
      expect(await statusOf(request, ["http://elsewhere.localhost:8080", "GET", path])).toBe(404)
    }
  })

  test.skip("slice 81: www goes to the apex, permanently, keeping the path", async ({
    request,
  }) => {
    const response = await request.get(`${WWW}${SAREE}?variant=v1`, { maxRedirects: 0 })
    expect(response.status()).toBe(308)
    expect(response.headers().location).toBe(`${STOREFRONT}${SAREE}?variant=v1`)
  })

  // Caddy matches a path cleaned but proxies it as it came, so a dot segment
  // or an empty one would pass one host's rule and reach another route: the
  // edge refuses them before any route. Playwright cleans a path
  // before sending it, so these go out through node:http as written.
  for (const [origin, path] of [
    [API, "/app/../health"],
    [API, "/store/../health"],
    [API, "/admin/../health"],
    [API, "//health"],
    [API, "/./health"],
    [ADMIN, "/store/../admin/users/me"],
    [ADMIN, "/app/./"],
    [STOREFRONT, "/x/../api/revalidate"],
    [STOREFRONT, "/shop/../shop"],
  ] as const) {
    test.skip(`slice 81: ${new URL(origin).hostname} refuses the raw path ${path} with 400`, async () => {
      expect(await rawStatusOf(origin, path)).toBe(400)
    })
  }

  test.skip("slice 81: the API and Admin hosts send their own security headers, and no host names its software", async ({
    request,
  }) => {
    for (const url of [`${API}/health`, `${ADMIN}/app`]) {
      expect((await request.get(url)).headers()).toMatchObject({
        "strict-transport-security": SECURITY_HEADERS["strict-transport-security"],
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
      })
    }
    for (const url of [`${API}/health`, `${ADMIN}/app`, `${STOREFRONT}/`]) {
      const headers = (await request.get(url)).headers()
      expect(headers["via"]).toBeUndefined()
      expect(headers["x-powered-by"]).toBeUndefined()
    }
  })
})

/** The status a host answers a GET whose path goes out exactly as written. */
function rawStatusOf(origin: string, path: string): Promise<number> {
  const { host, port } = new URL(origin)
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: Number(port), path, headers: { host } }, (response) => {
        response.resume()
        resolve(response.statusCode ?? 0)
      })
      .on("error", reject)
  })
}

// An address from the benchmarking range (RFC 2544), fresh for each
// run, so a run never meets a bucket an earlier run left open.
function freshAddress(): string {
  return `198.${18 + randomInt(2)}.${randomInt(256)}.${randomInt(1, 255)}`
}

function bucketKey(address: string): string {
  return `rl:pincode_lookup:ip:${createHash("sha256").update(address).digest("hex")}`
}

/** Whether Redis holds the key: one EXISTS in the protocol's own words, so the tier needs no client library. */
function redisHas(key: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(6379, "127.0.0.1")
    let reply = ""
    socket.setEncoding("utf8")
    socket.setTimeout(5_000, () => socket.destroy(new Error("Redis did not answer")))
    socket.on("connect", () => {
      socket.write(`*2\r\n$6\r\nEXISTS\r\n$${Buffer.byteLength(key)}\r\n${key}\r\n`)
    })
    socket.on("data", (chunk) => {
      reply += chunk
      if (!reply.endsWith("\r\n")) return
      socket.end()
      if (reply.startsWith(":")) resolve(reply === ":1\r\n")
      else reject(new Error(`Redis answered ${reply.trim()}`))
    })
    socket.on("error", reject)
  })
}

test.skip("slice 81: forged client-IP headers never choose the rate-limit bucket; the edge's address does", async ({
  browser,
}) => {
  const edge = freshAddress()
  const forged = { edgeIp: freshAddress(), clientIp: freshAddress(), forwardedFor: freshAddress() }
  expect(new Set([edge, ...Object.values(forged)]).size).toBe(4)

  const context = await browser.newContext({
    baseURL: STOREFRONT,
    extraHTTPHeaders: {
      "CF-Connecting-IP": edge,
      "X-AK-Edge-IP": forged.edgeIp,
      "x-ak-client-ip": forged.clientIp,
      "X-Forwarded-For": forged.forwardedFor,
    },
  })
  try {
    const page = await context.newPage()
    await page.goto(SAREE)
    const main = page.getByRole("main")
    await main.getByLabel("PIN code").fill("700029")
    await main.getByRole("button", { name: "Check" }).click()
    await expect(main.locator("form:has([name='pincode']) [role='status']")).toHaveText(
      /^Reaches 700029 by .+\./
    )
  } finally {
    await context.close()
  }

  expect(await redisHas(bucketKey(edge))).toBe(true)
  expect(await redisHas(bucketKey(forged.edgeIp))).toBe(false)
  expect(await redisHas(bucketKey(forged.clientIp))).toBe(false)
  expect(await redisHas(bucketKey(forged.forwardedFor))).toBe(false)
})

const execFileAsync = promisify(execFile)

// The stack's Caddy and backend containers, by the names Compose gives the
// one caddy and one backend service of the artisankatha-ci project
// (deploy/compose.ci.yml).
const CADDY_CONTAINER = "artisankatha-ci-caddy-1"
const BACKEND_CONTAINER = "artisankatha-ci-backend-1"

/** A container's log lines since a moment, in seconds, its standard output and error together. */
async function logOf(container: string, since: number): Promise<string[]> {
  const { stdout, stderr } = await execFileAsync("docker", [
    "logs",
    "--since",
    String(since),
    container,
  ])
  return `${stdout}\n${stderr}`.split("\n")
}

/** One line of Caddy's access log, in the fields the edge promises. */
type AccessEntry = {
  logger: string
  // A header the log redacts reads "REDACTED" in place of its values.
  request: { client_ip: string; uri: string; headers: Record<string, string[] | string> }
  resp_headers: Record<string, string[]>
}

/** Caddy's access log entries for one visitor address, oldest first. */
async function accessLogOf(address: string, since: number): Promise<AccessEntry[]> {
  return (await logOf(CADDY_CONTAINER, since))
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as AccessEntry)
    .filter(
      (entry) => entry.logger?.startsWith("http.log.access") && entry.request.client_ip === address
    )
}

// The access log is JSON lines that keep the visitor's address,
// which the CERT-In Directions expect, and drop what can carry a shopper's
// words or a credential: every query string, in the request, its Referer and
// a redirect's Location; the token of an order link and of a password link,
// which the log writes as /order/[token] and /reset-password/[token]; and the courier
// webhook's x-api-key token, beside the cookies and authorisation headers
// Caddy redacts by default.
test.skip("slice 81: the access log keeps the edge's address and drops query strings and tokens", async ({
  request,
}) => {
  const edge = freshAddress()
  const since = Math.floor(Date.now() / 1000) - 5
  const token = "eyJvcmRlciI6Im9yZGVyXzAxIn0.c2lnbmF0dXJlLW9mLXRoZS1saW5r"
  const resetToken = "eyJhbGciOiJIUzI1NiJ9.eyJwdXJwb3NlIjoicmVzZXQifQ.cmVzZXQtc2lnbmF0dXJl"
  const headers = { "CF-Connecting-IP": edge, Referer: `${STOREFRONT}/search?q=private-words` }

  await request.get(`${STOREFRONT}/shop?q=private-words`, { headers })
  await request.get(`${STOREFRONT}/order/${token}?step=private-words`, { headers, maxRedirects: 0 })
  await request.get(`${STOREFRONT}/reset-password/${resetToken}`, { headers, maxRedirects: 0 })
  await request.get(`${WWW}${SAREE}?q=private-words`, { headers, maxRedirects: 0 })
  await request.post(`${API}/webhooks/courier-events`, {
    headers: { ...headers, "x-api-key": "courier-token-private-words" },
    data: {},
  })

  await expect
    .poll(async () => (await accessLogOf(edge, since)).map((entry) => entry.request.uri))
    .toEqual([
      "/shop",
      "/order/[token]",
      "/reset-password/[token]",
      SAREE,
      "/webhooks/courier-events",
    ])
  const entries = await accessLogOf(edge, since)
  for (const entry of entries) {
    expect(entry.request.headers.Referer).toEqual([`${STOREFRONT}/search`])
    expect(JSON.stringify(entry)).not.toContain("private-words")
    expect(JSON.stringify(entry)).not.toContain(token)
    expect(JSON.stringify(entry)).not.toContain(resetToken)
  }
  expect(entries[3]?.resp_headers.Location).toEqual([`${STOREFRONT}${SAREE}`])
  expect(entries[4]?.request.headers["X-Api-Key"]).toEqual("REDACTED")
})

// The production project the VPS runs (ADR 0146).
const PRODUCTION_COMPOSE = join(__dirname, "../../deploy/compose.prod.yml")

/** The LOG_LEVEL the production compose file gives the backend and its migrate one-shot, a profile `up` never starts. */
async function productionLogLevels() {
  const { stdout } = await execFileAsync("docker", [
    "compose",
    "--file",
    PRODUCTION_COMPOSE,
    "--profile",
    "migrate",
    "config",
    "--no-interpolate",
    "--format",
    "json",
  ])
  const { services } = JSON.parse(stdout) as {
    services: Record<string, { environment?: Record<string, string | null> }>
  }
  return {
    backend: services.backend?.environment?.LOG_LEVEL,
    migrate: services.migrate?.environment?.LOG_LEVEL,
  }
}

/** The LOG_LEVEL the stack's backend container runs with, from its compose values or its image. */
async function stackLogLevel() {
  const { stdout } = await execFileAsync("docker", [
    "inspect",
    "--format",
    "{{json .Config.Env}}",
    BACKEND_CONTAINER,
  ])
  const variable = (JSON.parse(stdout) as string[]).find((entry) => entry.startsWith("LOG_LEVEL="))
  return variable?.slice("LOG_LEVEL=".length)
}

// Medusa's own request log writes each request the backend serves as a JSON
// line with its whole address and Referer, query strings included, whenever
// its level lets "http" through, as Medusa's default does: an Admin invite's
// token, and the invited address in it, would sit in journald for 180 days.
// The production compose file runs the backend and its migrate
// one-shot at "info", where Medusa writes none, and Caddy's access log is
// the one access log (ADR 0146); the stack runs the same image at the same
// level. A courier event that names an AWB and no status is refused and
// logged as an error, so its line shows that the backend's log
// was read after the requests and that errors still reach it, and so do
// warnings, which rank between errors and "info".
test.skip("slice 81: the backend's own log writes no request line, so an invite's request reaches only Caddy's log, without its token", async ({
  request,
}) => {
  const levels = await productionLogLevels()
  expect(levels).toEqual({ backend: "info", migrate: "info" })
  expect(await stackLogLevel()).toBe(levels.backend)

  const edge = freshAddress()
  const since = Math.floor(Date.now() / 1000) - 5
  const token = "eyJlbWFpbCI6Im93bmVyQGV4YW1wbGUuY29tIn0.c2lnbmF0dXJlLW9mLXRoZS1pbnZpdGU"
  const invite = `${ADMIN}/app/invite?token=${token}`
  const awb = `AK${randomInt(10 ** 12)}`

  const headers = { "CF-Connecting-IP": edge }

  // The dashboard's invite page, then its accept call with the page as the
  // Referer, which the backend refuses without the invited user's session.
  expect((await request.get(invite, { headers })).status()).toBe(200)
  const accept = await request.post(`${ADMIN}/admin/invites/accept?token=${token}`, {
    headers: { ...headers, Referer: invite },
    data: {},
  })
  expect(accept.status()).toBe(401)
  const event = await request.post(`${API}/webhooks/courier-events`, {
    headers: { ...headers, "x-api-key": COURIER_WEBHOOK_TOKEN },
    data: { awb },
  })
  expect(event.status()).toBe(200)

  await expect
    .poll(async () => (await accessLogOf(edge, since)).map((entry) => entry.request.uri))
    .toEqual(["/app/invite", "/admin/invites/accept", "/webhooks/courier-events"])
  expect(JSON.stringify(await accessLogOf(edge, since))).not.toContain(token)
  const refused = `courier_event_failed awb=${awb}`
  await expect
    .poll(async () => {
      const line = (await logOf(BACKEND_CONTAINER, since)).find((entry) => entry.includes(refused))
      return line && JSON.parse(line)
    })
    .toMatchObject({ level: "error", message: refused })
  const backendLog = await logOf(BACKEND_CONTAINER, since)
  expect(backendLog.filter((line) => line.includes("token=") || line.includes(token))).toEqual([])
})
