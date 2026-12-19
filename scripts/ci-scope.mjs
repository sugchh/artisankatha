import { execFileSync } from "node:child_process"
import { appendFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Which of the check's slow steps a pull request's files can reach (ADR 0129). The places below are
// the safe ones, so a file anywhere else, in a new place too, runs every step.

// Docs: docs/, and Markdown at the root, in .claude/ or in .github/. Not Markdown in apps/, which
// is a page's words (apps/storefront/content), nor in a place a build might read it from.
const isDocs = (file) =>
  file.startsWith("docs/") || /^(\.claude\/.*|\.github\/.*|[^/]*)\.md$/.test(file)

// What only Docker reads: the production project's files and each app's Dockerfile with its ignore
// file (ADR 0146). No slow step builds an image or starts that project, and the deploy files' own
// test runs in npm run check. A step that starts them, as slice 81's stack will, moves them out.
const DOCKER_ONLY = [/^deploy\//, /^apps\/[^/]+\/Dockerfile(\.dockerignore)?$/]
const isQuickOnly = (file) => isDocs(file) || DOCKER_ONLY.some((place) => place.test(file))

// Not tests/e2e/stack/: the speed budget starts its stack from there (tests/lhci/stack.sh).
const SPEED_SAFE = [/^tests\/e2e\/(?!stack\/)/, /^tests\/fakes\//, /^scripts\//, /^\.claude\//]
const isSpeedSafe = (file) => isQuickOnly(file) || SPEED_SAFE.some((place) => place.test(file))

/**
 * The three scopes, each wider than the one before: what it runs, and what the log says. `docs` is
 * docs and the files only Docker reads.
 */
export const SCOPES = {
  docs: {
    tests: false,
    speed: false,
    says: "skips the backend's tests, the browser tests and the speed budget",
  },
  noPage: { tests: true, speed: false, says: "skips the speed budget" },
  every: { tests: true, speed: true, says: "runs every step" },
}

/** The narrowest scope that holds every changed file. No file at all runs every step. */
export function scopeOf(files) {
  if (files.length === 0) return "every"
  if (files.every(isQuickOnly)) return "docs"
  if (files.every(isSpeedSafe)) return "noPage"
  return "every"
}

// Run as a script, from any folder: the check runs main's copy from $RUNNER_TEMP, and a module's own
// address is its real path, so argv's must be one too.
if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" })
  // On a pull request the check runs on GitHub's merge of the branch into main, whose first parent
  // is main: the diff between the two is what the pull request changes, a rename at both its ends.
  try {
    git("rev-parse", "--verify", "--quiet", "HEAD^2")
  } catch {
    throw new Error("ci-scope: HEAD is not a merge: run it on a pull request, with fetch-depth: 2")
  }
  const files = git("diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD")
    .split("\0")
    .filter(Boolean)
  const scope = SCOPES[scopeOf(files)]
  console.log(`ci-scope: ${files.length} ${files.length === 1 ? "file" : "files"} changed`)
  // Quoted, so no file's name can start a line the runner reads as a command.
  for (const file of files) console.log(`  ${JSON.stringify(file)}`)
  console.log(`ci-scope: ${scope.says}`)
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `tests=${scope.tests}\nspeed=${scope.speed}\n`)
  }
}
