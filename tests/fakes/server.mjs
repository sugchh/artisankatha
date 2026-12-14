// The fake services that the automated tests talk to in place of Razorpay, Shiprocket, Google's
// sign-in and Cloudflare's Turnstile check (ADR 0118). Playwright starts it before the backend
// (tests/e2e/playwright.config.ts). Each fake answers under its own first path segment:
// /razorpay, /shiprocket, /google and /cloudflare.
import { createServer } from "node:http"

import { cloudflare } from "./cloudflare/index.mjs"
import { google } from "./google/index.mjs"
import { razorpay } from "./razorpay/index.mjs"
import { shiprocket } from "./shiprocket/index.mjs"

const FAKES = new Map(Object.entries({ razorpay, shiprocket, google, cloudflare }))

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(body))
}

async function answer(request, response) {
  const url = new URL(request.url, "http://fakes")
  if (url.pathname === "/health") return json(response, 200, { status: "ok" })
  const fake = FAKES.get(url.pathname.split("/")[1])
  if (!fake) return json(response, 404, { error: "no fake answers this path" })
  try {
    await fake(request, response, url)
  } catch (error) {
    // A fake's own bug fails its one request, and the server stays up for every other test.
    console.error(error)
    if (response.headersSent) response.end()
    else json(response, 500, { error: "the fake failed: read the fakes' log" })
  }
}

/** Starts the fakes on 127.0.0.1, out of reach of other machines. */
export function startFakes(port) {
  const server = createServer(answer)
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
}

// Run as a script, as Playwright runs it (playwright.config.ts gives PORT).
if (import.meta.main) {
  const server = await startFakes(Number(process.env.PORT))
  console.log(`fakes listening on ${server.address().port}`)
}
