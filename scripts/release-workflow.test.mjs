import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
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
 * GitHub, and any other expression the context lacks is refused. `a || b` is the first of them that
 * isn't empty, as GitHub reads it.
 */
const resolve = (raw, context, steps = []) =>
  raw.replace(/\$\{\{\s*(.+?)\s*\}\}/g, (_, expression) => {
    const values = expression.split(/\s*\|\|\s*/).map((operand) => {
      const [, step] = operand.match(/^steps\.([\w-]+)\.outputs\.[\w-]+$/) ?? []
      if (steps.includes(step)) return context[operand] ?? ""
      assert.ok(operand in context, `nothing gives ${operand}`)
      return context[operand]
    })
    return values.find((value) => value !== "") ?? ""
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
 * which the case stands in for: a checkout is the folder. Each step sees the workflow's env, the
 * job's and its own, with their expressions read from `context`, and the outputs of the steps
 * before it. The job stops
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
  const jobEnv = { ...mapping(workflow, "env", 0), ...mapping(jobs.get(id), "env", 4) }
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

// A version is in one form wherever the workflow reads one, the changelog's: no part starts with a
// zero but 0 itself. The three packages are named in one place too.
test("the workflow's env alone gives a version's form and the three packages, and every job reads a version as the changelog writes one", (t) => {
  for (const id of jobs.keys())
    for (const step of stepsOf(id)) {
      assert.doesNotMatch(step.run ?? "", /\[0-9\]\+|\[1-9\]\[0-9\]\*/, `${id}: ${step.name}`)
      assert.doesNotMatch(step.run ?? "", /backend storefront deploy/, `${id}: ${step.name}`)
    }

  // The question: 0.03.0 is no version, so 0.2.0 is the newest, and it has its tag.
  const { made, checkout, sha } = main(t, changelog("0.2.0"), changelog("0.03.0", "0.2.0"))
  const bin = path.join(made, "bin")
  github(bin, ["v0.2.0"])
  const asked = runJob("question", { cwd: checkout, bin, env: { GITHUB_SHA: sha } })
  assert.equal(asked.status, 0, asked.said)
  assert.equal(asked.outputs.version, "", asked.said)

  // The tidying: v01.0.0 is no release's tag, so the version that holds it alone stays, and so do
  // the 30 releases.
  const tidied = tidy(t, {
    backend: [versions(99, "v01.0.0"), ...releases(100, 1, 30)],
    storefront: [],
    deploy: [],
  })
  assert.equal(tidied.status, 0, tidied.said)
  assert.deepEqual(
    callsIn(tidied.bin).filter((call) => call.startsWith("gh api --method DELETE ")),
    []
  )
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
 * The image job, run in a checkout that holds production's public values, or the `production` given.
 * Docker writes down what it was asked, and the storefront's build each of its words on a line of
 * storefront-words. The registry it reads gives each image its digest once pushed, or `registry`'s
 * answer; curl answers as GitHub's registry does a stranger, 401 unless `strangers` says otherwise.
 */
function buildImages(t, { registry = DIGESTS, strangers = {}, production } = {}) {
  const made = folder(t)
  const bin = path.join(made, "bin")
  mkdirSync(path.join(made, "deploy/build"), { recursive: true })
  writeFileSync(
    path.join(made, "deploy/build/production.env"),
    production ?? readFileSync(path.join(ROOT, "deploy/build/production.env"))
  )
  standIn(
    bin,
    "docker",
    `case "$*" in
  login*) cat >"${bin}/login" ;;
  "buildx build "*" apps/storefront/Dockerfile "*) printf '%s\\n' "$@" >"${bin}/storefront-words" ;;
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

test("each of production's public values reaches the storefront's build as one word, as it is written", (t) => {
  const built = buildImages(t, {
    production:
      "# A comment\nNEXT_PUBLIC_SITE_URL=https://artisankatha.com\nNEXT_PUBLIC_NOTE=two words *\n",
  })
  assert.equal(built.status, 0, built.said)
  const words = readFileSync(path.join(built.bin, "storefront-words"), "utf8").split("\n")
  for (const word of [
    "--build-arg=NEXT_PUBLIC_SITE_URL=https://artisankatha.com",
    "--build-arg=NEXT_PUBLIC_NOTE=two words *",
  ])
    assert.ok(words.includes(word), words.join("\n"))
  assert.ok(!words.some((word) => word.includes("comment")))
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

// The secrets the deploy job reads, as the repository holds them: the private half of release's key,
// the server's address, and the server's own host key, as /etc/ssh/ssh_host_ed25519_key.pub has it.
const ADDRESS = "203.0.113.7"
const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOnlyTheServerHoldsThisKey root@artisankatha"
const SECRETS = {
  "secrets.RELEASE_SSH_KEY": "the private half of release's key\non two lines",
  "secrets.SERVER_ADDRESS": ADDRESS,
  "secrets.SERVER_HOST_KEY": HOST_KEY,
}
/** What a release's run hands the deploy. The button's job was skipped, so its outputs are empty. */
const RELEASED = {
  "needs.tag.outputs.commit": BUILT,
  "needs.images.outputs.backend-digest": DIGESTS.backend,
  "needs.images.outputs.storefront-digest": DIGESTS.storefront,
  "needs.images.outputs.deploy-digest": DIGESTS.deploy,
  "needs.button.outputs.commit": "",
  "needs.button.outputs.backend-digest": "",
  "needs.button.outputs.storefront-digest": "",
  "needs.button.outputs.deploy-digest": "",
}
/** What the button's run hands the deploy, for an earlier release. The release's jobs were skipped. */
const EARLIER = "4".repeat(40)
const EARLIER_DIGESTS = [
  `sha256:${"1".repeat(64)}`,
  `sha256:${"2".repeat(64)}`,
  `sha256:${"3".repeat(64)}`,
]
const PRESSED = {
  ...Object.fromEntries(Object.keys(RELEASED).map((name) => [name, ""])),
  "needs.button.outputs.commit": EARLIER,
  "needs.button.outputs.backend-digest": EARLIER_DIGESTS[0],
  "needs.button.outputs.storefront-digest": EARLIER_DIGESTS[1],
  "needs.button.outputs.deploy-digest": EARLIER_DIGESTS[2],
}
/**
 * The deploy job, with an ssh that writes down each word it was given, keeps a copy of the key and
 * the known hosts it was pointed at, prints the lines `says` gives as the server's, and exits as the
 * server would: 0 once the switch is done.
 */
function deploy(t, { context = {}, exit = 0, says = "" } = {}) {
  const made = folder(t)
  const bin = path.join(made, "bin")
  standIn(
    bin,
    "ssh",
    `printf '%s\\n' "$@" >"${bin}/words"
for word; do
  case "$last" in -i) cp -p "$word" "${bin}/key" ;; esac
  case "$word" in UserKnownHostsFile=*) cp "\${word#*=}" "${bin}/known_hosts" ;; esac
  last="$word"
done
[ ! -e "${bin}/says" ] || cat "${bin}/says"
exit ${exit}`
  )
  if (says) writeFileSync(path.join(bin, "says"), `${says}\n`)
  const all = { ...SECRETS, ...RELEASED, ...context }
  const words = () => readFileSync(path.join(bin, "words"), "utf8").trimEnd().split("\n")
  return { bin, words, ...runJob("deploy", { cwd: made, bin, context: all }) }
}
/** ssh's options, from the words before its destination, as [option, value] pairs. */
function optionsOf(words) {
  const options = []
  for (let i = 0; i < words.length; i++)
    options.push(["-F", "-i", "-o"].includes(words[i]) ? [words[i], words[++i]] : [words[i]])
  return options
}

test("the deploy sends the release's commit and its three digests to the server as release, and nothing else", (t) => {
  assert.equal(key("deploy", "needs"), "[images, tag, button]")
  // The commit is the one the release's tag names, which the tag job hands on.
  const checked = checkTag(t, "0.3.0")
  assert.equal(pushTag(t, checked, "0.3.0").outputs.commit, checked.sha)

  const sent = deploy(t)
  assert.equal(sent.status, 0, sent.said)
  assert.equal(callsIn(sent.bin).length, 1, "ssh runs once")
  const words = sent.words()
  assert.equal(words.at(-1), [BUILT, DIGESTS.backend, DIGESTS.storefront, DIGESTS.deploy].join(" "))
  assert.equal(words.at(-2), `release@${ADDRESS}`)
  // Its options are these alone: nothing on its input (-n), no settings file that could add to what
  // it sends (-F none), the key, and six settings.
  const options = optionsOf(words.slice(0, -2))
  const said = Object.fromEntries(
    options.filter(([option]) => option === "-o").map(([, value]) => value.split(/=(.*)/s))
  )
  const others = Object.fromEntries(options.filter(([option]) => option !== "-o"))
  assert.deepEqual(Object.keys(others).sort(), ["-F", "-i", "-n"])
  assert.equal(others["-F"], "none")
  assert.deepEqual(Object.keys(said).sort(), [
    "BatchMode",
    "GlobalKnownHostsFile",
    "IdentitiesOnly",
    "ServerAliveInterval",
    "StrictHostKeyChecking",
    "UserKnownHostsFile",
  ])
  // It never waits for an answer, and talks only to the server whose host key the repository holds:
  // it reads no host key of the runner's own, and offers no key but release's.
  assert.equal(said.BatchMode, "yes")
  assert.equal(said.StrictHostKeyChecking, "yes")
  assert.equal(said.GlobalKnownHostsFile, "/dev/null")
  assert.equal(said.IdentitiesOnly, "yes")
  assert.equal(readFileSync(path.join(sent.bin, "known_hosts"), "utf8"), `${ADDRESS} ${HOST_KEY}\n`)
  // The key, in a file only the runner's user can read.
  assert.equal(
    readFileSync(path.join(sent.bin, "key"), "utf8"),
    `${SECRETS["secrets.RELEASE_SSH_KEY"]}\n`
  )
  assert.equal(statSync(path.join(sent.bin, "key")).mode & 0o777, 0o600)
  // A deploy can be quiet for minutes. ssh asks the server for an answer after each quiet while, so
  // no network on the way drops the connection.
  assert.ok(Number(said.ServerAliveInterval) > 0 && Number(said.ServerAliveInterval) <= 60)
  assert.deepEqual(sent.outputs, { commit: BUILT })

  // The button's run sends the release it read.
  const pressed = deploy(t, { context: PRESSED })
  assert.equal(pressed.status, 0, pressed.said)
  assert.equal(pressed.words().at(-1), [EARLIER, ...EARLIER_DIGESTS].join(" "))
  assert.deepEqual(pressed.outputs, { commit: EARLIER })
})

test("a deploy that can't reach the server, or that the server stops, fails the run and says why", (t) => {
  // A secret the repository lacks is empty. Each one lacking is named, and nothing is sent.
  const lacking = deploy(t, {
    context: { "secrets.RELEASE_SSH_KEY": "", "secrets.SERVER_HOST_KEY": "" },
  })
  assert.notEqual(lacking.status, 0)
  assert.deepEqual(callsIn(lacking.bin), [])
  const [error, ...more] = lacking.said.match(/^::error::.*$/gm)
  assert.deepEqual(more, [])
  assert.match(error, /RELEASE_SSH_KEY\b.*SERVER_HOST_KEY\b/)
  assert.doesNotMatch(error, /SERVER_ADDRESS/)

  // ssh's own failure: no answer, a key the server refuses, or a host key that isn't the server's.
  // Or the connection dropped partway, and the server may still be switching: the error says how to
  // see which, and that the run tried again, or the button, waits for a switch that still runs.
  const unreached = deploy(t, { exit: 255 })
  assert.notEqual(unreached.status, 0)
  const [sshError] = unreached.said.match(/^::error::.*$/m) ?? [""]
  assert.match(sshError, /SERVER_ADDRESS.*SERVER_HOST_KEY.*RELEASE_SSH_KEY/)
  assert.match(sshError, /connection dropped.*may still be switching/)
  assert.match(sshError, /lines above/)
  assert.match(sshError, /ssh -t artisankatha sudo journalctl -t artisankatha-release -f/)
  assert.match(sshError, /waits? for a switch that still runs/)
  assert.deepEqual(unreached.outputs, {})

  // The server's own refusal, which it explains above: a setting it lacks, or a container that
  // wasn't healthy, so it went back.
  const stopped = deploy(t, { exit: 1 })
  assert.notEqual(stopped.status, 0)
  assert.match(stopped.said, new RegExp(`^::error::.*doesn't run ${BUILT}.*button`, "m"))
  assert.deepEqual(stopped.outputs, {})
})

test("no line the server sends runs as a workflow command: the deploy stops GitHub reading them, with a token the server never sees", (t) => {
  const says = "::error::a line of the server's\n::add-mask::a line of the server's"
  const runs = [deploy(t, { says }), deploy(t, { says, exit: 1 })]
  const tokens = runs.map(({ said, words }) => {
    const lines = said.split("\n")
    const [, token] = said.match(/^::stop-commands::(.*)$/m) ?? []
    assert.match(token ?? "", /^[0-9a-f]{32}$/, said)
    const stopped = lines.indexOf(`::stop-commands::${token}`)
    const resumed = lines.indexOf(`::${token}::`)
    for (const line of says.split("\n")) {
      const at = lines.indexOf(line)
      assert.ok(stopped < at && at < resumed, said)
    }
    assert.ok(!words().join(" ").includes(token), "the server was sent the token")
    return token
  })
  assert.notEqual(tokens[0], tokens[1], "two deploys had one token")
  // The job's own error comes once GitHub reads the log again.
  const lines = runs[1].said.split("\n")
  const error = lines.findIndex((line) => /^::error::the server doesn't run/.test(line))
  assert.ok(error > lines.indexOf(`::${tokens[1]}::`), runs[1].said)
})

// The key can switch the store to any release in the registry. Somebody else's code never runs
// beside it, and no other job can read it.
test("only the deploy job holds the key, and it runs no action, checks nothing out, has no permissions and reads exactly three secrets", () => {
  const deploying = jobs.get("deploy")
  assert.equal(key("deploy", "permissions"), "{}")
  assert.doesNotMatch(deploying, /\buses:|checkout/)
  const secretsOf = (id) => [...new Set(jobs.get(id).match(/\bsecrets\.\w+/g))].sort()
  assert.deepEqual(secretsOf("deploy"), [
    "secrets.RELEASE_SSH_KEY",
    "secrets.SERVER_ADDRESS",
    "secrets.SERVER_HOST_KEY",
  ])
  for (const id of jobs.keys())
    if (id !== "deploy") assert.doesNotMatch(jobs.get(id), /RELEASE_SSH_KEY|SERVER_HOST_KEY/, id)
  // The release's run deploys once its tag and GitHub release are made, the button's once it has
  // read the release, and neither once the run is cancelled.
  assert.equal(
    key("deploy", "if"),
    "${{ !cancelled() && (needs.tag.result == 'success' || needs.button.result == 'success') }}"
  )
})

/**
 * The outside check's job, in a checkout whose deploy/live.mjs only writes down the server's address
 * it was given, and then passes, or fails as the live store would with one rule failing.
 */
function readLive(t, { fails = false } = {}) {
  const made = folder(t)
  const bin = path.join(made, "bin")
  mkdirSync(bin)
  mkdirSync(path.join(made, "deploy"))
  writeFileSync(
    path.join(made, "deploy/live.mjs"),
    `import { appendFileSync } from "node:fs"
appendFileSync(${JSON.stringify(path.join(bin, "calls.txt"))}, \`live.mjs \${process.env.SERVER_ADDRESS ?? "unset"}\\n\`)
console.log(${JSON.stringify(fails ? "FAIL  it answers its health check: the status is 502, not 200\n1 failed" : "All good")})
process.exitCode = ${fails ? 1 : 0}
`
  )
  const context = { "secrets.SERVER_ADDRESS": ADDRESS }
  return { bin, ...runJob("live", { cwd: made, bin, context }) }
}

test("the live store is read from outside in a later job without the key, and when it fails the run fails and nothing goes back", (t) => {
  assert.equal(key("live", "needs"), "deploy")
  assert.equal(key("live", "if"), "${{ !cancelled() && needs.deploy.result == 'success' }}")
  // The check of the commit the server now runs, so going back reads the store as that release made it.
  assert.match(jobs.get("live"), /^ {10}ref: \$\{\{ needs\.deploy\.outputs\.commit \}\}$/m)
  // The server's address, for the check of its ports, and no other secret.
  assert.deepEqual(
    [...new Set(jobs.get("live").match(/\bsecrets\.\w+/g))],
    ["secrets.SERVER_ADDRESS"]
  )
  assert.doesNotMatch(jobs.get("live"), /\bssh\b/)

  const read = readLive(t)
  assert.equal(read.status, 0, read.said)
  assert.deepEqual(callsIn(read.bin), [`live.mjs ${ADDRESS}`])
  assert.match(read.said, /^All good$/m)

  // A fault at Cloudflare would fail it as surely as the release: the new version keeps running, the
  // run fails, and GitHub emails the owner, who decides with the button.
  const failed = readLive(t, { fails: true })
  assert.notEqual(failed.status, 0)
  assert.match(failed.said, /^FAIL {2}it answers its health check/m)
  assert.match(failed.said, /^::error::.*button/m)
  // No job comes after it.
  for (const id of jobs.keys()) assert.doesNotMatch(key(id, "needs") ?? "", /\blive\b/, id)
})

// What GitHub holds, by tag: its ref's type and object, the commit an annotated tag names, and how
// main compares to that commit. v0.3.0 is a release of main.
const TAG_OBJECT = "7".repeat(40)
const OFF_MAIN = "9".repeat(40)
const GITHUB_TAGS = {
  "v0.3.0": { ref: `tag ${TAG_OBJECT}`, object: TAG_OBJECT, commit: EARLIER, main: "ahead" },
  // A tag made with plain git tag, which names the commit itself.
  "v0.2.1": { ref: `commit ${EARLIER}` },
  // An annotated tag of a commit main doesn't contain, as on a branch.
  "v0.2.2": {
    ref: `tag ${"8".repeat(40)}`,
    object: "8".repeat(40),
    commit: OFF_MAIN,
    main: "diverged",
  },
}
/** The registry's three images of v0.3.0, by their digests. */
const V030 = {
  backend: EARLIER_DIGESTS[0],
  storefront: EARLIER_DIGESTS[1],
  deploy: EARLIER_DIGESTS[2],
}
/**
 * The button's job, pressed with the tag typed. gh answers as GitHub does with the tags it holds,
 * and Not Found for any other, and docker as the registry does with v0.3.0's images.
 */
function press(t, typed, { registry = V030 } = {}) {
  const made = folder(t)
  const bin = path.join(made, "bin")
  const api = "repos/{owner}/{repo}"
  standIn(
    bin,
    "gh",
    `case "$2" in
${Object.entries(GITHUB_TAGS)
  .flatMap(([tag, { ref, object, commit, main }]) => [
    `  "${api}/git/ref/tags/${tag}") echo "${ref}" ;;`,
    ...(object ? [`  "${api}/git/tags/${object}") echo "${commit}" ;;`] : []),
    ...(commit ? [`  "${api}/compare/${commit}...main") echo "${main}" ;;`] : []),
  ])
  .join("\n")}
  *) echo "gh: Not Found (HTTP 404)" >&2; exit 1 ;;
esac`
  )
  standIn(
    bin,
    "docker",
    `case "$*" in
  login*) cat >"${bin}/login" ;;
${Object.entries(registry)
  .map(
    ([name, digest]) =>
      `  "buildx imagetools inspect ghcr.io/sugchh/artisankatha-${name}:v0.3.0 "*) echo "${digest}" ;;`
  )
  .join("\n")}
  "buildx imagetools inspect "*) echo "ERROR: not found" >&2; exit 1 ;;
esac`
  )
  const context = { "inputs.tag": typed }
  return { made, bin, ...runJob("button", { cwd: made, bin, context }) }
}

