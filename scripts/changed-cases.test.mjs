import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("changed-cases.mjs", import.meta.url))

// git of the test's own: no inherited GIT_DIR, and no config of the machine's.
const ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
}

// A throwaway repository: it commits the files as the base, lets the case change its working
// tree, then runs the tool on the base from the repository's root.
function changedCases(files, change, base = "base") {
  const repo = mkdtempSync(path.join(tmpdir(), "changed-cases-"))
  const git = (...args) => execFileSync("git", args, { cwd: repo, env: ENV, encoding: "utf8" })
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
    writeFileSync(path.join(repo, file), text)
  }
  try {
    git("init", "-q")
    for (const [file, text] of Object.entries(files)) write(file, text)
    git("add", "-A")
    git("commit", "-q", "-m", "chore: the base")
    git("tag", "base")
    change({ git, write, remove: (file) => rmSync(path.join(repo, file)) })
    const run = spawnSync(process.execPath, [SCRIPT, ...(base ? [base] : [])], {
      cwd: repo,
      env: ENV,
      encoding: "utf8",
    })
    return { status: run.status, lines: run.stdout.split("\n").filter(Boolean), stderr: run.stderr }
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}

test("a case the working tree changed and one it removed are listed, and no other", () => {
  const before = [
    'import { test } from "node:test"',
    "",
    'test("keeps its pieces", () => {',
    "  assert.equal(1, 1)",
    "})",
    "",
    'test("counts the bag", () => {',
    "  assert.equal(count(), 2)",
    "})",
    "",
    'test("names the craft", () => {',
    '  assert.equal(craft(), "kantha")',
    "})",
    "",
  ]
  const after = [
    ...before.slice(0, 7),
    "  assert.equal(count(), 3)",
    "})",
    "",
    'test("a case of its own", () => {})',
    "",
  ]
  const { status, lines } = changedCases(
    { "deploy/bag.test.mjs": before.join("\n") },
    ({ write }) => write("deploy/bag.test.mjs", after.join("\n"))
  )
  assert.equal(status, 0)
  assert.deepEqual(lines, [
    "changed\tdeploy/bag.test.mjs:7\tcounts the bag",
    "removed\tdeploy/bag.test.mjs:11\tnames the craft",
  ])
})

// As CONSTRAINTS.md counts them, a shell case is a run of the script under test and the checks
// of its result; here each is a block, named by the comment that heads it.
const HOOK_TEST = [
  "#!/bin/sh",
  "# npm run test:scripts: proves the hook refuses main.",
  "set -eu",
  'cat >"$tmp/bin/npm" <<EOF',
  "#!/bin/sh",
  "",
  'echo "\\$*" >>"$tmp/calls"',
  "EOF",
  "",
  "refuses main",
  "refuses master",
  "# A branch named after main goes.",
  "takes fix/main-menu",
  '[ -z "$(calls)" ] || fail "a check ran"',
  "",
  "# A v* tag is refused.",
  "refuses v1.0.0",
  "",
]

test("a shell test's case is a block, named by the comment that heads it or by its first line", () => {
  const after = [...HOOK_TEST]
  after[6] = 'echo "\\$@" >>"$tmp/calls"'
  after[10] = "refuses develop"
  after[13] = '[ -z "$(calls)" ] || true'
  after.splice(15, 3)
  const { lines } = changedCases({ "scripts/hook.test.sh": HOOK_TEST.join("\n") }, ({ write }) =>
    write("scripts/hook.test.sh", after.join("\n"))
  )
  assert.deepEqual(lines, [
    "changed\tscripts/hook.test.sh:1\tnpm run test:scripts: proves the hook refuses main.",
    "changed\tscripts/hook.test.sh:10\trefuses main",
    "changed\tscripts/hook.test.sh:12\tA branch named after main goes.",
    "removed\tscripts/hook.test.sh:16\tA v* tag is refused.",
  ])
})

const BAG_SPEC = [
  'import { describe, expect, it } from "vitest"',
  "",
  'describe("the bag", () => {',
  '  it("counts its pieces", () => {',
  '    expect(SLUG.test("kantha")).toBe(true)',
  "  })",
  "",
  "  it.each([",
  '    ["one", 1],',
  '    ["two", 2],',
  '  ])("holds %s", (_, count) => {',
  "    expect(count).toBeGreaterThan(0)",
  "  })",
  "})",
  "",
  'describe("the stall", () => {',
  '  it("counts its pieces", () => {',
  "    expect(1).toBe(1)",
  "  })",
  "",
  '  test("opens", async () => {',
  '    await test.step("knocks", () => {})',
  "  })",
  "})",
  "",
  "const sample = 'it(\"a case in a string\", () => {})'",
  "",
]

