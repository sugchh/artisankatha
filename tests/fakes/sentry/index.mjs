// A fake Sentry for the browser tests (ADR 0150), mounted under /sentry by server.mjs. Each app of
// the tests' stack gets a DSN here, project 1 for the backend and 2 for the storefront, so no test
// sends an error to Sentry. It takes what the SDK posts, an envelope: a line about the whole, then
// for each item a line that says what it is and a line that holds it. It keeps each error, and
// GET /sentry/events?project=<n> lists them, oldest first, as Sentry would have received them.
import { gunzipSync } from "node:zlib"

const ENVELOPE = /^\/sentry\/api\/(\d+)\/envelope\/$/

/** Every error taken since the server started, oldest first. */
const events = []

async function bodyOf(request) {
  const parts = []
  for await (const part of request) parts.push(part)
  const body = Buffer.concat(parts)
  // The SDK zips an envelope of more than 32 KB.
  return (request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString("utf8")
}

/** The errors in an envelope: the items whose own line says `event`. */
function errorsIn(envelope) {
  const [, ...items] = envelope.split("\n").filter(Boolean)
  return items.flatMap((line, at) =>
    at % 2 === 0 && JSON.parse(line).type === "event" ? [JSON.parse(items[at + 1])] : []
  )
}

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(body))
}

export async function sentry(request, response, url) {
  const [, project] = ENVELOPE.exec(url.pathname) ?? []
  if (request.method === "POST" && project) {
    // Sentry refuses a post with no key, which the SDK sends in the address.
    if (!url.searchParams.get("sentry_key")) return json(response, 403, { detail: "no key" })
    for (const event of errorsIn(await bodyOf(request))) events.push({ project, event })
    return json(response, 200, {})
  }
  if (request.method === "GET" && url.pathname === "/sentry/events") {
    const asked = url.searchParams.get("project")
    const kept = events.filter(({ project }) => project === asked)
    return json(
      response,
      200,
      kept.map(({ event }) => event)
    )
  }
  return json(response, 404, { detail: "the fake Sentry has no such address" })
}
