// npm test: holds scripts/changelog.mjs (ADR 0106) to Keep a
// Changelog's form, to the next version it names from [Unreleased]'s entries,
// to the cut that turns them into a release and to a release's notes, and the
// repository's own CHANGELOG.md to the form. Runs under node:test, with no
// dependency.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

import { cut, nextVersion, notes, problems } from "./changelog.mjs"

const script = fileURLToPath(new URL("changelog.mjs", import.meta.url))
const roots = []
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })))

const head = `# Changelog

What changed in the store.
`

const released = `${head}
## [Unreleased]

### Added

- The Blog's index.

### Fixed

- The bag keeps its count after a reload,
  on every page.

## [1.1.0] - 2026-11-02

### Changed

- Reviews show eight a page.

## [1.0.0] - 2026-10-29

### Added

- Buyer reviews.
`

const unreleased = (sections) => `${head}
## [Unreleased]
${sections}
## [1.4.2] - 2026-11-20

### Fixed

- A fix.
`

test("the repository's CHANGELOG.md has Keep a Changelog's form", () => {
  const file = fileURLToPath(new URL("../CHANGELOG.md", import.meta.url))
  assert.deepEqual(problems(readFileSync(file, "utf8")), [])
})

test("a file in the form has no problems", () => {
  assert.deepEqual(problems(released), [])
})

test("the sections follow the skill's order, Fixed before Deprecated", () => {
  const skillExample = `${head}\n## [Unreleased]\n\n## [1.4.0] - 2025-06-12\n\n### Added\n\n- Bulk task import via CSV\n\n### Fixed\n\n- Timezone drift in recurring task due dates\n\n### Deprecated\n\n- \`GET /v1/tasks/all\` (removal in 2.0)\n\n## [1.3.0] - 2025-05-01\n\n### Added\n\n- Tasks.\n`
  assert.deepEqual(problems(skillExample), [])
  assert.match(
    problems(skillExample.replace("### Fixed", "### Removed")).join("\n"),
    /Deprecated comes after Removed/
  )
})

