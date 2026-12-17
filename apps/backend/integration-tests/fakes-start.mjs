// Starts the fake services once, before Jest starts its workers (ADR 0127). A worker is a new
// process that inherits this one's settings, so each finds the fake SES at SES_API_BASE_URL, and
// the fake Cloudflare at TURNSTILE_API_BASE_URL (ADR 0135).
import { startFakes } from "../../../tests/fakes/server.mjs"

export default async function startTheFakes() {
  const server = await startFakes(0)
  globalThis.fakes = server
  const address = `http://127.0.0.1:${server.address().port}`
  process.env.SES_API_BASE_URL = `${address}/ses`
  process.env.TURNSTILE_API_BASE_URL = `${address}/cloudflare`
}
