import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"

// Where the live check (ADR 0153) tries the server's own ports: at SERVER_ADDRESS when it is given
// one, as the release's run on GitHub gives it, and otherwise at the address your ~/.ssh/config
// gives artisankatha. Its rules read the live store, so no case runs them: a case asks the check's
// own function, in a node of its own, with an ssh that only says what your ~/.ssh/config would and
// writes down that it was asked. So a case sees which address the ports would be tried at.

const HERE = import.meta.dirname
const ASK = `import { serverAddress } from ${JSON.stringify(
  pathToFileURL(path.join(HERE, "server-address.mjs")).href
)}
console.log(serverAddress() ?? "none")`
// Addresses kept for documentation (RFC 5737), which no server has.
const GIVEN = "203.0.113.7"
const CONFIGURED = "198.51.100.4"

/**
 * The address the live check takes, with the environment given and an ssh whose -G gives
 * `hostname` for artisankatha, as ~/.ssh/config would, or no ssh at all. Gives it, or "none", and
 * ssh's calls.
 */
function addressOf(t, { env = {}, hostname = "artisankatha", ssh = true } = {}) {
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
