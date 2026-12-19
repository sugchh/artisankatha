import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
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
import { scopeOf } from "./ci-scope.mjs"

test("a pull request that changes only docs runs the quick steps", () => {
  const files = [
    "docs/adr/0130-a.md",
    "README.md",
    ".claude/skills/pr/SKILL.md",
    ".github/pull_request_template.md",
  ]
  assert.equal(scopeOf(files), "docs")
})

test("Markdown outside those places isn't docs", () => {
  assert.equal(scopeOf(["tests/e2e/notes.md"]), "noPage")
  assert.equal(scopeOf(["packages/shared/README.md"]), "every")
})

test("Markdown in apps/ is a page, so it runs every step", () => {
  assert.equal(scopeOf(["apps/storefront/content/help.md"]), "every")
})

test("the production project's files and the images' Dockerfiles run the quick steps alone", () => {
  const files = [
    "deploy/compose.prod.yml",
    "deploy/compose.mac.yml",
    "deploy/Caddyfile",
    "deploy/.env.example",
    "deploy/compose.test.mjs",
    "apps/backend/Dockerfile",
    "apps/backend/Dockerfile.dockerignore",
    "apps/storefront/Dockerfile",
    "apps/storefront/Dockerfile.dockerignore",
  ]
  assert.equal(scopeOf(files), "docs")
  assert.equal(scopeOf(["deploy/Caddyfile", "tests/e2e/caddy.spec.ts"]), "noPage")
})

test("a file beside a Dockerfile is the app's, so it runs every step", () => {
  for (const file of [
    "apps/storefront/next.config.ts",
    "apps/storefront/Dockerfile.dev",
    "apps/backend/src/Dockerfile",
  ]) {
    assert.equal(scopeOf([file]), "every", file)
  }
})

test("the browser tests, the fakes, scripts and .claude/ skip only the speed budget", () => {
  const files = [
    "tests/e2e/browse/home.spec.ts",
    "tests/fakes/server.mjs",
    "scripts/check-audit.mjs",
    ".claude/settings.json",
  ]
  assert.equal(scopeOf(files), "noPage")
})

test("the stack that the speed budget starts runs it", () => {
  assert.equal(scopeOf(["tests/e2e/stack/backend.sh"]), "every")
})

test("a file anywhere else runs every step, in a new folder too", () => {
  for (const file of ["package.json", "turbo.json", "compose.yaml", "infra/main.tf"]) {
    assert.equal(scopeOf([file]), "every", file)
  }
})

test("a mix runs what its widest file needs", () => {
  assert.equal(scopeOf(["docs/a.md", "tests/e2e/browse/home.spec.ts"]), "noPage")
  assert.equal(scopeOf(["docs/a.md", "apps/backend/src/x.ts"]), "every")
})

test("a pull request with no changed file runs every step", () => {
  assert.equal(scopeOf([]), "every")
})

// The script on a merge, as GitHub checks a pull request: a repo of its own, a branch merged into
// main, and the outputs file that the workflow's later steps read.
const SCRIPT = fileURLToPath(new URL("ci-scope.mjs", import.meta.url))
const WORKFLOW = new URL("../.github/workflows/ci.yml", import.meta.url)

function outputsOfMerge(change) {
  const home = mkdtempSync(path.join(tmpdir(), "ci-scope-"))
  const repo = path.join(home, "repo")
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
      cwd: repo,
    })
  const write = (file) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
    writeFileSync(path.join(repo, file), file)
  }
  try {
    write("apps/storefront/content/help.md")
    git("init", "-q", "-b", "main")
    git("add", "-A")
    git("commit", "-q", "-m", "main")
    git("switch", "-q", "-c", "branch")
    change({ git, write })
    git("commit", "-q", "-am", "branch")
    git("switch", "-q", "main")
    git("merge", "-q", "--no-ff", "-m", "merge", "branch")
    // As the workflow runs main's copy: from a folder of its own, here reached through a link, as
    // /var is on a Mac.
    mkdirSync(path.join(home, "script"))
    symlinkSync(path.join(home, "script"), path.join(home, "link"))
    copyFileSync(SCRIPT, path.join(home, "script", "ci-scope.mjs"))
    const output = path.join(home, "output")
    execFileSync(process.execPath, [path.join(home, "link", "ci-scope.mjs")], {
      cwd: repo,
      env: { ...process.env, GITHUB_OUTPUT: output },
    })
    return Object.fromEntries(
      readFileSync(output, "utf8")
        .trim()
        .split("\n")
        .map((line) => line.split("="))
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

test("on a merge of docs alone, it writes both outputs false", () => {
  const outputs = outputsOfMerge(({ git, write }) => {
    write("docs/notes.md")
    git("add", "-A")
  })
  assert.deepEqual(outputs, { tests: "false", speed: "false" })
})

test("a page moved out of apps/ counts where it left, so it runs every step", () => {
  const outputs = outputsOfMerge(({ git }) => {
    git("mv", "apps/storefront/content/help.md", "help.md")
  })
  assert.deepEqual(outputs, { tests: "true", speed: "true" })
})

test("the workflow passes on the two outputs the script writes, and its jobs read no other", () => {
  const workflow = readFileSync(WORKFLOW, "utf8")
  const names = (pattern) => [...new Set([...workflow.matchAll(pattern)].map(([, name]) => name))]
  assert.deepEqual(names(/steps\.scope\.outputs\.(\w+)/g).sort(), ["speed", "tests"])
  assert.deepEqual(names(/needs\.scope\.outputs\.(\w+)/g).sort(), ["speed", "tests"])
})
