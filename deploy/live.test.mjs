import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"

// Where the live check (ADR 0153) tries the server's own ports: at SERVER_ADDRESS when it is given
// one, as the release's run on GitHub gives it, and otherwise at the address your ~/.ssh/config
// gives artisankatha. A case asks the check's own function, in a node of its own, with an ssh that
// only says what your ~/.ssh/config would and writes down that it was asked. So a case sees which
// address the ports would be tried at. The rule that tries them, and the line that says they
// weren't tried, run in the check itself, below.

const HERE = import.meta.dirname
const ASK = `import { serverAddress } from ${JSON.stringify(
  pathToFileURL(path.join(HERE, "server-address.mjs")).href
)}
console.log(serverAddress() ?? "none")`
// Addresses kept for documentation (RFC 5737), which no server has.
const GIVEN = "203.0.113.7"
const CONFIGURED = "198.51.100.4"

/**
 * A folder of its own for one run, with a bin holding an ssh whose -G gives `hostname` for
 * artisankatha, as ~/.ssh/config would, and writes down each call in bin/calls.txt, or no ssh.
 */
function folder(t, { hostname = "artisankatha", ssh = true } = {}) {
  const made = mkdtempSync(path.join(tmpdir(), "live-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  const bin = path.join(made, "bin")
  mkdirSync(bin)
  if (ssh) {
    writeFileSync(
      path.join(bin, "ssh"),
      `#!/bin/sh\necho "ssh $*" >>"${bin}/calls.txt"\nprintf 'user ops\\nhostname %s\\nport 22\\n' "${hostname}"\n`
    )
    chmodSync(path.join(bin, "ssh"), 0o755)
  }
  return { bin, made }
}

/**
 * The address the live check takes, with the environment given and an ssh whose -G gives
 * `hostname` for artisankatha, as ~/.ssh/config would, or no ssh at all. Gives it, or "none", and
 * ssh's calls.
 */
function addressOf(t, { env = {}, hostname = "artisankatha", ssh = true } = {}) {
  const { bin, made } = folder(t, { hostname, ssh })
  const ran = spawnSync(process.execPath, ["--input-type=module", "--eval", ASK], {
    env: { PATH: bin, HOME: made, ...env },
    encoding: "utf8",
  })
  assert.equal(ran.status, 0, ran.stderr)
  let asked = []
  try {
    asked = readFileSync(path.join(bin, "calls.txt"), "utf8").trim().split("\n")
  } catch {}
  return { address: ran.stdout.trim(), asked }
}

test("the live check tries the server's ports at SERVER_ADDRESS when it is given one, and asks ssh for none", (t) => {
  const run = addressOf(t, { env: { SERVER_ADDRESS: GIVEN }, hostname: CONFIGURED })
  assert.deepEqual(run, { address: GIVEN, asked: [] })
  // The check takes the address from here.
  const live = readFileSync(path.join(HERE, "live.mjs"), "utf8")
  assert.match(live, /^import \{ serverAddress \} from "\.\/server-address\.mjs"$/m)
  assert.match(live, /^const address = serverAddress\(\)$/m)
})

test("with no SERVER_ADDRESS, the live check tries the address your SSH settings give artisankatha", (t) => {
  // GitHub gives a secret the repository lacks as an empty value.
  for (const env of [{}, { SERVER_ADDRESS: "" }])
    assert.deepEqual(addressOf(t, { env, hostname: CONFIGURED }), {
      address: CONFIGURED,
      asked: ["ssh -G artisankatha"],
    })

  // ssh names a host it knows nothing of by its own name, and a machine may have no ssh.
  assert.equal(addressOf(t).address, "none")
  assert.equal(addressOf(t, { ssh: false }).address, "none")
})

// node deploy/live.mjs, run as you run it. No request leaves this machine: a file Node loads first
// answers every web request as a site that isn't there, and writes down each of the server's ports
// the check tries, none of them open. The owner allowed this seam, a preload through --import, on
// 21 December 2026, for the ports alone.
const LIVE = path.join(HERE, "live.mjs")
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

/** node deploy/live.mjs with the environment given. Gives what it said, and the ports it tried. */
function live(t, { env = {} } = {}) {
  const { bin, made } = folder(t)
  const nowhere = path.join(made, "nowhere.mjs")
  writeFileSync(nowhere, NOWHERE)
  const tried = path.join(made, "tried")
  writeFileSync(tried, "")
  const ran = spawnSync(process.execPath, ["--import", pathToFileURL(nowhere).href, LIVE], {
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: made, TRIED: tried, ...env },
    encoding: "utf8",
  })
  return {
    said: ran.stdout + ran.stderr,
    tried: readFileSync(tried, "utf8").trim().split("\n").filter(Boolean),
  }
}
const PORTS = (address) => [80, 443, 8080].map((port) => `${address} ${port}`)

test("the live check tries the server's web ports at its address, and says ok when none opens", (t) => {
  const run = live(t, { env: { SERVER_ADDRESS: GIVEN } })
  assert.match(run.said, /^The server\nok {4}it opens no web port of its own$/m)
  assert.deepEqual(run.tried.sort(), PORTS(GIVEN).sort())
})

// A release's image holds About with the release's words, and the first visit once a minute has
// passed makes the storefront read the saved version (ADR 0175). So the release makes that visit.
test("the live check opens About, so no shopper's visit is the one that gets the release's words", (t) => {
  assert.match(live(t).said, /^FAIL {2}About opens: no site in a test$/m)
  assert.match(
    readFileSync(LIVE, "utf8"),
    /"About opens": async \(\) =>\s+want\(\(await ask\(SHOP, "\/about"\)\)\.status, 200\)/
  )
})

test("with no address for the server, the live check says its ports weren't tried", (t) => {
  // ssh names a host it knows nothing of by its own name.
  const run = live(t)
  assert.doesNotMatch(run.said, /^The server$/m)
  assert.deepEqual(run.tried, [])
  assert.match(run.said, /^The server's ports weren't tried: .*SERVER_ADDRESS.*$/m)
})
