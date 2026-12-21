import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

// The release's workflow (ADR 0153), read as text: each job starts on a line with two spaces and its
// id, its keys sit four spaces in, and its steps are items six spaces in. A case runs a job's steps
// as GitHub's runner would, with bash, in a folder of its own, and with gh, docker and curl that only
// write down what they were asked, so it sees what the owner would: what ran, in what order, what
// was said, how it exited and what it handed on.

const ROOT = path.join(import.meta.dirname, "..")
const workflow = readFileSync(path.join(ROOT, ".github/workflows/release.yml"), "utf8")
const jobs = new Map(
  workflow
    .split(/^jobs:\n/m)[1]
    .split(/^(?= {2}[a-z][\w-]*:$)/m)
    .filter((block) => /^ {2}[a-z]/.test(block))
    .map((block) => [block.match(/^ {2}([\w-]+):$/m)[1], block])
)
/** The value of a job's own key, four spaces in, so never a key of one of its steps. */
const key = (id, name) => jobs.get(id)?.match(new RegExp(`^ {4}${name}: (.+)$`, "m"))?.[1]
/** The entries of a mapping `name:` that sits `indent` spaces into `text`, as name → raw value. */
function mapping(text, name, indent) {
  const block = text.match(new RegExp(`^ {${indent}}${name}:\\n((?: {${indent + 2}}.*\\n?)*)`, "m"))
  return Object.fromEntries(
    (block?.[1] ?? "")
      .split("\n")
      .map((line) => line.match(new RegExp(`^ {${indent + 2}}([\\w-]+): (.+)$`)))
      .filter(Boolean)
      .map(([, entry, value]) => [entry, value])
  )
}
/** A job's steps, in order: each one's name, id, run (its script, none for an action) and env. */
function stepsOf(id) {
  const [, list] = jobs.get(id).split(/^ {4}steps:\n/m)
  return list
    .split(/^(?= {6}- )/m)
    .filter((item) => item.startsWith("      - "))
    .map((item) => {
      const text = item.replace(/^ {6}- /, "        ")
      const value = (name) => text.match(new RegExp(`^ {8}${name}: (.+)$`, "m"))?.[1]
      let run = value("run")
      if (run === "|") {
        // The block runs to the first line with less indent than its own, blank lines aside.
        const lines = text.split(/^ {8}run: \|\n/m)[1].split("\n")
        const end = lines.findIndex(
          (line) => line.trim() !== "" && !line.startsWith(" ".repeat(10))
        )
        run = `${lines
          .slice(0, end === -1 ? undefined : end)
          .map((line) => line.slice(10))
          .join("\n")
          .trimEnd()}\n`
      }
      return {
        name: value("name"),
        id: value("id"),
        run,
        env: mapping(text, "env", 8),
      }
    })
}

const TOKEN = "token-of-the-run"
/** What GitHub's runner sets for every step, with the expressions a case's jobs read. */
const RUNNER = { "github.token": TOKEN, "github.repository": "sugchh/artisankatha" }

