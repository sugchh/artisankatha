import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

// The server's own setup (ADR 0147): the settings under deploy/host/etc, each at the path it has on
// the server, and the two scripts that put them there and check them. What a script does on a real
// server, only check.sh on that server can say: these cases hold the files to each other and to
// compose.prod.yml. One case runs setup.sh as far as its first change to the server, to see which
// keys it refuses.

const HOST = path.join(import.meta.dirname, "host")
const read = (file) => readFileSync(path.join(HOST, file), "utf8")
const TUNNEL = "etc/cloudflared/config.yml"
const SSH = "etc/ssh/sshd_config.d/10-artisankatha.conf"
/** release's forced command, at the path it has on the server (ADR 0153), and its one line of sudo. */
const PROGRAM = "/usr/local/sbin/artisankatha-release"
const SUDO = "etc/sudoers.d/artisankatha-release"
// Two ed25519 public keys, as ssh-keygen writes them. Their private halves were never kept.
const KEY =
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIWAVnqNKroQnz3DwHehprwUk8Qt1lg5Q7nJfDTS0bwD release"
const OTHER = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIM+wADQu9xqi3nGOcTvCuhPWYCXjjDFSF7Zbl5GlbINL ops"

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

test("SSH refuses root and passwords and lets in ops and release alone, ahead of a cloud image's own file", () => {
  const settings = read(SSH)
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
  assert.deepEqual(settings, [
    "PermitRootLogin no",
    "PasswordAuthentication no",
    "KbdInteractiveAuthentication no",
    "AllowUsers ops release",
  ])
  // sshd keeps the first value it reads, and reads the folder in name order.
  assert.ok(path.basename(SSH) < "50-cloud-init.conf")
})

