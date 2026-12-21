import { execFileSync } from "node:child_process"
import http from "node:http"
import https from "node:https"
import net from "node:net"

// node deploy/live.mjs
// Reads the live store from outside, as a visitor's browser reaches it: through Cloudflare, the
// Tunnel and Caddy (ADR 0148). It says ok or FAIL for each rule, changes nothing on the store, and
// exits 1 if a rule fails. deploy.sh ends with it, the release's run on GitHub ends with it, and you
// may run it at any time.

const SHOP = "artisankatha.com"
const WWW = `www.${SHOP}`
const API = `api.${SHOP}`
const ADMIN = `admin.${SHOP}`
const MEDIA = `https://media.${SHOP}`
/** Cloudflare's script for the visitor count, 10,260 bytes on 21 December 2026, and the most it may be. */
const COUNT = "static.cloudflareinsights.com"
const COUNT_PATH = "/beacon.min.js"
const COUNT_MOST = 12 * 1024
const HSTS = "max-age=63072000; includeSubDomains; preload"
/** A photograph that isn't there: Cloudflare's resizer still says whether it would have resized it. */
const NO_PHOTOGRAPH = "no-such-photograph.webp"
/** The address lib/image-loader.ts writes for a photograph, at its smallest width. */
const resized = (origin) =>
  `/cdn-cgi/image/width=480,quality=75,format=auto/${origin}/${NO_PHOTOGRAPH}`

/**
 * One request, its path sent as written: fetch would tidy /app/../health into /health first.
 * `bytes` is the body's size as it was sent, zipped or not.
 * @returns {Promise<{status: number, headers: http.IncomingHttpHeaders, body: string, bytes: number}>}
 */
function ask(host, path, { method = "GET", headers = {}, body, plain = false } = {}) {
  return new Promise((resolve, reject) => {
    const request = (plain ? http : https).request(
      {
        host,
        path,
        method,
        headers: { "user-agent": "Mozilla/5.0 (compatible; artisankatha-live)", ...headers },
        signal: AbortSignal.timeout(15_000),
      },
      (answer) => {
        const parts = []
        answer.on("data", (part) => parts.push(part))
        answer.on("error", reject)
        answer.on("end", () => {
          const body = Buffer.concat(parts)
          resolve({
            status: answer.statusCode,
            headers: answer.headers,
            body: body.toString("utf8"),
            bytes: body.length,
          })
        })
      }
    )
    request.on("error", (problem) =>
      reject(problem.name === "AbortError" ? new Error("no whole answer in 15 seconds") : problem)
    )
    request.end(body)
  })
}

/** Stops a rule with what was read in place of what it wants. */
function want(read, wanted, what = "the status") {
  if (read !== wanted) throw new Error(`${what} is ${read ?? "missing"}, not ${wanted}`)
}
function wantHeaders(answer, wanted) {
  for (const [name, value] of Object.entries(wanted)) want(answer.headers[name], value, name)
}

/**
 * The server's address: SERVER_ADDRESS when it is given one, as the release's run on GitHub is, and
 * otherwise the address ssh reaches artisankatha at from your ~/.ssh/config, or undefined where
 * neither names one.
 */
