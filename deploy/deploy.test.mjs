import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import {
  chmodSync,
  copyFileSync,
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

// The deploy (ADRs 0148 and 0153): settings.sh and switch.sh on the server, and production's public
// values. Each script runs here in a folder of its own, with a docker that only writes down what it
// was asked, so a case sees what the operator would: what ran, in what order, what was said, and
// what the .env holds after.

const HERE = import.meta.dirname
const read = (file) => readFileSync(path.join(HERE, file), "utf8")
const OLD = "1".repeat(40)
const NEW = "2".repeat(40)
// The digests of NEW's two images, as its release pushed them.
const BACKEND = `sha256:${"b".repeat(64)}`
const STOREFRONT = `sha256:${"5".repeat(64)}`

const compose = read("compose.prod.yml")
const production = Object.fromEntries(
  read("build/production.env")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split(/=(.*)/s))
)
/** settings.sh's table: each setting's name, how the server gets it, and the rest of its row. */
const TABLE = read("settings.sh")
  .match(/<<'TABLE'\n([\s\S]*?)\nTABLE\n/)[1]
  .split("\n")
  .map((row) => row.split("|"))

// What only the operator has, each in the form its service gives it. The password holds what a shell
// and Compose would each read as something else.
const ANSWERS = {
  ORDER_ALERT_EMAIL: "orders@example.test",
  S3_ENDPOINT: `https://${"a".repeat(32)}.r2.cloudflarestorage.com`,
  S3_ACCESS_KEY_ID: "b".repeat(32),
  S3_SECRET_ACCESS_KEY: "c".repeat(64),
  SES_ACCESS_KEY_ID: `AKIA${"D".repeat(16)}`,
  SES_SECRET_ACCESS_KEY: "e/+E".repeat(10),
  GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "GOCSPX-made-up-for-this-test",
  TURNSTILE_SECRET_KEY: `0x${"4A".repeat(16)}`,
  SHIPROCKET_EMAIL: "api@example.test",
  SHIPROCKET_PASSWORD: 'pa$HOME "#\\ \\1&x',
  SENTRY_DSN_BACKEND: `https://${"3".repeat(32)}@o4511.ingest.de.sentry.io/1`,
  SENTRY_DSN_STOREFRONT: `https://${"4".repeat(32)}@o4511.ingest.sentry.io/2`,
  BACKUP_R2_ACCESS_KEY_ID: "1".repeat(32),
  BACKUP_R2_SECRET_ACCESS_KEY: "2".repeat(64),
  BACKUP_S3_ACCESS_KEY_ID: `AKIA${"F".repeat(16)}`,
  BACKUP_S3_SECRET_ACCESS_KEY: "g/+G".repeat(10),
  BACKUP_HEARTBEAT_URL: "https://heartbeat.example.test/made-up",
}
const ALL_ANSWERS = `${Object.values(ANSWERS).join("\n")}\n`

/** A folder that stands in for the server's, gone when the case ends. */
function folder(t) {
  const made = mkdtempSync(path.join(tmpdir(), "deploy-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  return made
}

/**
 * A command that writes down each call in calls.txt, with the commit Compose would run and, once
 * they are given, the digests of its two images, then runs the lines given.
 */
function standIn(bin, name, lines = "") {
  mkdirSync(bin, { recursive: true })
  const file = path.join(bin, name)
  const digests = "${BACKEND_DIGEST+ ${BACKEND_DIGEST:-by tag} ${STOREFRONT_DIGEST:-by tag}}"
  writeFileSync(
    file,
    `#!/bin/sh\necho "\${IMAGE_TAG:-no commit}${digests}: ${name} $*" >>"${bin}/calls.txt"\n${lines}\n`
  )
  chmodSync(file, 0o755)
}
/** How a stand-in writes down the images Compose runs: a commit's, by its digests or by its tag. */
const images = (sha, [backend, storefront] = ["by tag", "by tag"]) =>
  `${sha} ${backend} ${storefront}: `
/** The shell's own few settings, so no setting or key of yours reaches a script or a test's output. */
const shell = (extra = {}) => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => ["PATH", "HOME", "TMPDIR"].includes(name) || name.startsWith("DOCKER_")
    )
  ),
  ...extra,
})
const calls = (bin) => {
  try {
    return readFileSync(path.join(bin, "calls.txt"), "utf8").trim().split("\n")
  } catch {
    return []
  }
}

function settings(store, args = [], input = "") {
  copyFileSync(path.join(HERE, "settings.sh"), path.join(store, "settings.sh"))
  return spawnSync("bash", [path.join(store, "settings.sh"), ...args], {
    input,
    env: shell(),
    encoding: "utf8",
  })
}
const envOf = (store) =>
  Object.fromEntries(
    readFileSync(path.join(store, ".env"), "utf8")
      .trim()
      .split("\n")
      .map((line) => line.match(/^([A-Z0-9_]+)='(.*)'$/).slice(1))
  )

test("production's storefront is built with every public value its Dockerfile takes, for the addresses the server uses", () => {
  const taken = [
    ...readFileSync(path.join(HERE, "../apps/storefront/Dockerfile"), "utf8").matchAll(
      /^ARG (NEXT_PUBLIC_\w+)$/gm
    ),
  ].map(([, name]) => name)
  assert.deepEqual(Object.keys(production).sort(), taken.sort())
  assert.equal(production.NEXT_PUBLIC_SITE_URL, compose.match(/STOREFRONT_URL: .*(https:\S+)/)[1])
  const [, , media] = TABLE.find(([name]) => name === "S3_FILE_URL")
  assert.equal(production.NEXT_PUBLIC_MEDIA_URL, media)
  // Cloudflare's published test keys pass or fail every shopper.
  assert.doesNotMatch(production.NEXT_PUBLIC_TURNSTILE_SITE_KEY, /^[123]x0{10}/)
  // The tests build with a token of zeros, which counts for no site.
  assert.match(production.NEXT_PUBLIC_CF_BEACON_TOKEN, /^(?!0+$)[0-9a-f]{32}$/)
})

test("settings.sh knows every setting of .env.example but the Mac's own two", () => {
  const listed = [...read(".env.example").matchAll(/^([A-Z0-9_]+)=/gm)].map(([, name]) => name)
  const expected = listed.filter((name) => !name.startsWith("NEXT_PUBLIC_"))
  // COMPOSE_FILE is Compose's own setting: the Mac names its two files on the command line.
  assert.deepEqual(TABLE.map(([name]) => name).sort(), [...expected, "COMPOSE_FILE"].sort())
})

