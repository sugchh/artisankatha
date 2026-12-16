// Starts the fake services once, before Jest starts its workers (ADR 0127). A worker is a new
// process that inherits this one's settings, so each finds the fake SES at SES_API_BASE_URL.
import { startFakes } from "../../../tests/fakes/server.mjs"

export default async function startTheFakes() {
  const server = await startFakes(0)
  globalThis.fakes = server
  process.env.SES_API_BASE_URL = `http://127.0.0.1:${server.address().port}/ses`
}
