// Keeps CHANGELOG.md and the release tags in step (ADR 0106). The file is in
// Keep a Changelog's form: `## [Unreleased]` first, then `## [x.y.z] -
// YYYY-MM-DD` for each release, newest first, each holding its sections in
// the order the git-workflow-and-versioning skill groups them, Added,
// Changed, Fixed, Deprecated, Removed, Security, and each section its `- `
// entries with their indented continuation lines.
//
//   node scripts/changelog.mjs check            refuses a file out of that form
//   node scripts/changelog.mjs next             names the next version from [Unreleased]
//   node scripts/changelog.mjs cut [<version>]  moves [Unreleased] under the version, dated today in IST
//   node scripts/changelog.mjs notes <version>  prints a release's notes for its tag
//
// `--file <path>` reads another file and `--date <YYYY-MM-DD>` dates a cut.
// The next version is major for an entry starting `Breaking:`, minor for any
// Added, Changed, Deprecated or Removed entry, and patch for Fixed and
// Security alone; the first release is 1.0.0.
import { readFileSync, realpathSync, writeFileSync } from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"

const SECTIONS = ["Added", "Changed", "Fixed", "Deprecated", "Removed", "Security"]
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const RELEASE = /^## \[([^\]]+)\] - (\d{4}-\d{2}-\d{2})$/