/** A folder of the case's own, gone when the case ends. */
function folder(t) {
  const made = mkdtempSync(path.join(tmpdir(), "release-workflow-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  return made
}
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
 * A value with its expressions read from the context. A step's output it never wrote is empty, as on
 * GitHub, and any other expression the context lacks is refused.
 */
const resolve = (raw, context, steps = []) =>
  raw.replace(/\$\{\{\s*(.+?)\s*\}\}/g, (_, expression) => {
    const [, step] = expression.match(/^steps\.([\w-]+)\.outputs\.[\w-]+$/) ?? []
    if (steps.includes(step)) return context[expression] ?? ""
    assert.ok(expression in context, `nothing gives ${expression}`)
    return context[expression]
  })
/** The outputs a step wrote to GITHUB_OUTPUT, in either of GitHub's two forms. */
function outputsIn(text) {
  const outputs = {}
  const lines = text.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const many = lines[i].match(/^([\w-]+)<<(.+)$/)
    if (many) {
      const end = lines.indexOf(many[2], i + 1)
      outputs[many[1]] = lines.slice(i + 1, end).join("\n")
      i = end
    } else if (lines[i].includes("=")) {
      const [, name, value] = lines[i].match(/^([\w-]+)=(.*)$/)
      outputs[name] = value
    }
  }
  return outputs
}

/**
 * Runs a job's steps in `cwd` as GitHub's runner does with `shell: bash`, skipping the actions,
 * which the case stands in for: a checkout is the folder. Each step sees the job's env and its own,
 * with their expressions read from `context`, and the outputs of the steps before it. The job stops
 * at the first step that fails. Gives how it exited, what it said, and the job's outputs.
 */
function runJob(id, { cwd, bin, context = {}, env = {} }) {
  const scratch = mkdtempSync(path.join(tmpdir(), "release-job-"))
  const known = { ...RUNNER, ...context }
  const runner = {
    // No git setting of this machine (a signing key, a hooks path) reaches the case's repository.
    PATH: `${bin}:${process.env.PATH}`,
    HOME: scratch,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: RUNNER["github.repository"],
    GITHUB_ACTOR: "sugchh",
    RUNNER_TEMP: scratch,
    ...env,
  }
  const jobEnv = mapping(jobs.get(id), "env", 4)
  let said = ""
  try {
    for (const [index, step] of stepsOf(id).entries()) {
      if (!step.run) continue
      const output = path.join(scratch, `output-${index}`)
      const script = path.join(scratch, `step-${index}.sh`)
      writeFileSync(output, "")
      writeFileSync(script, step.run)
      const stepEnv = Object.fromEntries(
        Object.entries({ ...jobEnv, ...step.env }).map(([name, raw]) => [name, resolve(raw, known)])
      )
      const ran = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", script], {
        cwd,
        env: { ...runner, ...stepEnv, GITHUB_OUTPUT: output },
        encoding: "utf8",
      })
      said += ran.stdout + ran.stderr
      if (ran.status !== 0) return { status: ran.status, said, outputs: {} }
      for (const [name, value] of Object.entries(outputsIn(readFileSync(output, "utf8"))))
        known[`steps.${step.id}.outputs.${name}`] = value
    }
    const outputs = Object.fromEntries(
      Object.entries(mapping(jobs.get(id), "outputs", 4)).map(([name, raw]) => [
        name,
        resolve(
          raw,
          known,
          stepsOf(id).map((step) => step.id)
        ),
      ])
    )
    return { status: 0, said, outputs }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/** A changelog in form, with an entry under each version given, newest first. */
const changelog = (...versions) =>
  [
    "# Changelog",
    "",
    "## [Unreleased]",
    ...versions.flatMap((version) => [
      "",
      `## [${version}] - 2026-12-21`,
      "",
      "### Added",
      "",
      `- What ${version} brings.`,
    ]),
    "",
  ].join("\n")

/**
 * main, on GitHub and in a checkout of it: a bare repository and a clone, whose commits each hold
 * the changelog given, oldest first. `git` runs in the clone.
 */
function main(t, ...changelogs) {
  const made = folder(t)
  const [github, checkout] = [path.join(made, "github.git"), path.join(made, "checkout")]
  const env = {
    PATH: process.env.PATH,
    HOME: made,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  }
  const git = (...args) =>
    execFileSync("git", args, { cwd: checkout, env, encoding: "utf8", stdio: "pipe" }).trim()
  execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", github], { env })
  execFileSync("git", ["clone", "--quiet", github, checkout], { env, stdio: "pipe" })
  for (const [index, text] of changelogs.entries()) {
    writeFileSync(path.join(checkout, "CHANGELOG.md"), text)
    git("add", "CHANGELOG.md")
    git("commit", "--quiet", "-m", `chore: commit ${index + 1}`)
  }
  git("push", "--quiet", "origin", "HEAD:main")
  /** A fresh checkout of main, as another job's runner makes. */
  const clone = (name) => {
    const fresh = path.join(made, name)
    execFileSync("git", ["clone", "--quiet", github, fresh], { env, stdio: "pipe" })
    return fresh
  }
  return { made, github, checkout, git, clone, sha: git("rev-parse", "HEAD") }
}
/** gh, standing in for GitHub: it holds the release tags given, and writes down every call. */
function github(bin, tags) {
  mkdirSync(bin, { recursive: true })
  writeFileSync(path.join(bin, "tags"), tags.map((tag) => `refs/tags/${tag}\n`).join(""))
  standIn(
    bin,
    "gh",
    // matching-refs lists the refs that start with the path after it.
    `case "$1 $2" in
  "api "*/git/matching-refs/*) grep "^refs/\${2#*/git/matching-refs/}" "${bin}/tags" || true ;;
esac`
  )
}

test("a push to main releases the changelog's newest version only when it has no tag and the push adds it", (t) => {
  assert.match(workflow, /^on:\n {2}push:\n {4}branches: \[main\]\n/m)
  const question = (tags, ...changelogs) => {
    const { made, checkout, sha } = main(t, ...changelogs)
    const bin = path.join(made, "bin")
    github(bin, tags)
    return { ...runJob("question", { cwd: checkout, bin, env: { GITHUB_SHA: sha } }), bin }
  }

  // The release pull request's merge: it adds 0.3.0, which has no tag yet.
  const release = question(["v0.1.0", "v0.2.0"], changelog("0.2.0"), changelog("0.3.0", "0.2.0"))
  assert.equal(release.status, 0, release.said)
  assert.deepEqual(release.outputs, { version: "0.3.0", previous: "0.2.0" })
  assert.ok(
    callsIn(release.bin).some((call) => call.includes("/git/matching-refs/tags/v0.3.0")),
    "GitHub is asked for the version's tag"
  )

  // An ordinary merge after the release: 0.3.0 has its tag, and the run ends quietly.
  const fix = (text) => text.replace("## [Unreleased]", "## [Unreleased]\n\n### Fixed\n\n- A fix.")
  const released = changelog("0.3.0", "0.2.0")
  const after = question(["v0.1.0", "v0.2.0", "v0.3.0"], released, fix(released))
  assert.equal(after.status, 0, after.said)
  assert.equal(after.outputs.version, "")
  assert.doesNotMatch(after.said, /::notice::/)

  // A merge after a release whose run stopped before its tag: GitHub holds v0.3.0-rc but no v0.3.0,
  // and the version isn't this push's to release, since its notes don't list this merge.
  const later = question(["v0.1.0", "v0.2.0", "v0.3.0-rc"], released, fix(released))
  assert.equal(later.status, 0, later.said)
  assert.equal(later.outputs.version, "")
  assert.match(later.said, /^::notice::.*v0\.3\.0 .*re-run/m)
})

/** What the question hands on for a push that releases 0.3.0, after 0.2.0. */
const RELEASING = {
  "needs.question.outputs.version": "0.3.0",
  "needs.question.outputs.previous": "0.2.0",
}
/**
 * The tag check's job, run in a checkout of `main` whose newest commit cuts `version`. The repo's
 * own changelog script writes the notes, and the tag check stands in, writing down the tag it was
 * asked about as the repository held it then, and passing it unless told to refuse.
 */
function checkTag(t, version, { refuse = false } = {}) {
  const repo = main(t, changelog("0.2.0"), changelog(version, "0.2.0"))
  const bin = path.join(repo.made, "bin")
  const scripts = path.join(repo.checkout, "scripts")
  mkdirSync(scripts)
  writeFileSync(
    path.join(scripts, "changelog.mjs"),
    readFileSync(path.join(ROOT, "scripts/changelog.mjs"))
  )
  writeFileSync(
    path.join(scripts, "check-release-tag.sh"),
    `echo "check-release-tag $* $GH_TOKEN $GH_REPO" >>"${bin}/calls.txt"
git cat-file tag "refs/tags/$1" >"${bin}/checked"
${refuse ? 'echo "::error::the tag check refuses it"; exit 1' : ""}\n`
  )
  mkdirSync(bin)
  const context = { ...RELEASING, "needs.question.outputs.version": version }
  return {
    ...repo,
    bin,
    ...runJob("tag-check", { cwd: repo.checkout, bin, context, env: { GITHUB_SHA: repo.sha } }),
  }
}

test("the tag is made in the runner from the version's notes and a line about the restart, and checked before anything is built", (t) => {
  assert.equal(key("tag-check", "needs"), "question")
  assert.equal(key("tag-check", "if"), "needs.question.outputs.version != ''")

  const checked = checkTag(t, "0.3.0")
  assert.equal(checked.status, 0, checked.said)
  // The check ran on the tag, with the run's token and the repository GitHub reads.
  assert.deepEqual(callsIn(checked.bin), [`check-release-tag v0.3.0 ${TOKEN} sugchh/artisankatha`])
  const tag = readFileSync(path.join(checked.bin, "checked"), "utf8")
  assert.match(tag, new RegExp(`^object ${checked.sha}\ntype commit\ntag v0\\.3\\.0\ntagger `))
  const [, message] = tag.split(/\n\n(.*)/s)
  const [notes, last] = message.split(/\n\n(?=[^\n]*\n$)/)
  assert.equal(notes, "Release 0.3.0\n\n### Added\n\n- What 0.3.0 brings.")
  assert.match(last, /^Deploying this release restarts the store\b.*\n$/)
  // The job hands on the very tag it checked.
  assert.equal(`${checked.outputs.tag}\n`, tag)

  const refused = checkTag(t, "0.3.0", { refuse: true })
  assert.notEqual(refused.status, 0)
  assert.match(refused.said, /^::error::the tag check refuses it$/m)
  assert.equal(refused.outputs.tag, undefined)
})

const BUILT = "3".repeat(40)
// The digests the registry gives the three images once they are pushed.
const DIGESTS = {
  backend: `sha256:${"b".repeat(64)}`,
  storefront: `sha256:${"5".repeat(64)}`,
  deploy: `sha256:${"d".repeat(64)}`,
}
/** production's public values, which the storefront's image is built with. */
const PRODUCTION = readFileSync(path.join(ROOT, "deploy/build/production.env"), "utf8")
  .split("\n")
  .filter((line) => line && !line.startsWith("#"))
  .map((line) => line.split(/=(.*)/s).slice(0, 2))
/**
 * The image job, run in a checkout that holds production's public values. Docker writes down what
 * it was asked, and the registry it reads gives each image its digest once pushed, or `registry`'s
 * answer; curl answers as GitHub's registry does a stranger, 401 unless `strangers` says otherwise.
 */
function buildImages(t, { registry = DIGESTS, strangers = {} } = {}) {
  const made = folder(t)
  const bin = path.join(made, "bin")
  mkdirSync(path.join(made, "deploy/build"), { recursive: true })
  writeFileSync(
    path.join(made, "deploy/build/production.env"),
    readFileSync(path.join(ROOT, "deploy/build/production.env"))
  )
  standIn(
    bin,
    "docker",
    `case "$*" in
  login*) cat >"${bin}/login" ;;
${Object.entries(registry)
  .map(
    ([name, digest]) =>
      `  "buildx imagetools inspect ghcr.io/sugchh/artisankatha-${name}:"*) echo "${digest}" ;;`
  )
  .join("\n")}
esac`
  )
  standIn(
    bin,
    "curl",
    `case "$*" in
${Object.entries(strangers)
  .map(([name, answer]) => `  *"repository:sugchh/artisankatha-${name}:pull"*) printf ${answer} ;;`)
  .join("\n")}
  *) printf 401 ;;
esac`
  )
  return {
    bin,
    ...runJob("images", { cwd: made, bin, context: RELEASING, env: { GITHUB_SHA: BUILT } }),
  }
}