test("settings.sh asks for what only the operator has, makes the store's own secrets, and prints no secret", (t) => {
  const store = folder(t)
  const run = settings(store, [], ALL_ANSWERS)
  assert.equal(run.status, 0, run.stderr)
  const env = envOf(store)
  for (const [name, answer] of Object.entries(ANSWERS)) assert.equal(env[name], answer, name)
  const made = TABLE.filter(([, how]) => how === "hex").map(([name]) => name)
  for (const name of made) assert.match(env[name], /^[0-9a-f]{64}$/, name)
  assert.equal(new Set(made.map((name) => env[name])).size, made.length, "two secrets are the same")
  assert.equal(Buffer.from(env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY, "base64").length, 32)
  assert.equal(env.APP_ENV, "production")
  // Ordering opens later, with live keys: until then the store has none.
  assert.deepEqual(
    Object.keys(env).filter((name) => name.startsWith("RAZORPAY_")),
    []
  )
  assert.equal(statSync(path.join(store, ".env")).mode & 0o777, 0o600)
  const secrets = TABLE.filter(([, how]) => ["hex", "base64", "secret"].includes(how))
  for (const [name] of secrets)
    assert.ok(!`${run.stdout}${run.stderr}`.includes(env[name]), `${name} is printed`)
})

test("Compose reads each setting as it was typed, a $ and a quote in it too", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const config = execFileSync(
    "docker",
    ["compose", "-f", "compose.prod.yml", "--env-file", path.join(store, ".env")].concat([
      "config",
      "--format",
      "json",
    ]),
    { cwd: HERE, env: shell({ IMAGE_TAG: NEW }), encoding: "utf8" }
  )
  // Compose writes a $ as $$ in what it prints, so its output can be read back as a file.
  const { environment } = JSON.parse(config).services.backend
  assert.equal(environment.SHIPROCKET_PASSWORD.replaceAll("$$", "$"), ANSWERS.SHIPROCKET_PASSWORD)
})

test("settings.sh run again asks for nothing and changes nothing", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = readFileSync(path.join(store, ".env"), "utf8")
  const again = settings(store)
  assert.equal(again.status, 0, again.stderr)
  assert.equal(readFileSync(path.join(store, ".env"), "utf8"), before)
})

test("settings.sh asks again for a value in the wrong form, and goes on from where it stopped", (t) => {
  const store = folder(t)
  // The wrong half of the key first, then nothing more: the run stops at the next question.
  const stopped = settings(
    store,
    [],
    [ANSWERS.ORDER_ALERT_EMAIL, ANSWERS.S3_SECRET_ACCESS_KEY, `  ${ANSWERS.S3_ENDPOINT} `, ""].join(
      "\n"
    )
  )
  assert.notEqual(stopped.status, 0)
  assert.equal(envOf(store).S3_ENDPOINT, ANSWERS.S3_ENDPOINT)
  const rest = Object.values(ANSWERS).slice(2).join("\n")
  const finished = settings(store, [], `${rest}\n`)
  assert.equal(finished.status, 0, finished.stderr)
  assert.equal(envOf(store).SHIPROCKET_PASSWORD, ANSWERS.SHIPROCKET_PASSWORD)
})

test("settings.sh takes one setting by name: a new key asked for, or a value given, and no other", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = envOf(store)
  assert.equal(settings(store, ["S3_ACCESS_KEY_ID"], `${"f".repeat(32)}\n`).status, 0)
  assert.equal(settings(store, ["IMAGE_TAG", NEW]).status, 0)
  assert.deepEqual(envOf(store), { ...before, S3_ACCESS_KEY_ID: "f".repeat(32), IMAGE_TAG: NEW })
  const refused = {
    POSTGRES_PASSWORD: /Postgres keeps this one too/,
    S3_BUCKET: /this file's table/,
    NO_SUCH_SETTING: /no setting NO_SUCH_SETTING/,
  }
  for (const [name, why] of Object.entries(refused))
    assert.match(settings(store, [name]).stderr, why)
})

test("settings.sh makes a new secret of the store's own when it is named, and never shows it", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = envOf(store)
  const run = settings(store, ["JWT_SECRET"])
  const { JWT_SECRET } = envOf(store)
  assert.match(JWT_SECRET, /^[0-9a-f]{64}$/)
  assert.notEqual(JWT_SECRET, before.JWT_SECRET)
  assert.ok(!run.stdout.includes(JWT_SECRET))
})

test("settings.sh refuses a value that would make Compose read the file wrong", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = envOf(store)
  for (const value of ["it's one", "ends in \\"])
    assert.match(settings(store, ["SHIPROCKET_PASSWORD"], `${value}\n`).stderr, /make another/)
  assert.match(settings(store, ["IMAGE_TAG", "one\nJWT_SECRET=known"]).stderr, /make another/)
  assert.deepEqual(envOf(store), before)
})

/**
 * Runs switch.sh in a stand-in for the server's folder, as deploy would. `docker` is the lines its
 * stand-in runs, "$*" being what it was asked, and `backup` the lines of the backup's. `run` takes
 * a SHA, then a release's two digests, or a second word, "dump", which asks for a whole backup
 * before a commit new to the server, as root gives it. With `terminal: false` it runs as root runs
 * it when nobody is at a terminal, and the server's journal is the file `journal`.
 *
 * Root's half has kept the commit's own two files in its folder before it runs deploy's half, and
 * `run` keeps a stand-in of each where the case has none.
 *
 * `asRoot` runs it as root does on the server, from a folder of the commit's files, as release's
 * program copies them out of the deploy image (`files`). Root's half then runs deploy's half in the
 * server's folder, with nobody at a terminal, as when GitHub deploys a release. `keep` keeps a
 * release's two digests beside its commit's files, as root's half keeps them. `starting` starts root's
 * half and lets the case watch it as it runs: from release's folder, or by hand from the server's own
 * copy, as the operator runs it. With `locked`, another switch holds the server's lock for good.
 */