test("the button takes a release's tag, and refuses one that isn't an annotated vMAJOR.MINOR.PATCH on main", (t) => {
  assert.match(
    workflow,
    /^ {2}workflow_dispatch:\n {4}inputs:\n {6}tag:\n(?: {8}.*\n)* {8}required: true\n/m
  )
  // A push runs the release's jobs, and the button runs its own.
  assert.equal(key("question", "if"), "github.event_name == 'push'")
  assert.equal(key("button", "if"), "github.event_name == 'workflow_dispatch'")

  const pressed = press(t, "v0.3.0")
  assert.equal(pressed.status, 0, pressed.said)
  assert.equal(pressed.outputs.commit, EARLIER)

  // What is typed reaches the job through env alone, and no command is given it until it has the
  // form of a release's tag. A refusal doesn't repeat it, so none of it runs or reaches the page.
  assert.equal(workflow.match(/inputs\.tag/g).length, 1)
  assert.equal(key("button", "env"), undefined)
  assert.equal(mapping(jobs.get("button"), "env", 4).TAG, "${{ inputs.tag }}")
  for (const typed of [
    "",
    "main",
    "0.3.0",
    "v0.3",
    "v0.3.0.1",
    "v03.0.0",
    "v0.3.0-rc",
    " v0.3.0",
    "v0.3.0 ",
    "v0.3.0\nv0.2.0",
    "-v0.3.0",
    "*",
    "v0.3.0 $(touch hacked)",
    "$(touch hacked)",
    "`touch hacked`",
    "v0.3.0;touch hacked",
    "v0.3.0\n::warning::hacked",
    EARLIER,
  ]) {
    const refused = press(t, typed)
    assert.notEqual(refused.status, 0, JSON.stringify(typed))
    assert.match(refused.said, /^::error::.*vMAJOR\.MINOR\.PATCH/m)
    assert.doesNotMatch(refused.said, /hacked/)
    assert.deepEqual(callsIn(refused.bin), [], JSON.stringify(typed))
    assert.deepEqual(refused.outputs, {})
    assert.ok(!existsSync(path.join(refused.made, "hacked")), JSON.stringify(typed))
  }

  // A tag GitHub lacks, a lightweight tag, and an annotated tag off main: each is named, and the
  // registry isn't asked.
  for (const [typed, why] of [
    ["v0.4.0", /v0\.4\.0/],
    ["v0.2.1", /v0\.2\.1 .*lightweight/],
    ["v0.2.2", new RegExp(`v0\\.2\\.2 .*${OFF_MAIN}.*main`)],
  ]) {
    const refused = press(t, typed)
    assert.notEqual(refused.status, 0, typed)
    assert.match(refused.said.match(/^::error::.*$/m)?.[0] ?? "", why)
    assert.ok(
      callsIn(refused.bin).every((call) => !call.startsWith("docker ")),
      typed
    )
    assert.deepEqual(refused.outputs, {})
  }
})