test("one job builds the three images for amd64, each one manifest under the commit and the version, and hands on their digests", (t) => {
  assert.deepEqual(key("images", "needs"), "[question, tag-check]")
  const built = buildImages(t)
  assert.equal(built.status, 0, built.said)
  assert.deepEqual(built.outputs, {
    "backend-digest": DIGESTS.backend,
    "storefront-digest": DIGESTS.storefront,
    "deploy-digest": DIGESTS.deploy,
  })

  const ran = callsIn(built.bin)
  // Docker signs in to the registry with the run's token, given on stdin, never on a command line.
  assert.equal(ran[0], "docker login ghcr.io --username sugchh --password-stdin")
  assert.equal(readFileSync(path.join(built.bin, "login"), "utf8").trim(), TOKEN)
  assert.ok(ran.every((call) => !call.includes(TOKEN)))

  const builds = ran.filter((call) => call.startsWith("docker buildx build "))
  assert.equal(builds.length, 3)
  // The names the server pulls: compose.prod.yml's two, and the forced command's deploy image.
  const pulled = [
    ...readFileSync(path.join(ROOT, "deploy/compose.prod.yml"), "utf8").matchAll(
      /image: (ghcr\.io\/[\w/-]+):/g
    ),
    ...readFileSync(
      path.join(ROOT, "deploy/host/usr/local/sbin/artisankatha-release"),
      "utf8"
    ).matchAll(/(ghcr\.io\/[\w/-]+)@/g),
  ].map(([, name]) => name)
  const names = ["backend", "storefront", "deploy"].map(
    (app) => `ghcr.io/sugchh/artisankatha-${app}`
  )
  assert.deepEqual(pulled, names)
  for (const [index, name] of names.entries()) {
    const build = builds[index]
    for (const words of [
      "--platform linux/amd64 ",
      "--provenance=false",
      "--sbom=false",
      `-t ${name}:${BUILT} `,
      `-t ${name}:v0.3.0 `,
      "--push ",
      // The release before's layers, which its image carries with it.
      `--cache-from type=registry,ref=${name}:v0.2.0 `,
      "--cache-to type=inline ",
    ])
      assert.ok(build.includes(words), `${name}: ${words} in ${build}`)
    // Its digest is the registry's, read once the image is pushed.
    const read = ran.indexOf(
      `docker buildx imagetools inspect ${name}:${BUILT} --format {{.Manifest.Digest}}`
    )
    assert.ok(read > ran.indexOf(build), `${name}'s digest is read after its push`)
  }
  const [backend, storefront, deploy] = builds
  assert.match(backend, /-f apps\/backend\/Dockerfile .*--build-arg[ =]GIT_SHA=3{40} .* \.$/)
  assert.match(storefront, /-f apps\/storefront\/Dockerfile .*--build-arg[ =]GIT_SHA=3{40} .* \.$/)
  for (const [name, value] of PRODUCTION)
    assert.match(storefront, new RegExp(`--build-arg[ =]${name}=${value} `), name)
  assert.match(deploy, /-f deploy\/Dockerfile .* deploy$/)

  // A digest the registry doesn't give stops the run.
  const lost = buildImages(t, { registry: { ...DIGESTS, storefront: "" } })
  assert.notEqual(lost.status, 0)
  assert.match(lost.said, /storefront/)
})

