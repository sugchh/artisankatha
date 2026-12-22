import { execFile } from "node:child_process"
import { createHash, randomInt } from "node:crypto"
import http from "node:http"
import { join } from "node:path"
import { promisify } from "node:util"

import { expect, test, type APIRequestContext } from "@playwright/test"

// The edge's route and header matrix (ADR 0146), through Caddy with the
// production Caddyfile on the image check's hostnames (ADR 0162). Every storefront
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
// the header it sends is the edge's. The bucket is read in Redis, inside its
// container, since the production project publishes none of its ports, under the
// key `rl:<scope>:<sha256(subject)>`. The access log Caddy writes is read from
// its container's own log, as journald keeps it on the VPS, and so is
// the backend's, which writes no request line of its own (ADR 0146).

const STOREFRONT = "http://storefront.localhost:8080"
const API = "http://api.localhost:8080"
const ADMIN = "http://admin.localhost:8080"
const WWW = "http://www.localhost:8080"
const SAREE = "/products/yellow-floral-stripe-saree"

const execFileAsync = promisify(execFile)

// The store's containers, by the names Compose gives the one container of each
// service of the artisankatha-images project (deploy/compose.images.yml).
const CADDY_CONTAINER = "artisankatha-images-caddy-1"
const BACKEND_CONTAINER = "artisankatha-images-backend-1"
const STOREFRONT_CONTAINER = "artisankatha-images-storefront-1"
const REDIS_CONTAINER = "artisankatha-images-redis-1"