function switchTo(t, { set = {}, docker = "", backup = "", terminal = true, locked = false }) {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  for (const [name, value] of Object.entries(set)) settings(store, [name, value])
  // The backup has its own test. Here it only says that it ran, or fails when a case asks it to.
  const backupScript = `docker a whole backup\n${backup}\n`
  mkdirSync(path.join(store, "backup"))
  writeFileSync(path.join(store, "backup/backup.sh"), backupScript)
  const switchScript = read("switch.sh").replaceAll("/srv/artisankatha/production", store)
  const script = path.join(store, "switch.sh")
  writeFileSync(script, switchScript)
  const bin = path.join(store, "bin")
  // id says deploy, whoever runs the case, so this is deploy's half as on the server, root too.
  mkdirSync(bin)
  writeFileSync(path.join(bin, "id"), "#!/bin/sh\necho 1000\n")
  chmodSync(path.join(bin, "id"), 0o755)
  // A one-shot that kept the terminal's input would take the operator's next answer.
  standIn(bin, "docker", `case "$*" in *" run "*) [ -z "$(cat)" ] || exit 9 ;; esac\n${docker}`)
  standIn(bin, "systemd-cat", `cat >>"${store}/journal"`)
  const run = (...words) => {
    // Root's half has kept the commit's own two files beside its digests before it runs this half.
    const [sha] = words
    if (/^[0-9a-f]{40}$/.test(sha ?? "")) {
      mkdirSync(path.join(store, "commits", sha), { recursive: true })
      for (const file of ["compose.prod.yml", "Caddyfile"]) {
        const kept = path.join(store, "commits", sha, file)
        if (!existsSync(kept)) writeFileSync(kept, `${sha}'s ${file}\n`)
      }
    }
    return spawnSync("bash", [script, ...words], {
      input: "not for a container\n",
      env: shell({ PATH: `${bin}:${process.env.PATH}`, ...(terminal ? {} : { NO_TERMINAL: "1" }) }),
      encoding: "utf8",
    })
  }

  // What only the server has, for root's half. id says root until setpriv and env -i make the user
  // deploy. setpriv runs what follows as this same user, and install and systemctl only write down
  // what they were asked, but for the folder install makes. flock locks the file a descriptor holds
  // open, as flock(1) does with flock(2), so the lock goes with the last process that holds it.
  const rootBin = path.join(store, "root-bin")
  mkdirSync(rootBin)
  writeFileSync(
    path.join(rootBin, "id"),
    '#!/bin/sh\n[ "$USER" = deploy ] && echo 1000 || echo 0\n'
  )
  chmodSync(path.join(rootBin, "id"), 0o755)
  standIn(rootBin, "setpriv", 'while [ "${1#--}" != "$1" ]; do shift; done\nexec "$@"')
  standIn(rootBin, "install", 'for last; do :; done\nmkdir -p "$last"')
  standIn(rootBin, "systemctl")
  writeFileSync(path.join(rootBin, "flock.pl"), FLOCK)
  standIn(rootBin, "flock", locked ? "exit 1" : `exec perl "${rootBin}/flock.pl" "$@"`)
  const files = path.join(folder(t), "deploy")
  mkdirSync(path.join(files, "backup"), { recursive: true })
  for (const file of ["compose.prod.yml", "Caddyfile"])
    writeFileSync(path.join(files, file), `the release's ${file}\n`)
  copyFileSync(path.join(HERE, "settings.sh"), path.join(files, "settings.sh"))
  writeFileSync(path.join(files, "switch.sh"), switchScript)
  writeFileSync(path.join(files, "backup/backup.sh"), backupScript)
  const rootShell = shell({ PATH: `${rootBin}:${bin}:${process.env.PATH}` })
  const asRoot = (...words) =>
    spawnSync("bash", [path.join(files, "switch.sh"), ...words], {
      input: "",
      env: rootShell,
      encoding: "utf8",
    })
  const starting = (by, ...words) => {
    const from = { release: path.join(files, "switch.sh"), hand: script }[by]
    const running = spawn("bash", [from, ...words], {
      env: rootShell,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let said = ""
    for (const output of [running.stdout, running.stderr])
      output.setEncoding("utf8").on("data", (data) => (said += data))
    const ended = new Promise((resolve) => running.on("close", resolve))
    return { said: () => said, ended }
  }
  const keep = (sha, digests) => {
    mkdirSync(path.join(store, "commits", sha), { recursive: true })
    writeFileSync(path.join(store, "commits", sha, "digests"), `${digests.join(" ")}\n`)
  }

  /** What docker was asked, in order, each call by the words that name it. */
  const ran = () =>
    calls(bin).flatMap((call) => Object.keys(PARTS).filter((part) => PARTS[part].test(call)))
  return {
    store,
    run,
    asRoot,
    starting,
    keep,
    ran,
    calls: () => calls(bin),
    asked: () => calls(rootBin),
  }
}
/** flock(1)'s `flock [--nonblock | --timeout <seconds>] <descriptor>`, in Perl, which a Mac has too. */
const FLOCK = `use Fcntl qw(:flock);
my $fd = pop @ARGV;
my $wait = @ARGV ? ($ARGV[0] eq "--nonblock" ? 0 : $ARGV[1]) : -1;
open(my $held, ">&=", $fd) or exit 64;
exit(flock($held, LOCK_EX) ? 0 : 1) if $wait < 0;
my $until = time + $wait;
until (flock($held, LOCK_EX | LOCK_NB)) {
  exit 1 if time >= $until;
  select(undef, undef, undef, 0.05);
}
`
/** Waits until `holds()` does, or fails the case with what `what()` says then. */
async function until(holds, what, ms = 15_000) {
  for (const start = Date.now(); !holds(); await new Promise((go) => setTimeout(go, 20)))
    if (Date.now() - start > ms) assert.fail(`${what()}, after ${ms} ms`)
}
const PARTS = {
  "back up": / a whole backup$/,
  prune: / image prune /,
  pull: / pull /,
  "check a digest": / image inspect /,
  "check Caddy's rules": / run .*caddy validate/,
  migrate: / run .*-T migrate$/,
  "set the store up": / run .*setup-store\.js/,
  "start Admin": / up .*--wait backend$/,
  "start the shop": / up .*--wait storefront$/,
  "start Caddy": / up .*--no-deps caddy$/,
}
const RUNNING = { IMAGE_TAG: OLD, MEDUSA_PUBLISHABLE_KEY: "pk_made_up" }

/**
 * Docker after the pull: asked which image Compose runs for each of the store's services, then that
 * image's digests, it gives these two. As the real Compose does (compose.test.mjs), it names the
 * images of the services the one asked for depends on too, in no fixed order, and Docker knows an
 * image by one name alone.
 */
const PULLED = (backend, storefront) => `
ours() { echo "ghcr.io/sugchh/artisankatha-$1:$IMAGE_TAG@$2"; }
postgres="postgres:16-alpine@sha256:${"e".repeat(64)}" redis="redis:7-alpine@sha256:${"7".repeat(64)}"
case "$*" in
  *" config --images backend") printf '%s\\n' "$postgres" "$(ours backend "$BACKEND_DIGEST")" "$redis" ;;
  *" config --images storefront")
    printf '%s\\n' "$(ours storefront "$STOREFRONT_DIGEST")" "$postgres" "$redis" "$(ours backend "$BACKEND_DIGEST")" ;;
  "image inspect "*)
    for image; do :; done
    case "$image" in
      "$(ours backend "$BACKEND_DIGEST")") echo "ghcr.io/sugchh/artisankatha-backend@${backend}" ;;
      "$(ours storefront "$STOREFRONT_DIGEST")") echo "ghcr.io/sugchh/artisankatha-storefront@${storefront}" ;;
      *) echo "Error response from daemon: No such image: $image" >&2; exit 1 ;;
    esac ;;
esac`
/** OLD as its release left it: the .env names it and the digests of its two images. */
const OLD_RELEASE = {
  IMAGE_TAG: OLD,
  BACKEND_DIGEST: `sha256:${"a".repeat(64)}`,
  STOREFRONT_DIGEST: `sha256:${"4".repeat(64)}`,
}
/** The commit the .env names, and its digests. */
const named = (store) => {
  const { IMAGE_TAG, BACKEND_DIGEST, STOREFRONT_DIGEST } = envOf(store)
  return { IMAGE_TAG, BACKEND_DIGEST, STOREFRONT_DIGEST }
}

test("switch.sh pulls the new commit's images by their digests, checks them, migrates and starts it, and names it and its digests in the .env last", (t) => {
  const { store, run, keep, ran, calls } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: `${PULLED(BACKEND, STOREFRONT)}
      case "$*" in *"--no-deps caddy") grep -e IMAGE_TAG -e _DIGEST "$(dirname "$0")/../.env" >&2 ;; esac`,
  })
  keep(NEW, [BACKEND, STOREFRONT])
  const done = run(NEW, "dump")
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(ran(), [
    "prune",
    "pull",
    "check a digest",
    "check a digest",
    "check Caddy's rules",
    "migrate",
    "start the shop",
    "start Caddy",
  ])
  // Compose takes the commit and its digests from here: without them, the old one would go on under
  // the new name.
  for (const call of calls().slice(1))
    assert.ok(call.startsWith(images(NEW, [BACKEND, STOREFRONT])), call)
  for (const value of Object.values(OLD_RELEASE))
    assert.match(
      done.stderr,
      new RegExp(value),
      "the .env named the new commit before the store ran"
    )
  assert.deepEqual(named(store), {
    IMAGE_TAG: NEW,
    BACKEND_DIGEST: BACKEND,
    STOREFRONT_DIGEST: STOREFRONT,
  })
  assert.match(done.stdout, new RegExp(`runs ${NEW}, and ran ${OLD} before`))
  // Run again, as after a stop: the commit it names as the one before is never the one it runs.
  assert.doesNotMatch(run(NEW, "dump").stdout, /before/)
})