test("the image job's last step stops the run unless a stranger gets a 401 for each of the three packages", (t) => {
  assert.equal(stepsOf("images").at(-1).name, "A stranger can pull none of the images")
  const built = buildImages(t)
  assert.equal(built.status, 0, built.said)
  assert.deepEqual(
    callsIn(built.bin).filter((call) => call.startsWith("curl ")),
    ["backend", "storefront", "deploy"].map(
      (name) =>
        `curl -s -o /dev/null -w %{http_code} https://ghcr.io/token?scope=repository:sugchh/artisankatha-${name}:pull`
    )
  )

  // A new package may start public, and one made public by hand reads 200: each is named.
  const open = buildImages(t, { strangers: { backend: 200, deploy: 200 } })
  assert.notEqual(open.status, 0)
  const errors = open.said.match(/^::error::.*$/gm)
  assert.equal(errors.length, 2, open.said)
  assert.match(errors[0], /artisankatha-backend .*200.*private/)
  assert.match(errors[1], /artisankatha-deploy .*200.*private/)
  assert.deepEqual(open.outputs, {})
})

/**
 * The tag job, run in a fresh checkout of main after the tag check's job: gh stands in for GitHub,
 * writing down each call and whether GitHub held the tag then.
 */
function pushTag(t, checked, version, name = "tagger") {
  const bin = path.join(checked.made, `${name}-bin`)
  standIn(
    bin,
    "gh",
    `git --git-dir="${checked.github}" rev-parse --quiet --verify "refs/tags/v${version}" >/dev/null &&
  echo "GitHub holds v${version}" >>"${bin}/calls.txt"`
  )
  const context = {
    ...RELEASING,
    "needs.question.outputs.version": version,
    "needs.tag-check.outputs.tag": checked.outputs.tag,
  }
  const cwd = checked.clone(name)
  return { bin, ...runJob("tag", { cwd, bin, context, env: { GITHUB_SHA: checked.sha } }) }
}