// An http site has no https to upgrade to, so the policy asks for no upgrade
// here (ADR 0105).
const CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://cdn.razorpay.com https://challenges.cloudflare.com https://static.cloudflareinsights.com; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: http://media.localhost:9000 https://*.razorpay.com; " +
  "font-src 'self'; " +
  "connect-src 'self' https://*.razorpay.com https://lumberjack.razorpay.com https://cloudflareinsights.com; " +
  "frame-src https://api.razorpay.com https://checkout.razorpay.com https://challenges.cloudflare.com; " +
  "form-action 'self' https://api.razorpay.com; " +
  "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"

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
    test(`${path} carries the exact policy and the security headers`, async ({ request }) => {
      const response = await request.get(`${STOREFRONT}${path}`)
      expect(response.status()).toBe(status)
      expect(response.headers()).toMatchObject(SECURITY_HEADERS)
    })
  }

  // The build's own static files are never a document, so they carry HSTS
  // and nosniff alone: the policy and the two headers a browser applies to a
  // document would be about a kilobyte on each first-view response.
  test("a static file carries HSTS and nosniff, and no document policy", async ({ request }) => {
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
    test(`${path} is never cached anywhere`, async ({ request }) => {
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
    test(`${new URL(origin).hostname} answers ${method} ${path} with 404`, async ({ request }) => {
      expect(await statusOf(request, probe)).toBe(404)
    })
  }

  test("each host still serves its own routes", async ({ request }) => {
    expect(await statusOf(request, [STOREFRONT, "GET", "/health"])).toBe(200)
    expect(await statusOf(request, [API, "GET", "/health"])).toBe(200)
    expect(await statusOf(request, [ADMIN, "GET", "/app"])).toBe(200)
  })

  // Caddy answers a request no site matches with an empty 200. The tunnel
  // routes only the public hosts, so only a request that reached Caddy some
  // other way names another host, and the edge answers it 404.
  test("any other host answers 404", async ({ request }) => {
    for (const path of ["/", "/health"]) {
      expect(await statusOf(request, ["http://elsewhere.localhost:8080", "GET", path])).toBe(404)
    }
  })

  test("www goes to the apex, permanently, keeping the path", async ({ request }) => {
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
    test(`${new URL(origin).hostname} refuses the raw path ${path} with 400`, async () => {
      expect(await rawStatusOf(origin, path)).toBe(400)
    })
  }

  test("the API and Admin hosts send their own security headers, and no host names its software", async ({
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

/** Whether Redis holds the key. redis-cli finds the run's password in its container's settings. */
async function redisHas(key: string): Promise<boolean> {
  const { stdout } = await execFileAsync("docker", [
    "exec",
    REDIS_CONTAINER,
    "redis-cli",
    "EXISTS",
    key,
  ])
  const reply = stdout.trim()
  if (!/^[01]$/.test(reply)) throw new Error(`Redis answered ${reply}`)
  return reply === "1"
}

test("forged client-IP headers never choose the rate-limit bucket; the edge's address does", async ({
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
      /^We deliver to 700029\./
    )
  } finally {
    await context.close()
  }

  expect(await redisHas(bucketKey(edge))).toBe(true)
  expect(await redisHas(bucketKey(forged.edgeIp))).toBe(false)
  expect(await redisHas(bucketKey(forged.clientIp))).toBe(false)
  expect(await redisHas(bucketKey(forged.forwardedFor))).toBe(false)
})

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

/** Caddy's log entries about one visitor address, of one of its logs, oldest first. */
async function entriesOf(log: string, address: string, since: number): Promise<AccessEntry[]> {
  return (await logOf(CADDY_CONTAINER, since))
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as AccessEntry)
    .filter((entry) => entry.logger?.startsWith(log) && entry.request.client_ip === address)
}

/** Caddy's access log entries for one visitor address, oldest first. */
const accessLogOf = (address: string, since: number) => entriesOf("http.log.access", address, since)

// The access log is JSON lines that keep the visitor's address,
// which the CERT-In Directions expect, and drop what can carry a shopper's
// words or a credential: every query string, in the request, its Referer and
// a redirect's Location; the token of an order link and of a password link,
// which the log writes as /order/[token] and /reset-password/[token]; and the courier
// webhook's x-api-key token, beside the cookies and authorisation headers
// Caddy redacts by default.
test("the access log keeps the edge's address and drops query strings and tokens", async ({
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

/** A setting the store's backend container runs with, from its compose values or its image. */
async function backendSetting(name: string): Promise<string> {
  const { stdout } = await execFileAsync("docker", [
    "inspect",
    "--format",
    "{{json .Config.Env}}",
    BACKEND_CONTAINER,
  ])
  const variable = (JSON.parse(stdout) as string[]).find((entry) => entry.startsWith(`${name}=`))
  return variable?.slice(`${name}=`.length) ?? ""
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
test("the backend's own log writes no request line, so an invite's request reaches only Caddy's log, without its token", async ({
  request,
}) => {
  const levels = await productionLogLevels()
  expect(levels).toEqual({ backend: "info", migrate: "info" })
  expect(await backendSetting("LOG_LEVEL")).toBe(levels.backend)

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
    headers: { ...headers, "x-api-key": await backendSetting("SHIPROCKET_WEBHOOK_TOKEN") },
    data: { awb },
  })
  expect(event.status()).toBe(200)

  await expect
    .poll(async () => (await accessLogOf(edge, since)).map((entry) => entry.request.uri))
    .toEqual(["/app/invite", "/admin/invites/accept", "/webhooks/courier-events"])
  expect(JSON.stringify(await accessLogOf(edge, since))).not.toContain(token)
  // The courier's status and the cause follow the AWB in the line.
  const refused = `courier_event_failed awb=${awb}`
  await expect
    .poll(async () => {
      const line = (await logOf(BACKEND_CONTAINER, since)).find((entry) => entry.includes(refused))
      return line && JSON.parse(line)
    })
    .toMatchObject({
      level: "error",
      message: expect.stringMatching(new RegExp(`^${refused}( |$)`)),
    })
  const backendLog = await logOf(BACKEND_CONTAINER, since)
  expect(backendLog.filter((line) => line.includes("token=") || line.includes(token))).toEqual([])
})

// A request that Caddy can't pass on, because an app is down, gets 502, and Caddy writes an error
// line about it beside the access log's: the whole request again, an order link's token (ADR 0145)
// in its address. Both go through the one filter (ADR 0146). The hooks stop the storefront and
// start it again, so it is healthy for the next case after a failure or a timeout too, and the
// config's one worker runs no other case meanwhile.
test.describe("while the storefront is stopped", () => {
  test.beforeAll(async () => {
    await execFileAsync("docker", ["stop", STOREFRONT_CONTAINER])
  })

  test.afterAll(async () => {
    await execFileAsync("docker", ["start", STOREFRONT_CONTAINER])
    const health = ["inspect", "--format", "{{.State.Health.Status}}", STOREFRONT_CONTAINER]
    await expect
      .poll(async () => (await execFileAsync("docker", health)).stdout.trim(), { timeout: 50_000 })
      .toBe("healthy")
  })

  test("an order link gets 502, and no line Caddy writes holds its token or its query", async ({
    request,
  }) => {
    const edge = freshAddress()
    const since = Math.floor(Date.now() / 1000) - 5
    const token = "eyJvcmRlciI6Im9yZGVyXzAyIn0.c2lnbmF0dXJlLXdoaWxlLXN0b3BwZWQ"
    const link = `${STOREFRONT}/order/${token}?step=words-of-the-link`

    const response = await request.get(link, {
      headers: { "CF-Connecting-IP": edge, Referer: link },
      maxRedirects: 0,
    })
    expect(response.status()).toBe(502)

    for (const log of ["http.log.access", "http.log.error"]) {
      await expect
        .poll(async () => (await entriesOf(log, edge, since)).map((entry) => entry.request.uri))
        .toEqual(["/order/[token]"])
    }
    const whole = await logOf(CADDY_CONTAINER, 0)
    expect(
      whole.filter((line) => line.includes(token) || line.includes("words-of-the-link"))
    ).toEqual([])
  })
})