test("a case in a describe goes by the group's name, a table's rows are its case's, and a call on a value is no case", () => {
  const after = [...BAG_SPEC]
  after[4] = '    expect(SLUG.test("chhau")).toBe(true)'
  after[9] = '    ["three", 3],'
  after[21] = '    await test.step("rings", () => {})'
  after[25] = "const sample = 'it(\"another case in a string\", () => {})'"
  after.splice(16, 4)
  const { lines } = changedCases(
    { "apps/storefront/src/bag.test.tsx": BAG_SPEC.join("\n") },
    ({ write }) => write("apps/storefront/src/bag.test.tsx", after.join("\n"))
  )
  assert.deepEqual(lines, [
    "changed\tapps/storefront/src/bag.test.tsx:4\tthe bag > counts its pieces",
    "changed\tapps/storefront/src/bag.test.tsx:8\tthe bag > holds %s",
    "removed\tapps/storefront/src/bag.test.tsx:17\tthe stall > counts its pieces",
    "changed\tapps/storefront/src/bag.test.tsx:17\tthe stall > opens",
  ])
})

test("a deleted test file's cases are removed, and a moved file's cases are held to it where it went", () => {
  const files = {
    "deploy/gone.test.mjs": 'test("backs up", () => {})\n\ntest("restores", () => {})\n',
    "scripts/hook.test.sh": HOOK_TEST.join("\n"),
  }
  const { lines } = changedCases(files, ({ git, write }) => {
    git("rm", "-q", "deploy/gone.test.mjs")
    git("mv", "scripts/hook.test.sh", "scripts/pre-push.test.sh")
    write(
      "scripts/pre-push.test.sh",
      HOOK_TEST.join("\n").replace("refuses v1.0.0", "takes v1.0.0")
    )
  })
  assert.deepEqual(lines, [
    "removed\tdeploy/gone.test.mjs:1\tbacks up",
    "removed\tdeploy/gone.test.mjs:3\trestores",
    "changed\tscripts/pre-push.test.sh:16\tA v* tag is refused.",
  ])
})

test("a file whose cases it can't read is named, the others are still listed, and it exits 1", () => {
  const files = {
    "apps/storefront/src/note.test.tsx": 'it("says why", () => {\n  render(<p>why</p>)\n})\n',
    "deploy/gone.test.mjs": 'test("backs up", () => {})\n',
  }
  const { status, lines, stderr } = changedCases(files, ({ write, remove }) => {
    write(
      "apps/storefront/src/note.test.tsx",
      files["apps/storefront/src/note.test.tsx"].replace("why<", "don't<")
    )
    remove("deploy/gone.test.mjs")
  })
  assert.equal(status, 1)
  assert.deepEqual(lines, ["removed\tdeploy/gone.test.mjs:1\tbacks up"])
  assert.match(
    stderr,
    /can't read the cases of apps\/storefront\/src\/note\.test\.tsx in the working tree \(a string that never ends\); compare them with the base by hand/
  )
})

test("with no base, or one that names no commit, it says how to run it and exits 2", () => {
  const files = { "deploy/gone.test.mjs": 'test("backs up", () => {})\n' }
  const removed = ({ remove }) => remove("deploy/gone.test.mjs")
  for (const base of [null, "no-such-ref"]) {
    const { status, lines, stderr } = changedCases(files, removed, base)
    assert.equal(status, 2, base)
    assert.deepEqual(lines, [], base)
    assert.match(stderr, /usage: node scripts\/changed-cases\.mjs <base>/, base)
  }
  const { stderr } = changedCases(files, removed, "no-such-ref")
  assert.match(stderr, /no-such-ref names no commit/)
})

test("a comment inside a heredoc names no case", () => {
  const before = [
    'mkdir "$tmp/bin"',
    'cat >"$tmp/bin/gh" <<EOF',
    "#!/bin/sh",
    "# gh api: ahead",
    "EOF",
    "",
  ]
  const after = [...before]
  after[3] = "# gh api: ahead or diverged"
  const { lines } = changedCases({ "scripts/gh.test.sh": before.join("\n") }, ({ write }) =>
    write("scripts/gh.test.sh", after.join("\n"))
  )
  assert.deepEqual(lines, ['changed\tscripts/gh.test.sh:1\tmkdir "$tmp/bin"'])
})