test("each departure from the form is named", () => {
  const cases = [
    [`${head}\n## [1.0.0] - 2026-10-29\n\n### Added\n\n- A.\n`, /\[Unreleased\] must be the first/],
    [`${head}\n## [Unreleased]\n\n### Improved\n\n- A.\n`, /Improved/],
    [`${head}\n## [Unreleased]\n\n- A loose entry.\n`, /outside a section/],
    [`${head}\n## [Unreleased]\n\n### Added\n\n- A.\n\n### Added\n\n- B.\n`, /Added.*twice/],
    [`${head}\n## [Unreleased]\n\n### Fixed\n\n- A.\n\n### Added\n\n- B.\n`, /Added.*after Fixed/],
    [
      `${head}\n## [Unreleased]\n\n## [1.0.0] - 2026-10-29\n\n## [1.1.0] - 2026-11-02\n`,
      /1\.1\.0.*newest first/,
    ],
    [`${head}\n## [Unreleased]\n\n## [1.0] - 2026-10-29\n`, /## \[1\.0\]/],
    [`${head}\n## [Unreleased]\n\n## [1.0.0]\n`, /## \[1\.0\.0\]/],
    [`${head}\n## [Unreleased]\n\n### Added\n\nA stray sentence.\n`, /A stray sentence/],
  ]
  for (const [text, named] of cases) {
    assert.match(problems(text).join("\n"), named, text)
  }
})

test("the next version follows [Unreleased]'s entries", () => {
  assert.equal(nextVersion(unreleased("\n### Fixed\n\n- A fix.\n")), "1.4.3")
  assert.equal(nextVersion(unreleased("\n### Security\n\n- A patch.\n\n")), "1.4.3")
  assert.equal(
    nextVersion(unreleased("\n### Added\n\n- A page.\n\n### Fixed\n\n- A fix.\n")),
    "1.5.0"
  )
  assert.equal(nextVersion(unreleased("\n### Removed\n\n- An old page.\n")), "1.5.0")
  assert.equal(
    nextVersion(
      unreleased(
        "\n### Removed\n\n- Breaking: the old address goes; the operator adds a redirect.\n"
      )
    ),
    "2.0.0"
  )
})

test("the first release is 1.0.0", () => {
  assert.equal(nextVersion(`${head}\n## [Unreleased]\n\n### Fixed\n\n- A fix.\n`), "1.0.0")
})

test("an empty [Unreleased] has nothing to release", () => {
  assert.throws(() => nextVersion(unreleased("\n")), /nothing to release/)
  assert.throws(() => cut(unreleased("\n"), "1.5.0", "2026-12-01"), /nothing to release/)
})

test("cut moves [Unreleased]'s entries under the version and leaves the rest", () => {
  const cutText = cut(released, "1.2.0", "2026-11-09")
  assert.deepEqual(problems(cutText), [])
  assert.equal(
    cutText,
    `${head}
## [Unreleased]

## [1.2.0] - 2026-11-09

### Added

- The Blog's index.

### Fixed

- The bag keeps its count after a reload,
  on every page.

## [1.1.0] - 2026-11-02

### Changed

- Reviews show eight a page.

## [1.0.0] - 2026-10-29

### Added

- Buyer reviews.
`
  )
})

test("cut refuses a version below what [Unreleased] calls for, or not MAJOR.MINOR.PATCH", () => {
  assert.throws(() => cut(released, "1.1.0", "2026-11-09"), /below 1\.2\.0/)
  assert.throws(() => cut(released, "1.1.1", "2026-11-09"), /below 1\.2\.0/)
  assert.throws(() => cut(released, "1.2", "2026-11-09"), /MAJOR\.MINOR\.PATCH/)
  const breaking = unreleased(
    "\n### Fixed\n\n- Breaking: the old address goes; the operator adds a redirect.\n"
  )
  assert.throws(() => cut(breaking, "1.4.3", "2026-12-01"), /below 2\.0\.0/)
})

test("cut takes a version above the next, as for a change that may break", () => {
  assert.match(cut(released, "2.0.0", "2026-11-09"), /## \[2\.0\.0\] - 2026-11-09/)
})

test("a released version below what its entries call for is named", () => {
  const over = (version, sections) =>
    `${head}\n## [Unreleased]\n\n## [${version}] - 2026-11-02\n${sections}\n## [1.0.0] - 2026-10-29\n\n### Added\n\n- Reviews.\n`
  assert.match(
    problems(over("1.0.1", "\n### Added\n\n- A page.\n")).join("\n"),
    /1\.0\.1.*below 1\.1\.0/
  )
  assert.match(
    problems(over("1.1.0", "\n### Fixed\n\n- Breaking: a link goes.\n")).join("\n"),
    /below 2\.0\.0/
  )
  assert.deepEqual(problems(over("1.0.1", "\n### Fixed\n\n- A fix.\n")), [])
})

test("a release's notes are its sections under a title", () => {
  assert.equal(
    notes(released, "1.1.0"),
    "Release 1.1.0\n\n### Changed\n\n- Reviews show eight a page.\n"
  )
  assert.throws(() => notes(released, "1.3.0"), /no \[1\.3\.0\]/)
})

test("the command line checks, names, cuts and prints the notes of a file", () => {
  const root = mkdtempSync(path.join(tmpdir(), "changelog-"))
  roots.push(root)
  const file = path.join(root, "CHANGELOG.md")
  writeFileSync(file, released)
  const run = (...args) =>
    execFileSync("node", [script, ...args, "--file", file], { encoding: "utf8" })

  assert.match(run("check"), /form/)
  assert.equal(run("next"), "1.2.0\n")
  assert.match(run("cut", "--date", "2026-11-09"), /1\.2\.0/)
  assert.match(
    readFileSync(file, "utf8"),
    /## \[1\.2\.0\] - 2026-11-09\n\n### Added\n\n- The Blog's index\./
  )
  assert.equal(run("notes", "1.0.0"), "Release 1.0.0\n\n### Added\n\n- Buyer reviews.\n")

  writeFileSync(file, `${head}\n## [Unreleased]\n\n- A loose entry.\n`)
  assert.throws(
    () => run("check"),
    (error) => error.status === 1 && /outside a section/.test(error.stderr)
  )
  assert.throws(
    () => run("notes", "9.9.9"),
    (error) => error.status === 1
  )
})

// macOS's temporary directory, /var/folders, is a link to /private/var/folders,
// so a fresh clone there (check:clean) runs the script through a link.
test("the command line runs the same through a linked directory", () => {
  const root = mkdtempSync(path.join(tmpdir(), "changelog-"))
  roots.push(root)
  const file = path.join(root, "CHANGELOG.md")
  writeFileSync(file, `${head}\n## [Unreleased]\n\n- A loose entry.\n`)
  symlinkSync(path.dirname(script), path.join(root, "scripts"))
  assert.throws(
    () =>
      execFileSync("node", [path.join(root, "scripts", "changelog.mjs"), "check", "--file", file], {
        encoding: "utf8",
        stdio: "pipe",
      }),
    (error) => error.status === 1 && /outside a section/.test(error.stderr)
  )
})