test("an image with another digest than its release's is refused, and the old commit runs on, named in the .env", (t) => {
  const { store, run, keep, ran } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: PULLED(BACKEND, `sha256:${"6".repeat(64)}`),
  })
  keep(NEW, [BACKEND, STOREFRONT])
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  assert.match(
    stopped.stderr,
    new RegExp(`storefront's image isn't ${STOREFRONT}.*nothing has changed`)
  )
  assert.deepEqual(ran(), ["prune", "pull", "check a digest", "check a digest"])
  assert.deepEqual(named(store), OLD_RELEASE)
})

test("root's half keeps a release's two digests beside its commit's files, and deploy's half pulls its images by them", (t) => {
  const { store, asRoot, ran, calls, asked } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: PULLED(BACKEND, STOREFRONT),
  })
  const done = asRoot(NEW, BACKEND, STOREFRONT)
  assert.equal(done.status, 0, done.stderr)
  const files = path.join(store, "commits", NEW)
  assert.equal(readFileSync(path.join(files, "digests"), "utf8"), `${BACKEND} ${STOREFRONT}\n`)
  // The commit's own files, kept beside its digests, are the ones the store runs from now on.
  for (const file of ["compose.prod.yml", "Caddyfile"])
    for (const kept of [path.join(files, file), path.join(store, file)])
      assert.equal(readFileSync(kept, "utf8"), `the release's ${file}\n`, kept)
  assert.deepEqual(ran(), [
    "prune",
    "pull",
    "check a digest",
    "check a digest",
    "check Caddy's rules",
    "migrate",
    "start the shop",
    "start Caddy",
  ])
  for (const call of calls().filter((call) => call.includes(": docker ")))
    assert.ok(call.startsWith(images(NEW, [BACKEND, STOREFRONT])), call)
  assert.deepEqual(named(store), {
    IMAGE_TAG: NEW,
    BACKEND_DIGEST: BACKEND,
    STOREFRONT_DIGEST: STOREFRONT,
  })
  // Deploy's half ran as deploy, and the server then starts the store with itself.
  assert.ok(
    asked().some((call) => / setpriv --reuid=deploy .*\/switch\.sh /.test(call)),
    asked().join("\n")
  )
  assert.match(asked().at(-1), / systemctl enable .*artisankatha-production\b/)
})

test("given the SHA alone, as when going back by hand, it runs the digests kept beside that commit's files", (t) => {
  const { store, run, keep, ran, calls } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: PULLED(BACKEND, STOREFRONT),
  })
  keep(NEW, [BACKEND, STOREFRONT])
  const done = run(NEW)
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(ran().slice(0, 4), ["prune", "pull", "check a digest", "check a digest"])
  for (const call of calls().slice(1))
    assert.ok(call.startsWith(images(NEW, [BACKEND, STOREFRONT])), call)
  assert.deepEqual(named(store), {
    IMAGE_TAG: NEW,
    BACKEND_DIGEST: BACKEND,
    STOREFRONT_DIGEST: STOREFRONT,
  })
})

test("a commit with no digests kept, as the Mac's deploy command left it, runs by its tag, whatever the one before ran", (t) => {
  const { store, run, ran, calls } = switchTo(t, { set: { ...RUNNING, ...OLD_RELEASE } })
  const done = run(NEW)
  assert.equal(done.status, 0, done.stderr)
  assert.ok(!ran().includes("check a digest"))
  // The .env's digests are OLD's: Compose would put them on NEW's tag, and run OLD's images.
  for (const call of calls().slice(1)) assert.ok(call.startsWith(images(NEW)), call)
  assert.deepEqual(named(store), { IMAGE_TAG: NEW, BACKEND_DIGEST: "", STOREFRONT_DIGEST: "" })
})