test("the button builds nothing: it reads the release's three digests from the registry, and refuses a release whose images it lacks", (t) => {
  const pressed = press(t, "v0.3.0")
  assert.equal(pressed.status, 0, pressed.said)
  assert.deepEqual(pressed.outputs, {
    commit: EARLIER,
    "backend-digest": V030.backend,
    "storefront-digest": V030.storefront,
    "deploy-digest": V030.deploy,
  })
  // Docker signs in with the run's token on stdin, and only reads the registry, by the tag.
  const docker = callsIn(pressed.bin).filter((call) => call.startsWith("docker "))
  assert.deepEqual(docker, [
    "docker login ghcr.io --username sugchh --password-stdin",
    ...["backend", "storefront", "deploy"].map(
      (name) =>
        `docker buildx imagetools inspect ghcr.io/sugchh/artisankatha-${name}:v0.3.0 --format {{.Manifest.Digest}}`
    ),
  ])
  assert.equal(readFileSync(path.join(pressed.bin, "login"), "utf8").trim(), TOKEN)
  // The same deploy follows, and the outside check after it.
  assert.match(key("deploy", "needs"), /\bbutton\b/)

  // The tidying keeps each package's newest 30 releases, so an older one's images are gone. Each
  // image the registry lacks is named, and nothing is handed on.
  const gone = press(t, "v0.3.0", { registry: { backend: V030.backend } })
  assert.notEqual(gone.status, 0)
  const errors = gone.said.match(/^::error::.*$/gm)
  assert.equal(errors.length, 1, gone.said)
  assert.match(errors[0], /artisankatha-storefront\b.*artisankatha-deploy\b/)
  assert.doesNotMatch(errors[0], /artisankatha-backend/)
  assert.deepEqual(gone.outputs, {})
})

