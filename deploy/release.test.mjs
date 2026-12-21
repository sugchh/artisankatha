import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

// release's forced command (ADR 0153): the one program GitHub's key reaches on the server. It runs as
// root, so these cases look at what it refuses first. Each case runs it in a folder of its own, with a
// sudo, a docker and a switch script that only write down what they were asked, so a case sees what
// the operator would: what ran, in what order, what was said, and how it exited.

const HERE = import.meta.dirname
const read = (file) => readFileSync(path.join(HERE, file), "utf8")
/** Where setup.sh puts the program, and the one path release's sudo rule lets it run. */
const INSTALLED = "/usr/local/sbin/artisankatha-release"
const PROGRAM = read(`host${INSTALLED}`)

const NEW = "2".repeat(40)
// The digests of NEW's three images, as its release pushed them.
const BACKEND = `sha256:${"b".repeat(64)}`
const STOREFRONT = `sha256:${"5".repeat(64)}`
const DEPLOY = `sha256:${"d".repeat(64)}`
const WORDS = [NEW, BACKEND, STOREFRONT, DEPLOY]
/** The folder of the deploy image that holds the files of its commit. */
const INSIDE = "/deploy"

/** A command that writes down each call in calls.txt, then runs the lines given. */
function standIn(bin, name, lines = "") {
  mkdirSync(bin, { recursive: true })
  const file = path.join(bin, name)
  writeFileSync(file, `#!/bin/sh\necho "${name} $*" >>"${bin}/calls.txt"\n${lines}\n`)
  chmodSync(file, 0o755)
}
const callsIn = (bin) => {
  try {
    return readFileSync(path.join(bin, "calls.txt"), "utf8").trim().split("\n")
  } catch {
    return []
  }
}

/**
 * The server, in a folder of its own. The program sets its own PATH, and here that PATH starts with
 * the stand-ins. The shell's PATH starts with decoys, which a program that read it would run.
 * `docker` is the lines Docker's stand-in runs, "$*" being what it was asked, and `switching` the
 * lines of the deploy image's switch script.
 */