/** A server that has the store's database already: Docker lists its volume. */
const HAS_DATABASE =
  'case "$*" in "volume ls "*) echo artisankatha-production_postgres-data ;; esac'
/**
 * The database's volume, a folder beside the stand-in, as on a new server. Compose makes it, empty,
 * for the first one-shot, and Postgres sets it up, PG_VERSION first, when it starts for the
 * migrations. A one-shot of postgres runs its own command on the folder.
 */
const VOLUME = `
volume="$(dirname "$0")/postgres-data"
case "$*" in *" run "*) mkdir -p "$volume" ;; esac
case "$*" in
  "volume ls "*) [ ! -d "$volume" ] || echo artisankatha-production_postgres-data ;;
  *" run "*"-T migrate") echo 16 >"$volume/PG_VERSION" ;;
  *" run "*" postgres "*)
    while [ "$1" != postgres ]; do [ "$1" != --entrypoint ] || entry="$2"; shift; done
    shift
    for word; do shift; set -- "$@" "$(printf '%s' "$word" | sed "s|/var/lib/postgresql/data|$volume|g")"; done
    "$entry" "$@" ;;
esac`

test("a commit that never ran healthy here gets a whole backup before anything changes, and again when a stopped deploy is tried again", (t) => {
  const { run, ran } = switchTo(t, {
    set: RUNNING,
    docker: `${HAS_DATABASE}\ncase "$*" in *"-T migrate") exit 1 ;; esac`,
  })
  assert.notEqual(run(NEW, "dump").status, 0)
  assert.deepEqual(ran(), ["back up", "prune", "pull", "check Caddy's rules", "migrate"])
  // Its files are on the server now, and it has still never run healthy.
  assert.notEqual(run(NEW, "dump").status, 0)
  assert.equal(ran().filter((part) => part === "back up").length, 2)
})

test("a first deploy that stopped takes a whole backup when it is tried again, since its database is there by then", (t) => {
  const { store, run, ran } = switchTo(t, {
    // Postgres sets the database up for the first migration, and setup-store waits for the
    // warehouse.
    docker: `${VOLUME}
    case "$*" in
      *setup-store*)
        if [ -e "$(dirname "$0")/warehouse" ]; then echo '{"message":"MEDUSA_PUBLISHABLE_KEY=pk_0123abc"}'
        else echo '{"message":"Production has no warehouse, and setup-store never invents one."}'; exit 1; fi ;;
    esac`,
  })
  const backups = () => ran().filter((part) => part === "back up").length
  assert.notEqual(run(NEW, "dump").status, 0)
  assert.equal(backups(), 0, "a backup with no database")
  // The .env names NEW since the first try, and NEW has never run healthy.
  assert.notEqual(run(NEW, "dump").status, 0)
  assert.equal(backups(), 1)
  writeFileSync(path.join(store, "bin/warehouse"), "")
  const done = run(NEW, "dump")
  assert.equal(done.status, 0, done.stderr)
  assert.equal(backups(), 2)
  // It has run healthy now.
  assert.equal(run(NEW, "dump").status, 0)
  assert.equal(backups(), 2)
})

test("a first deploy that stopped before its migrations takes no backup when it is tried again: Compose made the database's volume, and Postgres never set it up", (t) => {
  const { store, run, ran } = switchTo(t, {
    docker: `${VOLUME}
    case "$*" in
      *"caddy validate"*) [ ! -e "$(dirname "$0")/refused" ] || exit 1 ;;
      *setup-store*) echo '{"message":"MEDUSA_PUBLISHABLE_KEY=pk_0123abc"}' ;;
    esac`,
  })
  const refused = path.join(store, "bin/refused")
  writeFileSync(refused, "")
  assert.notEqual(run(NEW, "dump").status, 0)
  assert.deepEqual(ran(), ["prune", "pull", "check Caddy's rules"])
  rmSync(refused)
  const done = run(NEW, "dump")
  assert.equal(done.status, 0, done.stderr)
  assert.ok(!ran().includes("back up"), "a backup with no database")
})

test("root's half asks deploy's half for the backup unless told no-backup, and says when nobody is at a terminal", (t) => {
  const { store, asRoot, ran } = switchTo(t, {
    set: RUNNING,
    docker: HAS_DATABASE,
    backup: "exit 1",
  })
  // With nobody at a terminal, deploy's half asks for nothing, and names the setting it lacks.
  without(store, ["S3_ENDPOINT"])
  const lacking = asRoot(NEW)
  assert.notEqual(lacking.status, 0)
  assert.match(lacking.stderr, /settings\.sh S3_ENDPOINT\n/)
  settings(store, ["S3_ENDPOINT", ANSWERS.S3_ENDPOINT])
  // On every switch, whether or not the commit's files came from outside.
  const stopped = asRoot(NEW)
  assert.notEqual(stopped.status, 0)
  assert.deepEqual(ran(), ["back up"])
  assert.equal(asRoot(NEW, "no-backup").status, 0, "no-backup took a backup")
  assert.equal(ran().filter((part) => part === "back up").length, 1)
})

test("a backup that fails changes nothing, and the command that deploys an urgent fix without one is said", (t) => {
  const { store, run, ran } = switchTo(t, { set: RUNNING, docker: HAS_DATABASE, backup: "exit 1" })
  const env = () => readFileSync(path.join(store, ".env"))
  const before = env()
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  assert.match(
    stopped.stderr,
    new RegExp(`without one: sudo bash \\S+/switch\\.sh ${NEW} no-backup\\n`)
  )
  assert.deepEqual(ran(), ["back up"])
  assert.deepEqual(env(), before)
  // Given no-backup, root leaves the word dump out, and the commit is deployed with no backup.
  assert.equal(run(NEW).status, 0)
  assert.equal(ran().filter((part) => part === "back up").length, 1)
})

test("with no terminal, a backup that fails keeps its lines in the server's journal, and the output says how to read them and how to deploy without one", (t) => {
  const { store, run, ran } = switchTo(t, {
    set: RUNNING,
    docker: HAS_DATABASE,
    backup:
      'echo "rclone: https://made-up.r2.cloudflarestorage.com/artisankatha-backups refused"; exit 1',
    terminal: false,
  })
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  assert.deepEqual(ran(), ["back up"])
  assert.doesNotMatch(
    `${stopped.stdout}${stopped.stderr}`,
    /cloudflarestorage|artisankatha-backups/
  )
  assert.match(readFileSync(path.join(store, "journal"), "utf8"), /artisankatha-backups refused/)
  assert.match(stopped.stderr, /no whole backup.*sudo journalctl -t artisankatha-switch\b/)
  assert.match(
    stopped.stderr,
    new RegExp(`without one: sudo bash \\S+/switch\\.sh ${NEW} no-backup\\n`)
  )
})

