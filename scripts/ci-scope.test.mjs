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
import { outputsOf, scopeOf } from "./ci-scope.mjs"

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
  // Each alone builds the images and tries the store behind Caddy all the same (ADR 0162).
  for (const file of files) {
    assert.deepEqual(outputsOf([file]), { tests: false, speed: false, images: true }, file)
  }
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

// The image check (ADR 0162): it skips a pull request only when no image and no rule of the edge
// could be made from any file it changes.
test("docs, the browser tests, the fakes, scripts and .claude/ skip the image check, in any mix", () => {
  const files = [
    "docs/adr/0130-a.md",
    "README.md",
    ".github/pull_request_template.md",
    ".claude/skills/pr/SKILL.md",
    ".claude/settings.json",
    "tests/e2e/browse/home.spec.ts",
    "tests/e2e/playwright.config.ts",
    "tests/fakes/server.mjs",
    "scripts/check-audit.mjs",
  ]
  for (const file of files) assert.equal(outputsOf([file]).images, false, file)
  assert.equal(outputsOf(files).images, false)
})

test("what the image check is made of runs it, each file alone, where the places beside it don't", () => {
  for (const file of [
    "tests/e2e/caddy.spec.ts",
    "tests/e2e/images/run.mjs",
    "tests/e2e/images/playwright.config.ts",
    "tests/e2e/images/new.md",
    "scripts/check-image-tree.mjs",
  ]) {
    // The browser tests run and the speed budget doesn't, as for any file of those places.
    assert.deepEqual(outputsOf([file]), { tests: true, speed: false, images: true }, file)
  }
  assert.equal(outputsOf(["docs/a.md", "tests/e2e/caddy.spec.ts"]).images, true)
})

test("a file anywhere else runs the image check, in a new place too, and so does a pull request with no changed file", () => {
  for (const file of [
    "package-lock.json",
    "package.json",
    ".npmrc",
    "apps/backend/src/x.ts",
    "apps/backend/seed/catalogue.json",
    "apps/storefront/src/app/page.tsx",
    "apps/storefront/content/help.md",
    "packages/shared/src/money.ts",
    "deploy/Dockerfile",
    "deploy/Dockerfile.dockerignore",
    "deploy/compose.images.yml",
    "deploy/README.md",
    "tests/e2e/stack/backend.sh",
    ".github/workflows/ci.yml",
    "infra/main.tf",
  ]) {
    assert.equal(outputsOf([file]).images, true, file)
    assert.equal(outputsOf(["docs/a.md", "scripts/check-audit.mjs", file]).images, true, file)
  }
  assert.equal(outputsOf([]).images, true)
})

// What each Dockerfile takes from the repo: a COPY's sources but another stage's, and a file that a
// step mounts. The deploy image's build starts in deploy/, and every file there runs the check.
test("every file that a Dockerfile takes from the repo runs the image check", () => {
  for (const dockerfile of ["apps/backend/Dockerfile", "apps/storefront/Dockerfile"]) {
    const text = readFileSync(new URL(`../${dockerfile}`, import.meta.url), "utf8")
    const copied = [...text.matchAll(/^COPY (?!.*--from=)(.+) \S+$/gm)]
      .flatMap(([, sources]) => sources.split(" "))
      .filter((word) => !word.startsWith("--"))
    const mounted = [...text.matchAll(/--mount=type=bind,source=([^,\s]+)/g)].map(
      ([, file]) => file
    )
    assert.ok(copied.includes("package-lock.json"), dockerfile)
    for (const file of [...copied, ...mounted]) {
      assert.equal(outputsOf([file]).images, true, `${dockerfile}: ${file}`)
    }
  }
})

// The script on a merge, as GitHub checks a pull request: a repo of its own, a branch merged into
// main, and the outputs file that the workflow's later steps read.
const SCRIPT = fileURLToPath(new URL("ci-scope.mjs", import.meta.url))
const WORKFLOW = new URL("../.github/workflows/ci.yml", import.meta.url)

/** Every output the script writes on the merge of a branch with that change. */
function writtenOnMerge(change) {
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

/** The two outputs that the cases older than the image check read. */
function outputsOfMerge(change) {
  const { tests, speed } = writtenOnMerge(change)
  return { tests, speed }
}

test("on a merge of docs alone, it writes both outputs false", () => {
  const outputs = outputsOfMerge(({ git, write }) => {
    write("docs/notes.md")
    git("add", "-A")
  })
  assert.deepEqual(outputs, { tests: "false", speed: "false" })
})

test("on a merge, it writes the image check's output beside the other two", () => {
  const written = (file) =>
    writtenOnMerge(({ git, write }) => {
      write(file)
      git("add", "-A")
    })
  assert.deepEqual(written("docs/notes.md"), { tests: "false", speed: "false", images: "false" })
  assert.deepEqual(written("deploy/Caddyfile"), { tests: "false", speed: "false", images: "true" })
})

test("a page moved out of apps/ counts where it left, so it runs every step", () => {
  const outputs = outputsOfMerge(({ git }) => {
    git("mv", "apps/storefront/content/help.md", "help.md")
  })
  assert.deepEqual(outputs, { tests: "true", speed: "true" })
})

test("the workflow passes on the three outputs the script writes, and its jobs read no other", () => {
  const workflow = readFileSync(WORKFLOW, "utf8")
  const names = (pattern) => [...new Set([...workflow.matchAll(pattern)].map(([, name]) => name))]
  const outputs = ["images", "speed", "tests"]
  assert.deepEqual(names(/steps\.scope\.outputs\.(\w+)/g).sort(), outputs)
  assert.deepEqual(names(/needs\.scope\.outputs\.(\w+)/g).sort(), outputs)
})