// GitHub keeps one waiting run in a group, whatever started it.
test("the button and the releases wait in the same line", () => {
  assert.match(workflow, /^on:\n {2}push:\n(?: {4}.*\n| *#.*\n)* {2}workflow_dispatch:\n/m)
  assert.deepEqual(mapping(workflow, "concurrency", 0).group, "release")
  assert.equal(workflow.match(/^\s*concurrency:/gm).length, 1)
})

/** A package's versions as GitHub lists them: each one's id, then its tags. */
const versions = (id, ...tags) => [id, ...tags].join(" ")
/** Releases, one version each, tagged with a commit and its release: ids from `id`, v1.0.<from>… */
const releases = (id, from, count) =>
  Array.from({ length: count }, (_, i) =>
    versions(id + i, (id + i).toString(16).padStart(40, "0"), `v1.0.${from + i}`)
  )
/**
 * The tidying job, with a gh that lists each package's versions as given and writes down each
 * version it is asked to delete.
 */
function tidy(t, packages) {
  const made = folder(t)
  const bin = path.join(made, "bin")
  const list = "api --paginate users/sugchh/packages/container/artisankatha-"
  standIn(
    bin,
    "gh",
    `case "$*" in
${Object.entries(packages)
  .map(
    ([name, lines]) => `  "${list}${name}/versions"*) cat <<'END'\n${lines.join("\n")}\nEND\n  ;;`
  )
  .join("\n")}
  "api --method DELETE "*) ;;
  *) exit 1 ;;
esac`
  )
  return { bin, ...runJob("tidy", { cwd: made, bin }) }
}

test("after the deploy, a job that reads no secret keeps each package's newest 30 releases, and deletes only versions with a release's tag", (t) => {
  assert.equal(key("tidy", "needs"), "[tag, deploy]")
  // A release's run, whatever the deploy did. The button's run pushes no image.
  assert.equal(key("tidy", "if"), "${{ !cancelled() && needs.tag.result == 'success' }}")
  assert.doesNotMatch(jobs.get("tidy"), /\bsecrets\b|\buses:/)

  const tidied = tidy(t, {
    // 35 releases, listed in no order, and two versions without a release's tag: one untagged, and
    // one that the Mac's deploy command pushed under its commit alone, which the server may still
    // run.
    backend: [
      versions(1),
      versions(2, "a".repeat(40)),
      ...releases(100, 0, 35).reverse().slice(10),
      ...releases(100, 0, 35).reverse().slice(0, 10),
    ],
    storefront: releases(200, 0, 3),
    // 31 releases, one image of which two releases share: it is as new as the newer of them.
    deploy: [versions(299, "v1.0.31", "v1.0.0"), ...releases(301, 1, 30)],
  })
  assert.equal(tidied.status, 0, tidied.said)
  const calls = callsIn(tidied.bin)
  // GitHub lists 30 versions a page, as many as are kept, so every page is read.
  for (const name of ["backend", "storefront", "deploy"])
    assert.ok(
      calls.some((call) =>
        call.startsWith(
          `gh api --paginate users/sugchh/packages/container/artisankatha-${name}/versions`
        )
      ),
      name
    )
  const deleted = calls
    .filter((call) => call.startsWith("gh api --method DELETE "))
    .map((call) =>
      call
        .match(/artisankatha-([\w-]+)\/versions\/(\d+)\b/)
        .slice(1)
        .join(" ")
    )
  // The oldest five by version, v1.0.0 to v1.0.4, and not by the order of their digits.
  assert.deepEqual(deleted.sort(), [
    "backend 100",
    "backend 101",
    "backend 102",
    "backend 103",
    "backend 104",
    "deploy 301",
  ])
  assert.match(tidied.said, /artisankatha-backend.*v1\.0\.0\b/)

  // A list GitHub refuses, as before the repository has the package's Admin role, stops the job.
  const refused = tidy(t, { backend: [], storefront: [] })
  assert.notEqual(refused.status, 0)
  assert.match(refused.said, /^::error::.*artisankatha-deploy.*Admin/m)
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
    // Only the image and tidying jobs write packages, and only the tag job writes the repository.
    images: { contents: "read", packages: "write" },
    tag: { contents: "write" },
    // The button reads the release's tag and its images.
    button: { contents: "read", packages: "read" },
    // The deploy's token may do nothing: its permissions are {}.
    deploy: {},
    live: { contents: "read" },
    tidy: { packages: "write" },
  })
  assert.deepEqual(
    Object.keys(asked).filter((id) => asked[id].packages === "write"),
    ["images", "tidy"]
  )
  assert.equal(key("deploy", "permissions"), "{}")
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