test("going back to a commit that ran takes no backup, so a broken store can always go back", (t) => {
  // The backup fails while the file broken is there.
  const { store, run, ran } = switchTo(t, {
    set: RUNNING,
    docker: HAS_DATABASE,
    backup: "[ ! -e broken ] || exit 1",
  })
  const broken = path.join(store, "broken")
  const backups = () => ran().filter((part) => part === "back up").length
  // OLD came from the Mac's deploy command, which kept no record: the .env naming it is enough.
  writeFileSync(broken, "")
  assert.equal(run(OLD, "dump").status, 0)
  assert.equal(backups(), 0)
  rmSync(broken)
  assert.equal(run(NEW, "dump").status, 0)
  assert.equal(backups(), 1)
  // Back to OLD, and forward to NEW again: each has run here.
  writeFileSync(broken, "")
  assert.equal(run(OLD, "dump").status, 0)
  assert.equal(run(NEW, "dump").status, 0)
  assert.equal(backups(), 1)
})

test("the first deploy has no database to back up", (t) => {
  const { run, ran } = switchTo(t, { set: RUNNING, backup: "exit 1" })
  assert.equal(run(NEW, "dump").status, 0)
  assert.ok(!ran().includes("back up"))
})

for (const [what, part, failing] of [
  ["a Caddyfile that Caddy refuses", "check Caddy's rules", "caddy validate"],
  ["a migration that fails", "migrate", "-T migrate"],
]) {
  test(`${what} leaves the old commit running, and named in the .env`, (t) => {
    const { store, run, ran } = switchTo(t, {
      set: RUNNING,
      docker: `case "$*" in *"${failing}"*) echo "the reason"; exit 1 ;; esac`,
    })
    const stopped = run(NEW)
    assert.notEqual(stopped.status, 0)
    assert.match(stopped.stderr, /the reason/)
    assert.equal(ran().at(-1), part)
    assert.equal(envOf(store).IMAGE_TAG, OLD)
  })
}

/** Takes these settings out of the .env, as a later commit's new ones would be missing. */
const without = (store, names) => {
  const env = path.join(store, ".env")
  const kept = readFileSync(env, "utf8")
    .split("\n")
    .filter((line) => !names.some((name) => line.startsWith(`${name}=`)))
  writeFileSync(env, kept.join("\n"))
}

test("with no terminal, every setting only the operator has that the server lacks is named with the command that sets it, and nothing changes", (t) => {
  const { store, run, calls } = switchTo(t, { set: RUNNING, docker: HAS_DATABASE, terminal: false })
  const lacking = ["S3_ENDPOINT", "GOOGLE_CLIENT_ID"]
  without(store, lacking)
  const before = readFileSync(path.join(store, ".env"))
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  for (const name of lacking)
    assert.match(stopped.stderr, new RegExp(`sudo -u deploy bash \\S+/settings\\.sh ${name}\\n`))
  // No backup, no pull, no question: Docker is never asked anything.
  assert.deepEqual(calls(), [])
  assert.deepEqual(readFileSync(path.join(store, ".env")), before)
})

test("with no terminal, a failed step's log stays in the server's journal, and the output says how to read it", (t) => {
  const { store, run, ran } = switchTo(t, {
    set: RUNNING,
    docker: `case "$*" in *"-T migrate") echo "postgres://artisankatha:the-password@postgres refused"; exit 1 ;; esac`,
    terminal: false,
  })
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  assert.equal(ran().at(-1), "migrate")
  assert.doesNotMatch(`${stopped.stdout}${stopped.stderr}`, /the-password/)
  assert.match(readFileSync(path.join(store, "journal"), "utf8"), /the-password@postgres refused/)
  assert.match(stopped.stderr, /sudo journalctl -t artisankatha-switch\b/)
  assert.equal(envOf(store).IMAGE_TAG, OLD)
})

/** The two files of a commit that the store runs from its folder. */
const FILES = ["compose.prod.yml", "Caddyfile"]
for (const [what, { docker = PULLED(BACKEND, STOREFRONT), backup = "", lacking = [] }] of [
  ["a setting the server lacks", { lacking: ["S3_ENDPOINT"] }],
  ["an image with another digest", { docker: PULLED(BACKEND, `sha256:${"6".repeat(64)}`) }],
  [
    "a backup that fails",
    { docker: `${PULLED(BACKEND, STOREFRONT)}\n${HAS_DATABASE}`, backup: "exit 1" },
  ],
  // Caddy checks the release's Caddyfile, so the release's files are in place by then.
  [
    "a Caddyfile that Caddy refuses",
    {
      docker: `${PULLED(BACKEND, STOREFRONT)}
        case "$*" in *"caddy validate"*) ! grep -q "the release's" "$(dirname "$0")/../Caddyfile" ;; esac`,
    },
  ],
  [
    "a migration that fails",
    { docker: `${PULLED(BACKEND, STOREFRONT)}\ncase "$*" in *"-T migrate") exit 1 ;; esac` },
  ],
]) {
  test(`${what} leaves the server's folder with the files of the commit that runs, so a restart brings it back as it was`, (t) => {
    const { store, asRoot, keep } = switchTo(t, {
      set: { ...RUNNING, ...OLD_RELEASE },
      docker,
      backup,
    })
    // OLD runs, from its own files, which root's half kept beside its digests.
    keep(OLD, [OLD_RELEASE.BACKEND_DIGEST, OLD_RELEASE.STOREFRONT_DIGEST])
    for (const file of FILES) {
      writeFileSync(path.join(store, "commits", OLD, file), `OLD's ${file}\n`)
      writeFileSync(path.join(store, file), `OLD's ${file}\n`)
    }
    without(store, lacking)
    const stopped = asRoot(NEW, BACKEND, STOREFRONT)
    assert.notEqual(stopped.status, 0)
    assert.match(stopped.stderr, /nothing has changed|still runs as it did/)
    for (const file of FILES)
      assert.equal(readFileSync(path.join(store, file), "utf8"), `OLD's ${file}\n`, file)
    assert.deepEqual(named(store), OLD_RELEASE)
  })
}

