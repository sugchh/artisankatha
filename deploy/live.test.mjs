import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"

// The live check (ADR 0153), run as you run it on your Mac and as the release's run does on GitHub:
// node deploy/live.mjs. No request leaves this machine. A file Node loads first answers every web
// request as a site that isn't there, and writes down each of the server's ports the check tries,
// none of them open. ssh only says what your ~/.ssh/config would. So a case sees what the operator
// would: whether the server's ports were tried, and at which address.

const LIVE = path.join(import.meta.dirname, "live.mjs")
// Addresses kept for documentation (RFC 5737), which no server has.
const GIVEN = "203.0.113.7"
const CONFIGURED = "198.51.100.4"

const NOWHERE = `import { EventEmitter } from "node:events"
import { appendFileSync } from "node:fs"
import http from "node:http"
import https from "node:https"
import net from "node:net"

const nowhere = () => {
  const request = new EventEmitter()
  request.end = () => process.nextTick(() => request.emit("error", new Error("no site in a test")))
  return request
}
http.request = nowhere
https.request = nowhere
net.connect = ({ host, port }) => {
  appendFileSync(process.env.TRIED, \`\${host} \${port}\\n\`)
  const socket = new EventEmitter()
  socket.destroy = () => {}
  process.nextTick(() => socket.emit("error", new Error("closed")))
  return socket
}
`

/**
 * node deploy/live.mjs with the environment given, and an ssh whose -G gives `hostname` for
 * artisankatha, as ~/.ssh/config would. Gives what it said, the ports it tried, and ssh's calls.
 */
function live(t, { env = {}, hostname = "artisankatha" } = {}) {
  const made = mkdtempSync(path.join(tmpdir(), "live-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  const bin = path.join(made, "bin")
  mkdirSync(bin)
  writeFileSync(
    path.join(bin, "ssh"),
    `#!/bin/sh\necho "ssh $*" >>"${bin}/calls.txt"\nprintf 'user ops\\nhostname %s\\nport 22\\n' "${hostname}"\n`
  )
  chmodSync(path.join(bin, "ssh"), 0o755)
  const nowhere = path.join(made, "nowhere.mjs")
  writeFileSync(nowhere, NOWHERE)
  const tried = path.join(made, "tried")
  writeFileSync(tried, "")
  const ran = spawnSync(process.execPath, ["--import", pathToFileURL(nowhere).href, LIVE], {
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: made, TRIED: tried, ...env },
    encoding: "utf8",
  })
  const lines = (file) => {
    try {
      return readFileSync(file, "utf8").trim().split("\n").filter(Boolean)
    } catch {
      return []
    }
  }
  return {
    said: ran.stdout + ran.stderr,
    tried: lines(tried),
    asked: lines(path.join(bin, "calls.txt")),
  }
}
const PORTS = (address) => [80, 443, 8080].map((port) => `${address} ${port}`)

test("the live check tries the server's ports at SERVER_ADDRESS when it is given one, and asks ssh for none", (t) => {
  const run = live(t, { env: { SERVER_ADDRESS: GIVEN }, hostname: CONFIGURED })
  assert.match(run.said, /^The server\nok {4}it opens no web port of its own$/m)
  assert.deepEqual(run.tried.sort(), PORTS(GIVEN).sort())
  assert.deepEqual(run.asked, [])
})

test("with no SERVER_ADDRESS, the live check tries the address your SSH settings give artisankatha", (t) => {
  // GitHub gives a secret the repository lacks as an empty value.
  for (const env of [{}, { SERVER_ADDRESS: "" }]) {
    const run = live(t, { env, hostname: CONFIGURED })
    assert.match(run.said, /^The server\nok {4}it opens no web port of its own$/m)
    assert.deepEqual(run.tried.sort(), PORTS(CONFIGURED).sort())
    assert.deepEqual(run.asked, ["ssh -G artisankatha"])
  }

  // ssh names a host it knows nothing of by its own name.
  const none = live(t)
  assert.doesNotMatch(none.said, /^The server$/m)
  assert.deepEqual(none.tried, [])
  assert.match(none.said, /^The server's ports weren't tried: .*SERVER_ADDRESS.*$/m)
})