function server(t, { docker = "", switching = "" } = {}) {
  const made = mkdtempSync(path.join(tmpdir(), "release-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  const [bin, decoys] = [path.join(made, "bin"), path.join(made, "decoys")]
  const program = path.join(made, "artisankatha-release")
  assert.match(PROGRAM, /^export PATH=/m, "the program sets its own PATH")
  writeFileSync(program, PROGRAM.replace(/^export PATH=/m, `$&${bin}:`))
  chmodSync(program, 0o755)
  // The server's id says root only to the program sudo runs.
  mkdirSync(bin)
  writeFileSync(path.join(bin, "id"), '#!/bin/sh\n[ -n "${AS_ROOT:-}" ] && echo 0 || echo 1000\n')
  chmodSync(path.join(bin, "id"), 0o755)
  // sudo runs the installed program alone, as release's rule allows, and empties the environment.
  standIn(
    bin,
    "sudo",
    `[ "$1 $2" = "-n ${INSTALLED}" ] || exit 1\nshift 2\nexec env -i AS_ROOT=1 "${program}" "$@"`
  )
  // The deploy image holds a switch script that says where it ran from. Docker makes a container of
  // it, c0ffee, and copies its files into a fresh folder.
  const image = path.join(made, "image")
  mkdirSync(image)
  writeFileSync(
    path.join(image, "switch.sh"),
    `echo "switch.sh $* from $(dirname "$0")" >>"${bin}/calls.txt"\n${switching}\n`
  )
  standIn(
    bin,
    "docker",
    `case "$*" in
      *" create "*) echo c0ffee ;;
      *" cp "*" c0ffee:${INSIDE}/. "*) for into; do :; done; [ -z "$(ls -A "$into")" ] && cp -R "${image}/." "$into" ;;
    esac
    ${docker}`
  )
  // What a word would run, if anything ran one.
  standIn(bin, "reboot")
  for (const name of ["docker", "sudo", "id", "reboot", "bash"]) standIn(decoys, name, "exit 1")
  const env = { PATH: `${decoys}:/usr/bin:/bin`, HOME: made }
  /** release's login, with the words SSH was given, or none, as for a shell. */
  const asRelease = (words) =>
    spawnSync(program, [], {
      env: words === undefined ? env : { ...env, SSH_ORIGINAL_COMMAND: words },
      encoding: "utf8",
    })
  /** The program as root, with these arguments and anything else in its environment. */
  const asRoot = (args, more = {}) =>
    spawnSync(program, args, { env: { ...env, AS_ROOT: "1", ...more }, encoding: "utf8" })
  const calls = () => [...callsIn(bin), ...callsIn(decoys).map((call) => `decoy ${call}`)]
  return { asRelease, asRoot, calls }
}

/** Words that are not release's four, each with what it stands for. */
const JUNK = [
  ["a shell", undefined],
  ["no words", []],
  ["a shell by name", ["bash"]],
  ["a short SHA", [NEW.slice(0, 7), BACKEND, STOREFRONT, DEPLOY]],
  ["a missing digest", [NEW, BACKEND, STOREFRONT]],
  ["a fifth word", [...WORDS, "dump"]],
  ["a branch's name", ["main", BACKEND, STOREFRONT, DEPLOY]],
  ["a digest cut short", [NEW, BACKEND, STOREFRONT, DEPLOY.slice(0, -1)]],
  ["a second line", [NEW, BACKEND, STOREFRONT, `${DEPLOY}\nreboot`]],
  ...WORDS.flatMap((_, at) =>
    [";reboot", "$(reboot)", "`reboot`"].map((tail) => [
      `${tail} after word ${at + 1}`,
      WORDS.with(at, `${WORDS[at]}${tail}`),
    ])
  ),
]

test("anything but the commit's whole SHA and three digests is refused before any Docker call, as release and again as root, and none of it runs", (t) => {
  const { asRelease, asRoot, calls } = server(t)
  for (const [what, words] of JUNK) {
    for (const [who, refused] of [
      ["release", asRelease(words?.join(" "))],
      ["root", asRoot(words ?? [])],
    ]) {
      assert.notEqual(refused.status, 0, `${what}, as ${who}`)
      assert.match(
        refused.stderr,
        /whole SHA.*backend.*storefront.*deploy image/,
        `${what}, as ${who}`
      )
      assert.deepEqual(calls(), [], `${what}, as ${who}`)
    }
  }
})

test("release's four words go on to the installed program under sudo, which pulls the deploy image by its digest with deploy's sign-in and runs its switch script with the commit and the store's two digests", (t) => {
  const { asRelease, calls } = server(t)
  const done = asRelease(WORDS.join(" "))
  assert.equal(done.status, 0, done.stderr)
  const [sudo, ...asRoot] = calls()
  assert.equal(sudo, `sudo -n ${INSTALLED} ${WORDS.join(" ")}`)
  const pulled = asRoot.findIndex((call) => / pull /.test(call))
  assert.match(
    asRoot[pulled] ?? "no pull",
    new RegExp(
      `^docker --config /home/deploy/\\.docker .*ghcr\\.io/sugchh/artisankatha-deploy@${DEPLOY}$`
    )
  )
  const switched = asRoot.findIndex((call) => call.startsWith("switch.sh "))
  assert.ok(switched > pulled, asRoot.join("\n"))
  const [words, folder] = asRoot[switched].replace("switch.sh ", "").split(" from ")
  assert.equal(words, `${NEW} ${BACKEND} ${STOREFRONT}`)
  assert.ok(!existsSync(folder), `${folder} is still there`)
  assert.ok(
    asRoot.some((call) => /^docker .*\brm\b.* c0ffee$/.test(call)),
    "the container is still there"
  )
})

test("the switch script's exit status is the command's, and a failure leaves no folder and no container behind", (t) => {
  const stopped = server(t, { switching: "exit 3" })
  assert.equal(stopped.asRelease(WORDS.join(" ")).status, 3)
  const [, folder] = stopped.calls().at(-1).split(" from ")
  assert.ok(!existsSync(folder), `${folder} is still there`)

  // A copy that stops halfway runs no switch script.
  const halfway = server(t, { docker: 'case "$*" in *" cp "*) exit 1 ;; esac' })
  assert.notEqual(halfway.asRelease(WORDS.join(" ")).status, 0)
  const into = halfway
    .calls()
    .find((call) => / cp /.test(call))
    .split(" ")
    .at(-1)
  assert.ok(!existsSync(into), `${into} is still there`)
  assert.match(halfway.calls().at(-1), /^docker .*\brm\b.* c0ffee$/, "the container is still there")
  assert.ok(!halfway.calls().some((call) => call.startsWith("switch.sh ")))
})

test("as root, its words are its arguments alone, and nothing is read from the environment", (t) => {
  const { asRoot, calls } = server(t)
  const refused = asRoot([], { SSH_ORIGINAL_COMMAND: WORDS.join(" ") })
  assert.match(refused.stderr, /whole SHA/)
  assert.deepEqual(calls(), [])

  const others = ["1".repeat(40), ...["a", "4", "c"].map((c) => `sha256:${c.repeat(64)}`)]
  const done = asRoot(WORDS, { SSH_ORIGINAL_COMMAND: others.join(" ") })
  assert.equal(done.status, 0, done.stderr)
  assert.ok(calls().some((call) => / pull .*@/.test(call) && call.endsWith(`@${DEPLOY}`)))
  assert.match(calls().at(-1), new RegExp(`^switch\\.sh ${NEW} ${BACKEND} ${STOREFRONT} from `))
  assert.deepEqual(
    calls().filter((call) => call.startsWith("decoy ")),
    [],
    "it ran a program its own PATH doesn't name"
  )
})

test("the deploy image, from scratch, holds exactly the files switch.sh puts in place, where the program copies them from, and no settings file gets into its build", () => {
  // switch.sh copies each file it puts in place from the folder it was run from.
  const placed = [
    ...new Set([...read("switch.sh").matchAll(/"\$here"?\/([^"/\s*]+)/g)].map(([, name]) => name)),
  ].sort()
  const lines = (file) =>
    read(file)
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
  const dockerfile = lines("Dockerfile")
  assert.equal(dockerfile[0], "FROM scratch")
  // Each file by its path in the image: Docker copies a file into a folder written with a closing
  // slash, and a folder's files into the folder written.
  const inImage = dockerfile
    .filter((line) => line.startsWith("COPY "))
    .flatMap((line) => {
      const from = line.split(" ").slice(1)
      const to = from.pop()
      return from.map((name) =>
        to.endsWith("/") && !statSync(path.join(HERE, name)).isDirectory()
          ? `${to}${name}`
          : to.replace(/\/$/, "")
      )
    })
  assert.deepEqual(
    inImage.sort(),
    placed.map((name) => `${INSIDE}/${name}`)
  )
  // The build's context is this folder, which holds the Mac's .env. Its ignore file leaves out
  // everything, lets those files back in, and has the last word on every env file.
  const ignore = lines("Dockerfile.dockerignore")
  assert.equal(ignore[0], "*")
  assert.deepEqual(
    ignore
      .filter((line) => line.startsWith("!"))
      .map((line) => line.slice(1))
      .sort(),
    placed
  )
  assert.equal(ignore.at(-1), "**/.env*")
})