for (const [what, failing, container, before, kept] of [
  [
    "the storefront",
    "--wait storefront",
    "artisankatha-production-storefront-1",
    OLD_RELEASE,
    [OLD_RELEASE.BACKEND_DIGEST, OLD_RELEASE.STOREFRONT_DIGEST],
  ],
  ["the edge", "--no-deps caddy", "artisankatha-production-caddy-1", {}, undefined],
]) {
  const old = kept ? "a release, by its kept digests" : "from the Mac, by its tag"
  test(`when ${what} isn't healthy, the commit before (${old}) starts again with its own files, and the switch fails, naming both commits and the container`, (t) => {
    const { store, run, keep, ran, calls } = switchTo(t, {
      set: { ...RUNNING, ...before },
      docker: `${PULLED(BACKEND, STOREFRONT)}
        case "$*" in
          *"${failing}") [ "$IMAGE_TAG" != ${NEW} ] || exit 1 ;;
          *" ps "*) echo "artisankatha-production-backend-1 healthy"; echo "${container} unhealthy" ;;
        esac`,
    })
    // OLD's own files, and its digests if its release gave them, where root keeps them.
    const files = path.join(store, "commits", OLD)
    mkdirSync(files, { recursive: true })
    for (const file of ["compose.prod.yml", "Caddyfile"])
      writeFileSync(path.join(files, file), `OLD's ${file}\n`)
    if (kept) keep(OLD, kept)
    keep(NEW, [BACKEND, STOREFRONT])
    const stopped = run(NEW, "dump")
    assert.notEqual(stopped.status, 0)
    assert.match(stopped.stderr, new RegExp(`${container} isn't healthy on ${NEW}.* runs ${OLD}`))
    assert.deepEqual(ran().slice(-2), ["start the shop", "start Caddy"])
    for (const call of calls().slice(-2)) assert.ok(call.startsWith(images(OLD, kept)), call)
    for (const file of ["compose.prod.yml", "Caddyfile"])
      assert.equal(readFileSync(path.join(store, file), "utf8"), `OLD's ${file}\n`)
    // The .env still names OLD, with its digests if it has any.
    const env = envOf(store)
    for (const [name, value] of Object.entries({ ...RUNNING, ...before }))
      assert.equal(env[name], value, name)
  })
}

test("on a first deploy a container that isn't healthy has nothing to go back to, and is said", (t) => {
  const { run, ran } = switchTo(t, {
    set: { MEDUSA_PUBLISHABLE_KEY: "pk_made_up" },
    docker: `case "$*" in *"--wait storefront") exit 1 ;; esac`,
  })
  const stopped = run(NEW)
  assert.notEqual(stopped.status, 0)
  assert.match(stopped.stderr, /a container isn't healthy: docker compose ps names it/)
  assert.equal(ran().filter((part) => part === "start the shop").length, 1)
})

test("the first deploy opens Admin alone until the warehouse is there, then the shop", (t) => {
  const { store, run, ran } = switchTo(t, {
    docker: `case "$*" in *setup-store*)
      if [ -e "$(dirname "$0")/warehouse" ]; then echo '{"message":"a key pk_old, then MEDUSA_PUBLISHABLE_KEY=pk_0123abc"}'
      else echo '{"message":"Production has no warehouse, and setup-store never invents one."}'; exit 1; fi ;; esac`,
  })
  const first = run(NEW)
  assert.notEqual(first.status, 0)
  assert.match(first.stdout, /Production has no warehouse/)
  assert.deepEqual(ran().slice(-3), ["set the store up", "start Admin", "start Caddy"])
  assert.ok(!ran().includes("start the shop"))
  // The operator's next command is Compose's, which runs nothing while the .env names no commit.
  assert.equal(envOf(store).IMAGE_TAG, NEW)

  writeFileSync(path.join(store, "bin/warehouse"), "")
  const second = run(NEW)
  assert.equal(second.status, 0, second.stderr)
  assert.equal(envOf(store).MEDUSA_PUBLISHABLE_KEY, "pk_0123abc")
  assert.deepEqual(ran().slice(-3), ["set the store up", "start the shop", "start Caddy"])
})

/**
 * A deploy of NEW runs, and holds at its migrations until the case lets them end. Meanwhile a second
 * switch starts, as `by` starts it with these words. Each one's stand-ins write down their calls in
 * one list, so the order says whether the two ever ran together.
 */
async function whileOneRuns(t, by, words) {
  const server = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: `${PULLED(BACKEND, STOREFRONT)}
      gate="$(dirname "$0")/../gate" n=0
      case "$*" in *"-T migrate") while [ ! -e "$gate" ] && [ $n -lt 400 ]; do sleep 0.05; n=$((n + 1)); done ;; esac`,
  })
  const { store, starting, ran, calls, asked } = server
  // The server has OLD's files, as the deploy that put it there left them.
  mkdirSync(path.join(store, "commits", OLD), { recursive: true })
  for (const file of ["compose.prod.yml", "Caddyfile"])
    writeFileSync(path.join(store, "commits", OLD, file), `OLD's ${file}\n`)
  const first = starting("release", NEW, BACKEND, STOREFRONT)
  await until(
    () => ran().includes("migrate"),
    () => "the first switch never reached its migrations"
  )
  const second = starting(by, ...words)
  // It says it waits before it asks for the lock, so the count starts once it has asked.
  await until(
    () => asked().some((call) => / flock --timeout /.test(call)),
    () => `the second switch never waited for the lock: ${second.said()}`
  )
  // The second does nothing while the first runs.
  const [done, told] = [calls().length, asked().length]
  await new Promise((go) => setTimeout(go, 300))
  assert.deepEqual(
    [calls().length, asked().length],
    [done, told],
    "the second switch ran beside the first"
  )
  writeFileSync(path.join(store, "gate"), "")
  return { ...server, first: await first.ended, second: await second.ended, said: second.said() }
}
/** What one whole switch of NEW asks Docker for, the server having its two images by digest. */
const SWITCHED = [
  "prune",
  "pull",
  "check a digest",
  "check a digest",
  "check Caddy's rules",
  "migrate",
  "start the shop",
  "start Caddy",
]

