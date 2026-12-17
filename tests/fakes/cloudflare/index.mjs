// The Turnstile siteverify stand-in (the old store's, ADR 0118), mounted under /cloudflare by
// server.mjs: POST /cloudflare/turnstile/v0/siteverify plays challenges.cloudflare.com's
// /turnstile/v0/siteverify. The backend's tests and the browser tests' backend reach it through
// TURNSTILE_API_BASE_URL (ADR 0135), so no test waits on the internet. It answers as Cloudflare's
// live endpoint answered on 2026-11-01: Cloudflare's always-passing test secret vouches for any
// token as Cloudflare's own test host with no action, and the always-failing one refuses it. Any
// other secret is refused as unknown, since the stand-in vouches for no real widget.

const PASSING_SECRET = "1x0000000000000000000000000000000AA"
const FAILING_SECRET = "2x0000000000000000000000000000000AA"
const TESTING = { metadata: { result_with_testing_key: true } }

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(body))
}

const refusal = (response, status, code, extra = {}) =>
  json(response, status, { "error-codes": [code], success: false, messages: [], ...extra })

async function bodyOf(request) {
  let body = ""
  for await (const chunk of request) body += chunk
  try {
    return JSON.parse(body) ?? {}
  } catch {
    return {}
  }
}

export async function cloudflare(request, response, url) {
  if (url.pathname !== "/cloudflare/turnstile/v0/siteverify") {
    json(response, 404, { error: "no fake answers this path yet" })
    return
  }
  if (request.method !== "POST") {
    refusal(response, 405, "bad-request", { messages: ["This API expects POST requests."] })
    return
  }
  const { secret, response: token } = await bodyOf(request)
  if (!secret) return refusal(response, 400, "missing-input-secret")
  if (!token) return refusal(response, 200, "missing-input-response")
  if (secret === FAILING_SECRET) return refusal(response, 200, "invalid-input-response", TESTING)
  if (secret !== PASSING_SECRET) return refusal(response, 400, "invalid-input-secret")
  json(response, 200, {
    challenge_ts: new Date().toISOString(),
    "error-codes": [],
    hostname: "example.com",
    success: true,
    ...TESTING,
  })
}
