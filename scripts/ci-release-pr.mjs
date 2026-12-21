import { execFileSync } from "node:child_process"

// A release pull request holds the cut and nothing else (ADR 0153): one that adds a version to
// CHANGELOG.md and changes any other file fails, so a feature can't deploy through a stray cut. The
// check runs main's copy of this file alone, from $RUNNER_TEMP, before any package is installed, so
// it imports nothing from the repo.

// A release's heading, copied from scripts/changelog.mjs.
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const RELEASE = /^## \[([^\]]+)\] - (\d{4}-\d{2}-\d{2})$/

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

// On a pull request the check runs on GitHub's merge of the branch into main, whose first parent is
// main: the diff between the two is what the pull request changes, a rename at both its ends.
const files = git("diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD")
  .split("\0")
  .filter(Boolean)

/** The versions in a commit's CHANGELOG.md, and none when it has no such file. */
function versionsIn(commit) {
  let text = ""
  try {
    text = git("show", `${commit}:CHANGELOG.md`)
  } catch {
    // The commit has no CHANGELOG.md.
  }
  const versions = text.split("\n").map((line) => RELEASE.exec(line)?.[1])
  return new Set(versions.filter((version) => version && VERSION.test(version)))
}

const onMain = versionsIn("HEAD^1")
const added = [...versionsIn("HEAD")].filter((version) => !onMain.has(version))
const others = files.filter((file) => file !== "CHANGELOG.md")

if (added.length === 0) {
  console.log("ci-release-pr: no version added to CHANGELOG.md, so any file may change")
} else if (others.length === 0) {
  console.log(`ci-release-pr: ${added.join(", ")} cut in CHANGELOG.md, and nothing else changed`)
} else {
  const count = `${others.length} other ${others.length === 1 ? "file" : "files"}`
  const cuts = `this pull request cuts ${added.join(", ")} and changes ${count}`
  const split =
    "a release pull request holds the cut and nothing else. Split the change from its release: " +
    "the change in a pull request of its own, then the cut in another once it's merged."
  // Quoted, so no file's name can start a line the runner reads as a command.
  const files = others.map((file) => `  ${JSON.stringify(file)}`)
  if (process.env.GITHUB_ACTIONS === "true") {
    // On GitHub's runner: one error on the run's page, which names no file, and the files under it.
    console.log(`::error::${cuts}: ${split}`)
    console.log(`ci-release-pr: the ${count}:\n${files.join("\n")}`)
  } else {
    console.error(`ci-release-pr: ${cuts}:\n${files.join("\n")}`)
    console.error(`ci-release-pr: ${split}`)
  }
  process.exit(1)
}