test("a switch that starts while another runs, as a deploy tried again would, waits for it to end and says so: two never run at once", async (t) => {
  const { first, second, said, ran, store } = await whileOneRuns(t, "release", [
    NEW,
    BACKEND,
    STOREFRONT,
  ])
  assert.deepEqual([first, second], [0, 0], said)
  assert.match(said, /another switch runs on this server.*waits up to 15 minutes/i)
  assert.deepEqual(ran(), [...SWITCHED, ...SWITCHED])
  assert.deepEqual(named(store), {
    IMAGE_TAG: NEW,
    BACKEND_DIGEST: BACKEND,
    STOREFRONT_DIGEST: STOREFRONT,
  })
})

test("going back by hand while a deploy runs waits for the deploy to end too", async (t) => {
  // OLD came from the Mac: the server has its files, and no digests.
  const { first, second, said, ran, store } = await whileOneRuns(t, "hand", [OLD])
  assert.deepEqual([first, second], [0, 0], said)
  assert.match(said, /another switch runs on this server/i)
  assert.deepEqual(ran(), [
    ...SWITCHED,
    "prune",
    "pull",
    "check Caddy's rules",
    "migrate",
    "start the shop",
    "start Caddy",
  ])
  assert.equal(named(store).IMAGE_TAG, OLD)
})

test("a switch waits a quarter of an hour at most for another, then changes nothing and says what it waited for", (t) => {
  const { store, asRoot, ran, asked } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: PULLED(BACKEND, STOREFRONT),
    locked: true,
  })
  const stopped = asRoot(NEW, BACKEND, STOREFRONT)
  assert.notEqual(stopped.status, 0)
  assert.match(stopped.stdout, /another switch runs on this server/i)
  assert.match(stopped.stderr, /still runs .*15 minutes.*changed nothing.*journalctl/)
  assert.match(asked().at(-1), / flock --timeout 900 9$/)
  assert.ok(!asked().some((call) => / (setpriv|install|systemctl) /.test(call)), asked().join("\n"))
  assert.deepEqual(ran(), [])
  assert.ok(!existsSync(path.join(store, "commits", NEW)), "it made the commit's folder")
  assert.deepEqual(named(store), OLD_RELEASE)
})

test("switch.sh refuses anything but a whole SHA and two digests, or the SHA alone with or without no-backup, before it does anything", (t) => {
  const { store, asRoot, ran, asked } = switchTo(t, { set: RUNNING })
  for (const words of [
    [""],
    ["main"],
    [NEW.slice(0, 7)],
    [`${NEW}; reboot`],
    [NEW, BACKEND],
    [NEW, "no_backup"],
    [NEW, "dump"],
    [NEW, BACKEND, "latest"],
    [NEW, BACKEND, STOREFRONT.slice(0, -1)],
    [NEW, BACKEND, `${STOREFRONT}; reboot`],
    [NEW, BACKEND, STOREFRONT, "no-backup"],
  ]) {
    const refused = asRoot(...words)
    assert.notEqual(refused.status, 0, words.join(" "))
    assert.match(refused.stderr, /whole SHA, .*digests.* no-backup /, words.join(" "))
  }
  assert.deepEqual(ran(), [])
  assert.deepEqual(asked(), [])
  assert.ok(!existsSync(path.join(store, "commits")), "it made the commit's folder")
})

test("deploy's half takes only what root's half gives it, the SHA and dump, and refuses the rest before it does anything", (t) => {
  const { run, ran } = switchTo(t, { set: RUNNING })
  for (const words of [
    [],
    ["main", "dump"],
    [NEW, "no-backup"],
    [NEW, "dump", "dump"],
    [NEW, BACKEND, STOREFRONT],
  ]) {
    const refused = run(...words)
    assert.notEqual(refused.status, 0, words.join(" "))
    assert.match(refused.stderr, /deploy's half takes .*from root's half/, words.join(" "))
  }
  assert.deepEqual(ran(), [])
})

test("digests kept beside a commit's files in any other form are refused before anything changes", (t) => {
  const { store, run, keep, ran } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: PULLED(BACKEND, STOREFRONT),
  })
  for (const digests of [
    [BACKEND],
    [BACKEND, "latest"],
    [BACKEND, STOREFRONT, BACKEND],
    [`${BACKEND};reboot`, STOREFRONT],
  ]) {
    keep(NEW, digests)
    const refused = run(NEW, "dump")
    assert.notEqual(refused.status, 0, digests.join(" "))
    assert.match(refused.stderr, new RegExp(`commits/${NEW}/digests holds `), digests.join(" "))
  }
  assert.deepEqual(ran(), [])
  assert.deepEqual(named(store), OLD_RELEASE)
})

test("going back refuses the commit before's digests in any other form, and starts nothing with them", (t) => {
  const { store, run, keep, ran } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: `${PULLED(BACKEND, STOREFRONT)}
      case "$*" in *"--wait storefront") [ "$IMAGE_TAG" != ${NEW} ] || exit 1 ;; esac`,
  })
  const files = path.join(store, "commits", OLD)
  mkdirSync(files, { recursive: true })
  for (const file of ["compose.prod.yml", "Caddyfile"])
    writeFileSync(path.join(files, file), `OLD's ${file}\n`)
  keep(OLD, [OLD_RELEASE.BACKEND_DIGEST, "latest"])
  keep(NEW, [BACKEND, STOREFRONT])
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  assert.match(stopped.stderr, new RegExp(`commits/${OLD}/digests holds `))
  assert.equal(ran().filter((part) => part === "start the shop").length, 1)
})

test("the Mac has no deploy command, and only the records of the past name it", () => {
  // GitHub deploys a release, and nothing else reaches the server (ADR 0153). The ADRs and the
  // changelog's released sections tell how it was before, and every other guide, script and
  // workflow says how it is now.
  const root = path.join(HERE, "..")
  const named = /\bdeploy\.sh\b/
  /** Every file under these folders of the repo, as a path from its root, but a settings file. */
  const under = (...folders) =>
    folders
      .flatMap((folder) =>
        readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
      )
      .filter((entry) => entry.isFile() && !entry.name.startsWith(".env"))
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
  const files = [
    ...readdirSync(root).filter((file) => file.endsWith(".md") && file !== "CHANGELOG.md"),
    ...under("deploy", "scripts", ".githooks", ".github", "docs").filter(
      (file) => !file.startsWith("docs/adr/")
    ),
  ]
  assert.deepEqual(
    files.filter(
      (file) => named.test(file) || named.test(readFileSync(path.join(root, file), "utf8"))
    ),
    []
  )
  // The changelog's header and [Unreleased], before its first release.
  const [unreleased] = readFileSync(path.join(root, "CHANGELOG.md"), "utf8").split(/^## \[\d/m)
  assert.doesNotMatch(unreleased, named)
})
