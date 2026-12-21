import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
// sudo, a docker, a systemd and a switch script that only write down what they were asked, so a case
// sees what the operator would: what ran, in what order, what was said, and how it exited.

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
/** The name each switch's service starts with. */
const UNIT = "artisankatha-switch"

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
 * lines of the deploy image's switch script, or makes them from `at`, which gives a path in the
 * server's folder.
 *
 * systemd is as systemd-run(1) and journalctl(1) say. systemd-run starts a service: from /, with
 * nothing on its input and only the environment it is given, each line it writes in the journal
 * under its unit and its identifier, then its ExecStopPost, whatever happened. It refuses a unit
 * whose name is loaded. With --wait it exits with the service's status, or 255 for one a signal
 * ended. The switch's systemd-cat writes to the same journal, under the switch's unit and its own
 * identifier. journalctl shows the message of each line that matches the fields it is given, and,
 * with a cursor file, only those after the last it showed. sleep is short, so no case waits seconds.
 */
function server(t, { docker = "", switching = "" } = {}) {
  const made = mkdtempSync(path.join(tmpdir(), "release-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  const [bin, decoys] = [path.join(made, "bin"), path.join(made, "decoys")]
  const program = path.join(made, "artisankatha-release")
  const at = (name) => path.join(made, name)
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
    `echo "switch.sh $* from $(dirname "$0")" >>"${bin}/calls.txt"
${typeof switching === "function" ? switching(at) : switching}\n`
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
  mkdirSync(at("units"))
  writeFileSync(at("journal"), "")
  const service = at("service")
  writeFileSync(
    service,
    `#!/bin/sh
# service <unit> <identifier> <ExecStopPost> <environment> <command>…
unit="$1" ident="$2" post="$3" envs="$4"
shift 4
cd /
{ env -i $envs JOURNAL_UNIT="$unit" "$@" </dev/null 2>&1; echo $? >"${at("units")}/$unit.main"; } |
  while IFS= read -r line || [ -n "$line" ]; do
    printf '%s\\t%s\\t%s\\n' "$ident" "$unit" "$line" >>"${at("journal")}"
  done
$post
status="$(cat "${at("units")}/$unit.main")"
[ "$status" -le 128 ] || status=255
echo "$status" >"${at("units")}/$unit.status"
rm "${at("units")}/$unit"
`
  )
  chmodSync(service, 0o755)
  standIn(
    bin,
    "systemd-run",
    `unit="" ident="" post="" envs=""
    while :; do
      case "$1" in
        --wait | --collect | --quiet) ;;
        --unit=*) unit="\${1#*=}.service" ;;
        --property=SyslogIdentifier=*) ident="\${1#*=*=}" ;;
        --property=ExecStopPost=*) post="\${1#*=*=}" ;;
        --setenv=*) envs="$envs \${1#*=}" ;;
        *) break ;;
      esac
      shift
    done
    if [ -e "${at("units")}/$unit" ]; then
      echo "Failed to start transient service unit: Unit $unit was already loaded or has a fragment file." >&2
      exit 1
    fi
    : >"${at("units")}/$unit"
    "${service}" "$unit" "\${ident:-$(basename "$1")}" "$post" "$envs" "$@" </dev/null >/dev/null 2>&1 &
    while [ -e "${at("units")}/$unit" ]; do /bin/sleep 0.02; done
    echo "$unit ended, as systemd-run saw" >>"${bin}/calls.txt"
    exit "$(cat "${at("units")}/$unit.status")"`
  )
  standIn(
    bin,
    "systemd-cat",
    `[ "$1" = -t ] || exit 1
    while IFS= read -r line; do
      printf '%s\\t%s\\t%s\\n' "$2" "$JOURNAL_UNIT" "$line" >>"${at("journal")}"
    done`
  )
  standIn(
    bin,
    "journalctl",
    `[ "$*" != --sync ] || exit 0
    cursor="" ident="" unit=""
    for arg; do
      case "$arg" in
        --quiet | --no-pager | --output=cat) ;;
        --cursor-file=*) cursor="\${arg#*=}" ;;
        SYSLOG_IDENTIFIER=*) ident="\${arg#*=}" ;;
        _SYSTEMD_UNIT=*) unit="\${arg#*=}" ;;
        *) echo "journalctl: no stand-in for $arg" >&2; exit 1 ;;
      esac
    done
    after=0
    [ ! -s "$cursor" ] || after="$(cat "$cursor")"
    awk -v after="$after" -v ident="$ident" -v unit="$unit" -v cursor="$cursor" '
      BEGIN { FS = "\\t" }
      NR > after && (ident == "" || $1 == ident) && (unit == "" || $2 == unit) {
        message = $0
        sub(/^[^\\t]*\\t[^\\t]*\\t/, "", message)
        print message
        last = NR
      }
      END { if (last && cursor != "") print last > cursor }
    ' "${at("journal")}"`
  )
  // Nothing here may tell systemd anything.
  standIn(bin, "systemctl", "exit 1")
  writeFileSync(path.join(bin, "sleep"), "#!/bin/sh\n/bin/sleep 0.02\n")
  chmodSync(path.join(bin, "sleep"), 0o755)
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
  /**
   * release's login as GitHub's run follows it, while the case watches: what it has said so far, a
   * way to drop its connection, and its end, as its exit status or the signal that ended it.
   */
  const following = (words) => {
    const login = spawn(program, [], {
      env: { ...env, SSH_ORIGINAL_COMMAND: words },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let said = ""
    for (const output of [login.stdout, login.stderr])
      output.setEncoding("utf8").on("data", (data) => (said += data))
    const ended = new Promise((resolve) =>
      login.on("exit", (code, signal) => resolve(code ?? signal))
    )
    return { said: () => said, drop: () => login.stdout.destroy(), ended }
  }
  /** The program as root, with these arguments and anything else in its environment. */
  const asRoot = (args, more = {}) =>
    spawnSync(program, args, { env: { ...env, AS_ROOT: "1", ...more }, encoding: "utf8" })
  const calls = () => [...callsIn(bin), ...callsIn(decoys).map((call) => `decoy ${call}`)]
  /** Every line of the server's journal, each as "<identifier>: <message>". */
  const journal = () =>
    readFileSync(at("journal"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.replace(/\t[^\t]*\t/, ": "))
  /** The units systemd has loaded. */
  const loaded = () => readdirSync(at("units")).filter((name) => name.endsWith(".service"))
  return { asRelease, following, asRoot, calls, journal, loaded, at }
}

/** Waits until `holds()` does, or fails the case with what `what()` says then. */
async function until(holds, what, ms = 15_000) {
  for (const start = Date.now(); !holds(); await new Promise((go) => setTimeout(go, 20)))
    if (Date.now() - start > ms) assert.fail(`${what()}, after ${ms} ms`)
}
/** The folder the switch script ran from, as it said, or undefined before it ran. */
const folderOf = (calls) =>
  calls
    .find((call) => call.startsWith("switch.sh "))
    ?.split(" from ")
    .at(-1)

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
  const folder = folderOf(stopped.calls())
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
  assert.match(
    calls().find((call) => call.startsWith("switch.sh ")),
    new RegExp(`^switch\\.sh ${NEW} ${BACKEND} ${STOREFRONT} from `)
  )
  assert.deepEqual(
    calls().filter((call) => call.startsWith("decoy ")),
    [],
    "it ran a program its own PATH doesn't name"
  )
})

test("as root, it starts the switch as a service of its own, which systemd runs apart from the connection, with the commit and the store's two digests and nothing else", (t) => {
  const { asRelease, calls } = server(t)
  const done = asRelease(WORDS.join(" "))
  assert.equal(done.status, 0, done.stderr)
  const started = calls().filter((call) => call.startsWith("systemd-run "))
  assert.equal(started.length, 1, calls().join("\n"))
  // It waits for the service's end, which alone gives its status.
  assert.match(started[0], new RegExp(`^systemd-run --wait .*--unit=${UNIT}-\\S+ `))
  // The command, after the options: bash, the switch script, the commit and the two digests.
  const [, ...command] = started[0].match(/ \/\S+\/bash (\S+) (\S+) (\S+) (\S+)$/) ?? []
  assert.deepEqual(command, [`${folderOf(calls())}/switch.sh`, NEW, BACKEND, STOREFRONT])
})

test("it shows the switch's lines from the journal, and none the switch keeps for the journal alone, then exits with the switch's status, a failure's too", (t) => {
  const says = `echo "== The settings"
    echo "switch: a refusal, the last line" >&2`
  const keeps = 'echo "a line of a failed step\'s log" | systemd-cat -t artisankatha-switch'
  for (const [switching, status] of [
    [`${says}\nexit 0`, 0],
    [`${keeps}\n${says}\nexit 3`, 3],
    // A switch a signal ends has no status of its own, and 255 is ssh's: the run would read it as
    // a connection that failed.
    [`${says}\nkill -KILL $$`, 1],
  ]) {
    const { asRelease, journal } = server(t, { switching })
    const done = asRelease(WORDS.join(" "))
    assert.equal(done.status, status, done.stderr)
    assert.match(done.stdout, /== The settings\nswitch: a refusal, the last line\n/, switching)
    assert.doesNotMatch(`${done.stdout}${done.stderr}`, /failed step/, switching)
    if (status === 3)
      assert.ok(journal().includes("artisankatha-switch: a line of a failed step's log"))
  }
})

/** Lines of a switch script: wait_for <file> waits until the case makes the file. */
const WAIT_FOR =
  'wait_for() { n=0; while [ ! -e "$1" ] && [ $n -lt 500 ]; do /bin/sleep 0.02; n=$((n + 1)); done; }'

/**
 * A deploy whose connection drops while its switch runs. The switch says its first line, waits until
 * the case drops the connection, then says another, which the program can no longer pass on, and
 * holds there until the case lets it end.
 */
async function dropped(t) {
  const running = server(t, {
    switching: (at) => `${WAIT_FOR}
      echo "== The settings"
      wait_for "${at("dropped")}"
      echo "== The store"
      wait_for "${at("end")}"
      echo "switch.sh ended" >>"${at("bin/calls.txt")}"`,
  })
  const deploy = running.following(WORDS.join(" "))
  await until(
    () => deploy.said().includes("== The settings"),
    () => deploy.said()
  )
  deploy.drop()
  writeFileSync(running.at("dropped"), "")
  return { ...running, ended: await deploy.ended, folder: folderOf(running.calls()) }
}

test("the switch's own service removes its folder once the switch ends, and the program's exit never does", async (t) => {
  const { ended, folder, loaded, calls, at } = await dropped(t)
  assert.notEqual(ended, 0)
  assert.ok(existsSync(path.join(folder, "switch.sh")), "the switch's files went with the program")
  assert.equal(loaded().length, 1)
  writeFileSync(at("end"), "")
  await until(
    () => loaded().length === 0,
    () => calls().join("\n")
  )
  assert.ok(!existsSync(folder), `${folder} is still there`)
})

test("a run that loses its connection mid-switch stops only the following: the switch goes on to its end, and nothing stops it", async (t) => {
  const { ended, loaded, calls, journal, at } = await dropped(t)
  // The program stopped once it could no longer pass the switch's lines on.
  assert.notEqual(ended, 0)
  assert.equal(loaded().length, 1, "the switch stopped with the program")
  writeFileSync(at("end"), "")
  await until(
    () => loaded().length === 0,
    () => calls().join("\n")
  )
  assert.ok(calls().includes("switch.sh ended"), calls().join("\n"))
  assert.ok(
    journal().some((line) => line.endsWith(": == The store")),
    journal().join("\n")
  )
  // systemd-run, which waits for the switch, ran to its end, and systemd was told nothing.
  await until(
    () => calls().some((call) => call.endsWith(" ended, as systemd-run saw")),
    () => calls().join("\n")
  )
  assert.deepEqual(
    calls().filter((call) => call.startsWith("systemctl ")),
    []
  )
})

test("a deploy that comes while a switch runs starts its own beside it, which waits for the first as switch.sh does, and shows its own lines alone", async (t) => {
  // switch.sh's lock, as a folder that only one switch at a time can make.
  const { following, calls, at } = server(t, {
    switching: (at) => `${WAIT_FOR}
      until mkdir "${at("lock")}" 2>/dev/null; do
        [ -n "\${waits:-}" ] || echo "== Another switch runs"
        waits=1
        /bin/sleep 0.02
      done
      echo "== The store, from $(dirname "$0")"
      wait_for "${at("end")}"
      echo "switch.sh from $(dirname "$0") ended" >>"${at("bin/calls.txt")}"
      rmdir "${at("lock")}"`,
  })
  const first = following(WORDS.join(" "))
  await until(
    () => first.said().includes("== The store"),
    () => first.said()
  )
  const second = following(WORDS.join(" "))
  await until(
    () => second.said().includes("== Another switch runs"),
    () => second.said()
  )
  writeFileSync(at("end"), "")
  assert.deepEqual([await first.ended, await second.ended], [0, 0], second.said())
  const [one, two] = calls()
    .filter((call) => call.startsWith("switch.sh "))
    .map((call) => call.split(" from ").at(-1))
  assert.notEqual(one, two)
  for (const [deploy, own, other] of [
    [first, one, two],
    [second, two, one],
  ]) {
    assert.ok(deploy.said().includes(`== The store, from ${own}\n`), deploy.said())
    assert.ok(!deploy.said().includes(other), deploy.said())
  }
  // The second's store came once the first had ended.
  assert.deepEqual(
    calls().filter((call) => /^switch\.sh from .* ended$/.test(call)),
    [`switch.sh from ${one} ended`, `switch.sh from ${two} ended`]
  )
  assert.ok(second.said().indexOf("== Another switch runs") < second.said().indexOf("== The store"))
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