function compare(a, b) {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

// The least version a release's entries call for over the version before it
// (none before the first release).
function least(previous, release) {
  if (!previous) return "1.0.0"
  const [major, minor, patch] = previous.split(".").map(Number)
  const sections = SECTIONS.filter((name) => (release.sections.get(name) ?? []).length > 0)
  const entries = sections.flatMap((name) => release.sections.get(name))
  if (entries.some(([first]) => first.startsWith("- Breaking:"))) return `${major + 1}.0.0`
  if (sections.some((name) => name !== "Fixed" && name !== "Security"))
    return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

// The file's lines, its releases in file order (each with its heading's line
// number and its sections' entries, an entry being its lines), and every
// departure from the form, by line.
function scan(text) {
  const lines = text.split("\n")
  const releases = []
  const departures = []
  let release = null
  let section = null
  let entry = null
  lines.forEach((line, index) => {
    const at = `line ${index + 1}`
    if (line.startsWith("## ")) {
      section = null
      entry = null
      const heading = RELEASE.exec(line)
      if (line === "## [Unreleased]") {
        release = { version: "Unreleased", line: index + 1, sections: new Map() }
      } else if (heading && VERSION.test(heading[1])) {
        release = { version: heading[1], line: index + 1, sections: new Map() }
      } else {
        departures.push(
          `${at}: "${line}" is neither "## [Unreleased]" nor "## [MAJOR.MINOR.PATCH] - YYYY-MM-DD"`
        )
        release = { version: line.slice(3), line: index + 1, sections: new Map() }
        return
      }
      releases.push(release)
    } else if (!release) {
      // The title and the introduction above the first release.
    } else if (line.startsWith("### ")) {
      entry = null
      const name = line.slice(4).trim()
      const last = [...release.sections.keys()].at(-1)
      if (!SECTIONS.includes(name)) {
        departures.push(
          `${at}: "${name}" under [${release.version}] is not one of ${SECTIONS.join(", ")}`
        )
        section = null
      } else if (release.sections.has(name)) {
        departures.push(`${at}: ${name} appears twice under [${release.version}]`)
        section = release.sections.get(name)
      } else {
        if (last && SECTIONS.indexOf(name) < SECTIONS.indexOf(last)) {
          departures.push(
            `${at}: ${name} comes after ${last} under [${release.version}]; the order is ${SECTIONS.join(", ")}`
          )
        }
        section = []
        release.sections.set(name, section)
      }
    } else if (line.startsWith("- ")) {
      if (section) {
        entry = [line]
        section.push(entry)
      } else {
        departures.push(`${at}: an entry outside a section under [${release.version}]: "${line}"`)
        entry = null
      }
    } else if (entry && /^\s+\S/.test(line)) {
      entry.push(line)
    } else if (line.trim() === "") {
      entry = null
    } else {
      departures.push(
        `${at}: "${line}" is neither a heading, an entry nor an entry's indented continuation`
      )
      entry = null
    }
  })

  if (releases[0]?.version !== "Unreleased")
    departures.push("## [Unreleased] must be the first release heading")
  releases.slice(1).forEach((later, index) => {
    const earlier = releases[index]
    if (later.version === "Unreleased") {
      departures.push(`line ${later.line}: [Unreleased] appears twice`)
    } else if (earlier.version !== "Unreleased" && compare(later.version, earlier.version) >= 0) {
      departures.push(
        `line ${later.line}: [${later.version}] is not older than [${earlier.version}] above it; releases run newest first`
      )
    }
  })
  releases.forEach((release, index) => {
    const older = releases[index + 1]
    if (release.version === "Unreleased" || !older || older.version === "Unreleased") return
    const floor = least(older.version, release)
    if (compare(release.version, floor) < 0) {
      departures.push(
        `line ${release.line}: [${release.version}] is below ${floor}, which its entries call for over [${older.version}]`
      )
    }
  })
  return { lines, releases, departures }
}

// The scan of a file in the form; anything else throws, naming each departure.
function scanInForm(text) {
  const changelog = scan(text)
  if (changelog.departures.length > 0) {
    throw new Error(`the changelog is out of form:\n${changelog.departures.join("\n")}`)
  }
  return changelog
}

// A release's sections in the form's order, empty ones left out.
function sectionLines(release) {
  const out = []
  for (const name of SECTIONS) {
    const entries = release.sections.get(name) ?? []
    if (entries.length === 0) continue
    if (out.length > 0) out.push("")
    out.push(`### ${name}`, "", ...entries.flat())
  }
  return out
}

export function problems(text) {
  return scan(text).departures
}

export function nextVersion(text) {
  const [unreleased, latest] = scanInForm(text).releases
  if (sectionLines(unreleased).length === 0)
    throw new Error("nothing to release: [Unreleased] has no entries")
  return least(latest?.version, unreleased)
}

// A version above the next one is allowed: when unsure whether a change
// breaks something, the skill says to assume it does.
export function cut(text, version, date) {
  const { lines, releases } = scanInForm(text)
  const [unreleased, latest] = releases
  if (!VERSION.test(version)) throw new Error(`${version} is not MAJOR.MINOR.PATCH`)
  const floor = nextVersion(text)
  if (compare(version, floor) < 0) {
    throw new Error(`${version} is below ${floor}, which [Unreleased]'s entries call for`)
  }
  const body = sectionLines(unreleased)
  const before = lines.slice(0, unreleased.line - 1)
  const rest = latest ? ["", ...lines.slice(latest.line - 1)] : [""]
  return [...before, "## [Unreleased]", "", `## [${version}] - ${date}`, "", ...body, ...rest].join(
    "\n"
  )
}

export function notes(text, version) {
  const release = scanInForm(text).releases.find((candidate) => candidate.version === version)
  if (!release || version === "Unreleased") throw new Error(`the changelog has no [${version}]`)
  return [`Release ${version}`, "", ...sectionLines(release), ""].join("\n")
}

function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())
}

// Node gives this module its real path and process.argv[1] the path as run,
// which differ through a link (macOS's /var/folders); compared unresolved, a
// run through one would do nothing and exit 0.
if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const option = (name) => {
    const at = args.indexOf(name)
    return at === -1 ? undefined : args.splice(at, 2)[1]
  }
  const file = option("--file") ?? fileURLToPath(new URL("../CHANGELOG.md", import.meta.url))
  const date = option("--date") ?? todayInIndia()
  const [command, version] = args
  try {
    const text = readFileSync(file, "utf8")
    if (command === "check") {
      scanInForm(text)
      console.log("changelog: the file has Keep a Changelog's form")
    } else if (command === "next") {
      console.log(nextVersion(text))
    } else if (command === "cut") {
      const release = version ?? nextVersion(text)
      writeFileSync(file, cut(text, release, date))
      console.log(`changelog: [Unreleased] is now [${release}] - ${date}`)
    } else if (command === "notes" && version) {
      process.stdout.write(notes(text, version))
    } else {
      throw new Error(
        "usage: changelog.mjs check | next | cut [<version>] | notes <version> [--file <path>] [--date <YYYY-MM-DD>]"
      )
    }
  } catch (error) {
    console.error(`changelog: ${error.message}`)
    process.exit(1)
  }
}
