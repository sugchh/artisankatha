import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

// The server's own setup (ADR 0147): the settings under deploy/host/etc, each at the path it has on
// the server, and the two scripts that put them there and check them. What a script does on a real
// server, only check.sh on that server can say: these cases hold the files to each other and to
// compose.prod.yml.

const HOST = path.join(import.meta.dirname, "host")
const read = (file) => readFileSync(path.join(HOST, file), "utf8")
const TUNNEL = "etc/cloudflared/config.yml"
const SSH = "etc/ssh/sshd_config.d/10-artisankatha.conf"

/** Every file of the folder, as a path from it, but the .DS_Store Finder leaves in one you open. */
const files = () =>
  readdirSync(HOST, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== ".DS_Store")
    .map((entry) => path.relative(HOST, path.join(entry.parentPath, entry.name)))

/** The Tunnel's rules in order: the hostname, or undefined for the last one, and the rule's text. */
function tunnelRules() {
  const [, ingress] = read(TUNNEL).split(/^ingress:\n/m)
  return ingress
    .split(/^ {2}- /m)
    .slice(1)
    .map((text) => ({
      hostname: text.match(/^hostname: (\S+)/)?.[1],
      service: text.match(/^(?: {4})?service: (\S+)/m)?.[1],
      text,
    }))
}

test("the Tunnel takes exactly Caddy's hostnames to Caddy's port, and nothing else anywhere", () => {
  const compose = readFileSync(path.join(import.meta.dirname, "compose.prod.yml"), "utf8")
  const hosts = [...compose.matchAll(/^ +\w+_HOST: (\S+)$/gm)].map(([, host]) => host)
  const [, port] = compose.match(/- "(127\.0\.0\.1:\d+):\d+"/)
  const rules = tunnelRules()
  assert.equal(rules.at(-1).service, "http_status:404")
  assert.deepEqual(
    rules
      .slice(0, -1)
      .map(({ hostname, service }) => `${hostname} ${service}`)
      .sort(),
    hosts.map((host) => `${host} http://${port}`).sort()
  )
})

test("cloudflared checks Cloudflare Access's token for Admin, and for Admin alone", () => {
  const guarded = tunnelRules().filter(({ text }) => /^ {8}required: true$/m.test(text))
  assert.deepEqual(
    guarded.map(({ hostname }) => hostname),
    ["admin.artisankatha.com"]
  )
  assert.match(guarded[0].text, /^ {8}teamName: \S+$/m)
  assert.match(guarded[0].text, /^ {10}- [0-9a-f]{64}$/m)
})

test("SSH refuses root and passwords and lets only ops in, ahead of a cloud image's own file", () => {
  const settings = read(SSH)
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
  assert.deepEqual(settings, [
    "PermitRootLogin no",
    "PasswordAuthentication no",
    "KbdInteractiveAuthentication no",
    "AllowUsers ops",
  ])
  // sshd keeps the first value it reads, and reads the folder in name order.
  assert.ok(path.basename(SSH) < "50-cloud-init.conf")
})

test("setup.sh puts exactly the files of etc on the server, and both scripts are valid Bash", () => {
  const put = [...read("setup.sh").matchAll(/^ *(?:if )?put (etc\/[^\s;]+)/gm)].map(
    ([, file]) => file
  )
  const settings = files().filter((file) => file.startsWith("etc/"))
  assert.deepEqual(put.sort(), settings.sort())
  for (const script of ["setup.sh", "check.sh"]) {
    execFileSync("bash", ["-n", path.join(HOST, script)])
  }
})

test("check.sh asks the Tunnel at the address, and reads its key at the path, its settings give", () => {
  const [, metrics] = read(TUNNEL).match(/^metrics: (\S+)$/m)
  const [, key] = read(TUNNEL).match(/^credentials-file: (\S+)$/m)
  assert.ok(read("check.sh").includes(`http://${metrics}/ready`))
  assert.ok(read("check.sh").includes(` ${key} `))
})

test("no file names the server's address, or holds a key", () => {
  const address = /\b\d{1,3}(\.\d{1,3}){3}\b|\b[0-9a-f]{1,4}(:[0-9a-f]{0,4}){3,}/gi
  for (const file of files()) {
    const named = (read(file).match(address) ?? []).filter((found) => found !== "127.0.0.1")
    assert.deepEqual(named, [], `${file} names an address`)
    assert.doesNotMatch(read(file), /PRIVATE KEY|TunnelSecret|ghp_/, `${file} holds a key`)
  }
})
