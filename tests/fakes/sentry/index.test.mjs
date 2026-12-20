// npm test: the fake Sentry (ADR 0150). It keeps the errors of an envelope as Sentry's SDK writes
// one, plain or zipped, apart for each project, and nothing else an envelope may carry. Runs under
// node:test, with no dependency.
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { gzipSync } from "node:zlib"

import { startFakes } from "../server.mjs"

let server
let base
before(async () => {
  server = await startFakes(0)
  base = `http://127.0.0.1:${server.address().port}/sentry`
})
after(() => server.close())

const envelope = (...items) =>
  [{ sent_at: "2026-12-21T04:30:00.000Z" }, ...items.flat()]
    .map((line) => JSON.stringify(line))
    .join("\n")
const error = (message) => [{ type: "event" }, { message }]
const post = (project, body, { key = "?sentry_key=public", headers = {} } = {}) =>
  fetch(`${base}/api/${project}/envelope/${key}`, { method: "POST", headers, body })
const kept = async (project) =>
  (await (await fetch(`${base}/events?project=${project}`)).json()).map(({ message }) => message)

test("keeps each project's errors, oldest first, and nothing else an envelope carries", async () => {
  assert.equal((await post(1, envelope(error("first"), [{ type: "session" }, {}]))).status, 200)
  await post(1, envelope(error("second")))
  await post(2, envelope(error("the other app's")))

  assert.deepEqual(await kept(1), ["first", "second"])
  assert.deepEqual(await kept(2), ["the other app's"])
})

test("reads a zipped envelope", async () => {
  const headers = { "content-encoding": "gzip" }
  await post(3, gzipSync(envelope(error("zipped"))), { headers })

  assert.deepEqual(await kept(3), ["zipped"])
})

test("refuses a post with no key, as Sentry does", async () => {
  assert.equal((await post(4, envelope(error("no key")), { key: "" })).status, 403)
  assert.deepEqual(await kept(4), [])
})