test("the tag goes up only once the images are in, the very tag that was checked, and then its GitHub release", (t) => {
  assert.equal(key("tag", "needs"), "[question, tag-check, images]")
  // No other job pushes a tag or makes a release, so a build that fails leaves neither.
  for (const id of jobs.keys())
    for (const step of stepsOf(id))
      if (id !== "tag") assert.doesNotMatch(step.run ?? "", /\bgit\b.*\bpush\b|gh release/, id)

  const checked = checkTag(t, "0.3.0")
  const tagged = pushTag(t, checked, "0.3.0")
  assert.equal(tagged.status, 0, tagged.said)
  const object = (dir) =>
    execFileSync("git", ["--git-dir", dir, "rev-parse", "refs/tags/v0.3.0"], { encoding: "utf8" })
  assert.equal(object(checked.github), object(path.join(checked.checkout, ".git")))
  assert.deepEqual(callsIn(tagged.bin), [
    "gh release create v0.3.0 --verify-tag --notes-from-tag --title v0.3.0 --prerelease",
    "GitHub holds v0.3.0",
  ])
  // A re-run of the job, after a release that GitHub refused, pushes the same tag again.
  const again = pushTag(t, checked, "0.3.0", "again")
  assert.equal(again.status, 0, again.said)

  // From 1.0.0 a release is no longer a pre-release.
  const live = pushTag(t, checkTag(t, "1.0.0"), "1.0.0")
  assert.equal(live.status, 0, live.said)
  assert.equal(
    callsIn(live.bin)[0],
    "gh release create v1.0.0 --verify-tag --notes-from-tag --title v1.0.0"
  )
})