test("release's sudo file is one line, for its one program, with no password, under a name sudo reads", () => {
  assert.equal(read(SUDO), `release ALL=(root) NOPASSWD: ${PROGRAM}\n`)
  // sudo skips a file of sudoers.d whose name holds a dot or ends in ~.
  assert.doesNotMatch(path.basename(SUDO), /\.|~$/)
  // The program is this folder's, and runs itself under sudo from that path.
  assert.match(read(PROGRAM.slice(1)), new RegExp(`^SELF=${PROGRAM}$`, "m"))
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

/**
 * setup.sh run as root on a fresh Ubuntu 26.04 whose ops already has a key, in a folder of its own,
 * with these arguments and these files beside it. It runs as far as its first change to the server,
 * the updates, where a stand-in apt-get writes down that it was called and fails. install, useradd,
 * systemctl and visudo stand in too, and fail the same way, so the case changes nothing on the
 * machine that runs it, whatever setup.sh does first.
 */
function setUp(t, args, given = {}) {
  const made = mkdtempSync(path.join(tmpdir(), "setup-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  const bin = path.join(made, "bin")
  mkdirSync(bin)
  writeFileSync(path.join(bin, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 })
  for (const name of ["apt-get", "install", "useradd", "systemctl", "visudo"]) {
    const failing = `#!/bin/sh\necho "${name} $*" >>"${bin}/calls"\nexit 1\n`
    writeFileSync(path.join(bin, name), failing, { mode: 0o755 })
  }
  const ubuntu = path.join(made, "os-release")
  writeFileSync(ubuntu, 'ID=ubuntu\nVERSION_ID="26.04"\nPRETTY_NAME="Ubuntu 26.04 LTS"\n')
  mkdirSync(path.join(made, "home/ops/.ssh"), { recursive: true })
  writeFileSync(path.join(made, "home/ops/.ssh/authorized_keys"), `${OTHER}\n`)
  for (const [name, text] of Object.entries(given)) writeFileSync(path.join(made, name), text)
  const script = path.join(made, "setup.sh")
  writeFileSync(
    script,
    read("setup.sh").replaceAll("/etc/os-release", ubuntu).replaceAll("/home/", `${made}/home/`)
  )
  const ran = spawnSync("bash", [script, ...args], {
    cwd: made,
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: made },
    encoding: "utf8",
  })
  let calls = ""
  try {
    calls = readFileSync(path.join(bin, "calls"), "utf8")
  } catch {}
  return { ...ran, updated: calls.startsWith("apt-get ") }
}

test("release's key comes as --release <file>.pub, anything but an ed25519 public key is refused before the server changes, and no file in the folder holds one", (t) => {
  for (const [what, args, given] of [
    [
      "a key of another kind",
      ["--release", "rsa.pub"],
      { "rsa.pub": `ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQ${"C".repeat(40)} release\n` },
    ],
    [
      "the private half",
      ["--release", "release"],
      {
        release: `${["-----BEGIN", "OPENSSH", "PRIVATE", "KEY-----"].join(" ")}\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ\n`,
      },
    ],
    [
      "options ahead of the key",
      ["--release", "release.pub"],
      { "release.pub": `command="/bin/sh" ${KEY}\n` },
    ],
    ["two keys", ["--release", "release.pub"], { "release.pub": `${KEY}\n${OTHER}\n` }],
    ["a key cut short", ["--release", "release.pub"], { "release.pub": `${KEY.slice(0, 60)}\n` }],
    ["an empty file", ["--release", "release.pub"], { "release.pub": "" }],
    ["a file that isn't there", ["--release", "release.pub"], {}],
    ["no file at all", ["--release"], {}],
  ]) {
    const refused = setUp(t, args, given)
    assert.equal(refused.status, 1, what)
    assert.match(refused.stderr, /^setup: .*release.*ed25519 public key/m, what)
    assert.ok(!refused.updated, `${what}: setup.sh went on to the updates`)
  }

  for (const [what, line] of [
    ["as ssh-keygen writes it", `${KEY}\n`],
    ["with no name after it", KEY.split(" ").slice(0, 2).join(" ")],
  ]) {
    const taken = setUp(t, ["--release", "release.pub"], { "release.pub": line })
    assert.ok(taken.updated, `${what}: ${taken.stderr}`)
  }
  // A run without it goes on to the updates too.
  assert.ok(setUp(t, []).updated)

  const key = /AAAA[0-9A-Za-z+/]{60}/
  for (const file of files()) assert.doesNotMatch(read(file), key, `${file} holds a key`)
})

test("ops's key passes the same check as release's, and a word setup.sh doesn't know, or a second key, is refused before the server changes", (t) => {
  for (const [what, given] of [
    ["a key of another kind", `ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQ${"C".repeat(40)} ops\n`],
    ["options ahead of the key", `command="/bin/sh" ${OTHER}\n`],
    ["two keys", `${OTHER}\n${KEY}\n`],
    ["a key cut short", `${OTHER.slice(0, 60)}\n`],
  ]) {
    const refused = setUp(t, ["ops.pub"], { "ops.pub": given })
    assert.equal(refused.status, 1, what)
    assert.match(refused.stderr, /^setup: ops's key, .*ed25519 public key/m, what)
    assert.ok(!refused.updated, `${what}: setup.sh went on to the updates`)
  }
  const keys = { "ops.pub": `${OTHER}\n`, "release.pub": `${KEY}\n` }
  for (const [what, args, why] of [
    ["a word it doesn't know", ["--relase", "release.pub"], /--relase/],
    ["a second key for ops", ["ops.pub", "release.pub"], /ops one key/],
    [
      "a second key for release",
      ["--release", "release.pub", "--release", "ops.pub"],
      /release one key/,
    ],
  ]) {
    const refused = setUp(t, args, keys)
    assert.equal(refused.status, 1, what)
    assert.match(refused.stderr, new RegExp(`^setup: .*${why.source}`, "m"), what)
    assert.ok(!refused.updated, `${what}: setup.sh went on to the updates`)
  }
  // Both keys as ssh-keygen writes them.
  const taken = setUp(t, ["ops.pub", "--release", "release.pub"], keys)
  assert.ok(taken.updated, taken.stderr)
})

test("a run without --release keeps the key release has: setup.sh writes release's key only when it is given one", () => {
  const setup = read("setup.sh")
  const given = [...setup.matchAll(/^if \[ -n "\$release" \]; then\n([\s\S]*?)^fi$/gm)].map(
    ([, block]) => block
  )
  const writes = setup
    .split("\n")
    .filter((line) => line.includes("/home/release/.ssh/authorized_keys"))
  assert.notDeepEqual(writes, [])
  for (const line of writes)
    assert.ok(
      given.some((block) => block.includes(`${line}\n`)),
      `${line.trim()} is outside an if of release's own`
    )
  // release names a key only once --release gives one.
  assert.match(setup, /^key="" release=""$/m)
})

// Ubuntu 26.04's install is uutils' 0.10.0, which can't replace a file from a pipe: given /dev/stdin
// and a file that is there, it says "No such file or directory", fails, and leaves the old file as
// it was (uutils/coreutils#12407, seen with 0.10.0's own release). The stand-in answers the same.
test("a new key for release replaces the one it has, through a file that is gone afterwards, as Ubuntu 26.04's install can", (t) => {
  const made = mkdtempSync(path.join(tmpdir(), "setup-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  const bin = path.join(made, "bin")
  const temporary = path.join(made, "tmp")
  mkdirSync(bin)
  mkdirSync(temporary)
  const install = `#!/bin/sh
echo "install $*" >>"${bin}/calls"
mode=755 to="" from=""
while [ $# -gt 0 ]; do
  case "$1" in
  -d) shift; exit 0 ;;
  -m) mode="$2"; shift 2 ;;
  -o | -g) shift 2 ;;
  *) from="$to" to="$1"; shift ;;
  esac
done
if [ ! -f "$from" ] && [ -e "$to" ]; then echo "install: No such file or directory" >&2; exit 1; fi
cat "$from" >"$to.new" && chmod "$mode" "$to.new" && mv "$to.new" "$to"
`
  writeFileSync(path.join(bin, "install"), install, { mode: 0o755 })
  // The block of setup.sh that writes release's key, with /home/ in this case's folder.
  const [block] = [...read("setup.sh").matchAll(/^if \[ -n "\$release" \]; then\n[\s\S]*?^fi$/gm)]
    .map(([text]) => text)
    .filter((text) => text.includes("/home/release/.ssh/authorized_keys"))
  assert.ok(block, "setup.sh has no block that writes release's key")
  mkdirSync(path.join(made, "home/release/.ssh"), { recursive: true })
  const keys = path.join(made, "home/release/.ssh/authorized_keys")
  const forced = `restrict,command="${PROGRAM}"`
  for (const key of [KEY, OTHER]) {
    writeFileSync(path.join(made, "release.pub"), `${key}\n`)
    const ran = spawnSync(
      "bash",
      [
        "--noprofile",
        "--norc",
        "-euo",
        "pipefail",
        "-c",
        `release=release.pub\n${block.replaceAll("/home/", `${made}/home/`)}`,
      ],
      {
        cwd: made,
        env: { PATH: `${bin}:/usr/bin:/bin`, HOME: made, TMPDIR: temporary },
        encoding: "utf8",
      }
    )
    assert.equal(ran.status, 0, ran.stderr)
    assert.equal(readFileSync(keys, "utf8"), `${forced} ${key}\n`)
    assert.deepEqual(readdirSync(temporary), [], "the key's line is left in a file")
  }
  const calls = readFileSync(path.join(bin, "calls"), "utf8").trim().split("\n")
  assert.match(calls.at(-1), /^install -m 600 -o release -g release \S+ \S+\/authorized_keys$/)
})

test("setup.sh installs release's program and its sudo file as root's, so no deploy can change them, and puts the sudo file only once visudo passes it", () => {
  const setup = read("setup.sh")
  // put <file> [<mode>] installs a file of this folder as root's, with mode 644 or the one given.
  const modes = Object.fromEntries(
    [...setup.matchAll(/^ *(?:if )?put ([^\s;]+)(?: (\d+))?/gm)].map(([, file, mode]) => [
      file,
      mode ?? "644",
    ])
  )
  assert.match(setup, /^ {2}install -D -m "\$mode" -o root -g root "\$1" "\/\$1" /m)
  assert.equal(modes[PROGRAM.slice(1)], "755")
  assert.equal(modes[SUDO], "440")
  // Every file of the folder but its scripts and guide goes on the server.
  const own = ["setup.sh", "check.sh", "README.md"]
  assert.deepEqual(
    files().filter((file) => !own.includes(file) && !(file in modes)),
    []
  )
  // A sudo file that sudo refuses stops every sudo, ops's too, and root can't log in over SSH.
  const tested = setup.search(new RegExp(`^visudo -c -f ${SUDO} \\|\\| refuse `, "m"))
  assert.ok(tested >= 0, "setup.sh doesn't test the sudo file, and stop if visudo refuses it")
  assert.ok(tested < setup.search(new RegExp(`^ *put ${SUDO} `, "m")), "it puts it first")
})

/** What each of check.sh's rules runs: its function's text, then its arguments. */
function rules() {
  const [functions, said] = read("check.sh").split(/^echo "The server"$/m)
  const bodies = Object.fromEntries(
    functions
      .split(/^(?=\w+\(\) \{)/m)
      .slice(1)
      .map((text) => [text.match(/^\w+/)[0], text])
  )
  return [...said.matchAll(/^rule "[^"]+" (\w+)(.*)$/gm)].map(
    ([, name, args]) => `${bodies[name]}${args}`
  )
}

test("check.sh has a rule for each part of release's login, held to what this folder puts on the server", () => {
  const forced = `restrict,command="${PROGRAM}"`
  assert.ok(read("setup.sh").includes(`'${forced}'`), "setup.sh writes release's key line")
  // sudo -l lists the sudo file's line without its user and hosts.
  const [, listed] = read(SUDO).trim().split(" ALL=")
  const [, users] = read(SSH).match(/^AllowUsers (.+)$/m)
  for (const [part, text] of [
    ["release's one key is restricted to its program", `'^${forced} ssh-ed25519 '`],
    ["the program is root's", `${PROGRAM})" = "root 755"`],
    ["the program is this folder's", `cmp -s ${PROGRAM.slice(1)} ${PROGRAM}`],
    ["sudo lets release run that program alone", `sudo -l -U release`],
    ["sudo lets release run that program alone", listed],
    ["release is in no other group", `[ "$(id -nG release)" = release ]`],
    ["SSH lets in the users of its file alone", ` ${users}`],
  ]) {
    assert.ok(
      rules().some((runs) => runs.includes(text)),
      `no rule of check.sh says ${part}`
    )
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