function serverAddress() {
  if (process.env.SERVER_ADDRESS) return process.env.SERVER_ADDRESS
  try {
    const config = execFileSync("ssh", ["-G", "artisankatha"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    const [, address] = config.match(/^hostname (.+)$/m) ?? []
    return address === "artisankatha" ? undefined : address
  } catch {
    return undefined
  }
}

const opens = (host, port) =>
  new Promise((resolve) => {
    const socket = net.connect({ host, port, timeout: 4_000 })
    const end = (open) => {
      socket.destroy()
      resolve(open)
    }
    socket.on("connect", () => end(true))
    socket.on("error", () => end(false))
    socket.on("timeout", () => end(false))
  })

// Read once, for the two rules that look into it.
const home = ask(SHOP, "/")

/** @type {Record<string, Record<string, () => Promise<void>>>} */
const RULES = {
  "The shop": {
    "it answers its health check": async () => {
      const answer = await ask(SHOP, "/health")
      want(answer.status, 200)
      want(answer.body, '{"status":"ok"}', "the answer")
    },
    "the home page opens, with its security headers": async () => {
      const answer = await home
      want(answer.status, 200)
      wantHeaders(answer, {
        "strict-transport-security": HSTS,
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
      })
      const policy = answer.headers["content-security-policy"] ?? ""
      if (!policy.includes(` ${MEDIA} `)) throw new Error(`the policy doesn't let ${MEDIA} in`)
    },
    "http goes to https": async () => {
      const answer = await ask(SHOP, "/shop", { plain: true })
      want(answer.status, 301)
      want(answer.headers.location, `https://${SHOP}/shop`, "the address")
    },
    "www goes to the shop, with the path": async () => {
      const answer = await ask(WWW, "/shop?page=2")
      want(answer.status, 308)
      want(answer.headers.location, `https://${SHOP}/shop?page=2`, "the address")
    },
    "no cache keeps a shopper's bag": async () => {
      const answer = await ask(SHOP, "/bag")
      want(answer.status, 200)
      wantHeaders(answer, { "cache-control": "no-store" })
      const kept = answer.headers["cf-cache-status"]
      if (kept && !["DYNAMIC", "BYPASS"].includes(kept)) throw new Error(`Cloudflare says ${kept}`)
    },
    "the route that drops the catalogue's cache is closed": async () =>
      want((await ask(SHOP, "/api/revalidate", { method: "POST" })).status, 404),
    // The count's loader is on every page, and adds Cloudflare's script only where a page counts
    // (ADR 0151). Cloudflare can change its script at any time, so its weight is read here.
    "the visitor count is on the page, and its script is small": async () => {
      const { status, body } = await home
      want(status, 200)
      if (!new RegExp(`https://${COUNT}${COUNT_PATH}.*[0-9a-f]{32}`).test(body))
        throw new Error("the page has no visitor count")
      const script = await ask(COUNT, COUNT_PATH, { headers: { "accept-encoding": "gzip" } })
      want(script.status, 200, "Cloudflare's script")
      if (script.bytes > COUNT_MOST)
        throw new Error(`Cloudflare's script is ${script.bytes} bytes, over ${COUNT_MOST}`)
    },
    "Cloudflare adds nothing to a page": async () => {
      const { status, body } = await home
      want(status, 200)
      const added =
        body.match(/\/cdn-cgi\/(?!image\/)[\w/-]*/) ??
        body.match(/<script[^>]*(cloudflareinsights|rocket-loader)/)
      if (added) throw new Error(`the page holds ${added[0]}`)
    },
  },
  "The photographs": {
    "Cloudflare resizes the store's": async () => {
      const { status, body } = await ask(SHOP, "/shop")
      want(status, 200, "/shop")
      const [, first] = body.match(/src="(\/cdn-cgi\/image\/[^"]+)"/) ?? []
      const answer = await ask(SHOP, first ?? resized(MEDIA), {
        headers: { accept: "image/avif,image/webp" },
      })
      want(answer.status, first ? 200 : 404)
      if (!answer.headers["cf-resized"]) throw new Error("Cloudflare's resizer didn't answer")
    },
    "Cloudflare resizes no other site's": async () =>
      want((await ask(SHOP, resized("https://example.com"))).status, 403),
  },
  "The API": {
    "it answers its health check, with its security headers": async () => {
      const answer = await ask(API, "/health")
      want(answer.status, 200)
      wantHeaders(answer, {
        "strict-transport-security": HSTS,
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
      })
    },
    "Medusa's own routes are closed": async () => {
      for (const path of ["/store/products", "/admin/products", "/auth/session", "/health?x=1"])
        want((await ask(API, path)).status, 404, path)
    },
    "a path that climbs is refused": async () =>
      want((await ask(API, "/store/../health")).status, 400),
    // The backend refuses a body that isn't JSON before any route reads it, so nothing is recorded.
    "a webhook reaches the backend": async () => {
      for (const path of ["/hooks/payment/razorpay_razorpay", "/webhooks/courier-events"]) {
        const headers = { "content-type": "application/json" }
        want((await ask(API, path, { method: "POST", headers, body: "{" })).status, 400, path)
      }
    },
  },
  Admin: {
    "Cloudflare Access asks who you are, at every path": async () => {
      for (const path of ["/app", "/admin/products", "/health"]) {
        const answer = await ask(ADMIN, path)
        want(answer.status, 302, path)
        const to = new URL(answer.headers.location).hostname
        if (!to.endsWith(".cloudflareaccess.com")) throw new Error(`${path} goes to ${to}`)
      }
    },
  },
}

const address = serverAddress()
if (address) {
  RULES["The server"] = {
    "it opens no web port of its own": async () => {
      const ports = [80, 443, 8080]
      const open = await Promise.all(ports.map((port) => opens(address, port)))
      const found = ports.filter((_, at) => open[at])
      if (found.length > 0) throw new Error(`port ${found.join(" and ")} is open`)
    },
  }
}

// Every rule starts at once, and they are read out in order.
const asked = Object.entries(RULES).map(([part, rules]) => ({
  part,
  answers: Object.entries(rules).map(([says, rule]) => ({
    says,
    reading: rule().then(
      () => undefined,
      ({ message }) => message
    ),
  })),
}))
let failed = 0
for (const { part, answers } of asked) {
  console.log(part)
  for (const { says, reading } of answers) {
    const problem = await reading
    if (problem) failed += 1
    console.log(problem ? `FAIL  ${says}: ${problem}` : `ok    ${says}`)
  }
}
if (!address) {
  console.log(
    "The server's ports weren't tried: SERVER_ADDRESS is unset, and ~/.ssh/config has no artisankatha"
  )
}
if (failed > 0) {
  console.log(`${failed} failed`)
  process.exitCode = 1
} else {
  console.log("All good")
}