// A job asks for no more than it uses: GitHub gives a job that names its permissions nothing else.
test("the workflow's token only reads by default, and each job asks for what it uses", () => {
  assert.deepEqual(mapping(workflow, "permissions", 0), { contents: "read" })
  const asked = Object.fromEntries(
    [...jobs.keys()].map((id) => [id, mapping(jobs.get(id), "permissions", 4)])
  )
  assert.deepEqual(asked, {
    question: { contents: "read" },
    // The tag check reads each commit's pull request and that pull request's check.
    "tag-check": { contents: "read", "pull-requests": "read", checks: "read" },
    // Only the image job writes packages, and only the tag job writes the repository.
    images: { contents: "read", packages: "write" },
    tag: { contents: "write" },
  })
  // Every line that sets permissions, at any level and in any spelling, is one of those.
  assert.equal(workflow.match(/^\s*["']?permissions["']?\s*:/gm).length, jobs.size + 1)
})

// Somebody else's code runs with the job's token. An action is pinned to a commit, since a tag can
// move, and is one of the two the check already runs, so the release adds none (ADR 0153).
test("every action is pinned to a commit and is one the check already uses, and no checkout keeps its token", () => {
  const ci = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8")
  const pinned = new Set(ci.match(/uses: \S+@[0-9a-f]{40}/g))
  const used = workflow.match(/uses:.*/g)
  assert.ok(used.length > 0)
  for (const line of used) assert.ok(pinned.has(line.replace(/ #.*/, "")), line)
  const checkouts = workflow.match(/uses: actions\/checkout@/g)
  assert.equal(workflow.match(/^ {10}persist-credentials: false$/gm).length, checkouts.length)
})

// Two releases never change the server at once. GitHub keeps one run waiting in a group and drops an
// older one that waits, but cancels none in progress unless told to.
test("every run waits in one line, and none cancels a run in progress", () => {
  assert.deepEqual(mapping(workflow, "concurrency", 0), {
    group: "release",
    "cancel-in-progress": "false",
  })
  assert.equal(workflow.match(/concurrency:/g).length, 1)
  assert.doesNotMatch(workflow, /cancel-in-progress: true/)
})

// ci-secrets.test.mjs forbids every secret and token to a workflow whose text names that event, in
// a comment too. The release needs its token, and the deploy will need its key.
test("the words for a pull request's event appear nowhere in the workflow", () => {
  assert.doesNotMatch(workflow, /pull_request/)
})

// GitHub writes an expression into a script before bash reads it, so text from a commit could run.
// Through env it is only ever a value. bash with pipefail is how these cases run each step.
test("every step's script runs in bash with pipefail, and takes what GitHub gives it only through env", () => {
  assert.match(workflow, /^defaults:\n {2}run:\n {4}shell: bash\n/m)
  assert.doesNotMatch(workflow, /^ {8}shell:/m)
  for (const id of jobs.keys())
    for (const step of stepsOf(id))
      assert.doesNotMatch(step.run ?? "", /\$\{\{/, `${id}: ${step.name}`)
})

// A build that hangs would spend the month's minutes.
test("every job ends within a limit of its own", () => {
  for (const id of jobs.keys()) assert.ok(Number(key(id, "timeout-minutes")) > 0, id)
})
