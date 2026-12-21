import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

// A release pull request holds the cut and nothing else (ADR 0153). The rule runs on a merge, as
// GitHub checks a pull request: a repo of its own, whose main has a changelog with one release, and
// a branch merged into it.
const SCRIPT = fileURLToPath(new URL("ci-release-pr.mjs", import.meta.url))

const CHANGELOG = `# Changelog

## [Unreleased]

### Added

- A piece's page names its maker.

## [0.2.0] - 2026-11-30

### Added

- The store is live.
`
const CUT = CHANGELOG.replace("## [Unreleased]\n", "## [Unreleased]\n\n## [0.3.0] - 2026-12-21\n")

// The rule alone, from a folder of its own outside the repo, reached through a link as /var is on a
// Mac: it may import nothing, since the check runs main's copy from $RUNNER_TEMP.
function rule(home, repo, env) {
  mkdirSync(path.join(home, "script"))
  symlinkSync(path.join(home, "script"), path.join(home, "link"))
  copyFileSync(SCRIPT, path.join(home, "script", "ci-release-pr.mjs"))
  return spawnSync(process.execPath, [path.join(home, "link", "ci-release-pr.mjs")], {
    cwd: repo,
    env,
    encoding: "utf8",
  })
}

/**
 * Merges a branch that `branch` makes into a main that `main` adds to, runs `run` on the merge, and
 * says how it went.
 */
function pullRequest({ main = () => {}, branch, run = rule }) {
  const home = mkdtempSync(path.join(tmpdir(), "ci-release-pr-"))
  const repo = path.join(home, "repo")
  // No GIT_DIR or the like from a hook that runs the tests, so git works on this repo alone.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))
  )
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
      cwd: repo,
      env,
    })
  const write = (file, text = file) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
    writeFileSync(path.join(repo, file), text)
  }
  try {
    mkdirSync(repo)
    write("CHANGELOG.md", CHANGELOG)
    write("apps/backend/src/maker.ts")
    main(write)
    git("init", "-q", "-b", "main")
    git("add", "-A")
    git("commit", "-q", "-m", "main")
    git("switch", "-q", "-c", "branch")
    branch(write)
    git("add", "-A")
    git("commit", "-q", "-m", "branch")
    git("switch", "-q", "main")
    git("merge", "-q", "--no-ff", "-m", "merge", "branch")
    const { status, stdout, stderr } = run(home, repo, env)
    return { status, output: stdout + stderr }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

test("a pull request that only cuts the changelog passes", () => {
  const { status, output } = pullRequest({ branch: (write) => write("CHANGELOG.md", CUT) })
  assert.equal(status, 0, output)
})

test("a pull request that cuts a version and changes other files fails, and names each", () => {
  const { status, output } = pullRequest({
    branch: (write) => {
      write("CHANGELOG.md", CUT)
      write("apps/backend/src/maker.ts", "changed")
      write("docs/maker.md")
    },
  })
  assert.notEqual(status, 0, output)
  assert.match(output, /"apps\/backend\/src\/maker\.ts"/)
  assert.match(output, /"docs\/maker\.md"/)
  assert.doesNotMatch(output, /"CHANGELOG\.md"/)
  assert.match(output, /split the change from its release/i)
})

test("on GitHub's runner the refusal is one error on the run's page, and the files are plain lines under it", () => {
  const branch = (write) => {
    write("CHANGELOG.md", CUT)
    write("apps/backend/src/maker.ts", "changed")
    write("docs/maker.md")
  }
  const on = (actions) => (home, repo, env) => {
    const { GITHUB_ACTIONS, ...rest } = env
    return rule(home, repo, actions ? { ...rest, GITHUB_ACTIONS: "true" } : rest)
  }
  const runner = pullRequest({ branch, run: on(true) })
  assert.notEqual(runner.status, 0, runner.output)
  const errors = runner.output.match(/^::error::.*$/gm) ?? []
  assert.equal(errors.length, 1, runner.output)
  assert.match(
    errors[0],
    /cuts 0\.3\.0 and changes 2 other files.*split the change from its release/i
  )
  assert.doesNotMatch(errors[0], /maker/)
  assert.match(runner.output, /^ {2}"apps\/backend\/src\/maker\.ts"$/m)
  assert.match(runner.output, /^ {2}"docs\/maker\.md"$/m)

  const mac = pullRequest({ branch, run: on(false) })
  assert.notEqual(mac.status, 0, mac.output)
  assert.doesNotMatch(mac.output, /::error::/)
})

test("a pull request that adds no version passes, whatever it changes, [Unreleased] included", () => {
  const { status, output } = pullRequest({
    branch: (write) => {
      write(
        "CHANGELOG.md",
        CHANGELOG.replace("\n## [0.2.0]", "- A maker's own page.\n\n## [0.2.0]")
      )
      write("apps/backend/src/maker.ts", "changed")
      write("docs/maker.md")
    },
  })
  assert.equal(status, 0, output)
})

// The quick job's steps, read as text, as scripts/ci-jobs.test.mjs reads the jobs: each job starts
// on a line with two spaces and its id, and each step on a line with six spaces and a dash.
const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")
const quick = workflow
  .split(/^jobs:\n/m)[1]
  .split(/^(?= {2}[a-z][\w-]*:$)/m)
  .find((job) => job.startsWith("  quick:"))
const steps = (quick ?? "").split(/^(?= {6}- )/m).slice(1)
const ruleStep = steps.find((step) => step.includes("ci-release-pr.mjs"))

// The step's own commands, run by bash as the runner runs them, with its $RUNNER_TEMP.
function step(home, repo, env) {
  const commands = ruleStep?.match(/^ {8}run: \|\n((?: {10}.*\n)+)/m)?.[1]
  assert.ok(commands, "the quick job has no step that runs ci-release-pr.mjs")
  mkdirSync(path.join(home, "runner"))
  const bash = ["--noprofile", "--norc", "-eo", "pipefail", "-c", commands.replace(/^ {10}/gm, "")]
  return spawnSync("bash", bash, {
    cwd: repo,
    env: { ...env, RUNNER_TEMP: path.join(home, "runner") },
    encoding: "utf8",
  })
}

test("the check's step passes while main has no copy of the rule", () => {
  const { status, output } = pullRequest({
    branch: (write) => {
      write("CHANGELOG.md", CUT)
      write("scripts/ci-release-pr.mjs", readFileSync(SCRIPT, "utf8"))
    },
    run: step,
  })
  assert.equal(status, 0, output)
})

test("the check's step runs main's copy of the rule, so a pull request can't loosen it", () => {
  const { status, output } = pullRequest({
    main: (write) => write("scripts/ci-release-pr.mjs", readFileSync(SCRIPT, "utf8")),
    branch: (write) => {
      write("CHANGELOG.md", CUT)
      write("scripts/ci-release-pr.mjs", "// Lets every pull request through.\n")
    },
    run: step,
  })
  assert.notEqual(status, 0, output)
  assert.match(output, /"scripts\/ci-release-pr\.mjs"/)
})

// One commit deep, HEAD^1 isn't there: git show fails, and the step passes without the rule.
test("the quick job checks out main too, and runs the rule before it installs any package", () => {
  const checkout = steps.find((step) => step.includes("uses: actions/checkout@"))
  assert.match(checkout ?? "", /^ {10}fetch-depth: 2$/m)
  const install = steps.findIndex((step) => /\bnpm (ci|install)\b/.test(step))
  assert.ok(ruleStep && install !== -1)
  assert.ok(steps.indexOf(ruleStep) < install, "the rule runs after a package is installed")
})
