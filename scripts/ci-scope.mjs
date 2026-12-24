import { execFileSync } from "node:child_process"
import { appendFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Which of the check's slow jobs a pull request's files can reach (ADRs 0129 and 0162). The places
// below are the safe ones, so a file anywhere else, in a new place too, runs every job.

// Docs: docs/, and Markdown at the root, in .claude/ or in .github/. Not Markdown in apps/, which
// is a page's words (apps/storefront/content), nor in a place a build might read it from.
const isDocs = (file) =>
  file.startsWith("docs/") || /^(\.claude\/.*|\.github\/.*|[^/]*)\.md$/.test(file)

// What only Docker reads: the production project's files and each app's Dockerfile with its ignore
// file (ADR 0146). The image check is the one slow job that reads them, and the deploy files' own
// test runs in npm run check.
const DOCKER_ONLY = [/^deploy\//, /^apps\/[^/]+\/Dockerfile(\.dockerignore)?$/]
const isQuickOnly = (file) => isDocs(file) || DOCKER_ONLY.some((place) => place.test(file))

// Where no page is made from. Not tests/e2e/stack/: the speed budget starts its stack from there
// (tests/lhci/stack.sh).
const NO_PAGE = [/^tests\/e2e\/(?!stack\/)/, /^tests\/fakes\//, /^scripts\//, /^\.claude\//]
const isSpeedSafe = (file) => isQuickOnly(file) || NO_PAGE.some((place) => place.test(file))

// What the image check reads in those places (ADR 0162): its cases, its own files, the sign-in to
// Admin that one of them calls (ADR 0175), the browser tests' manifest, which both Dockerfiles copy,
// and the script that the backend's Dockerfile runs.
const IMAGE_CHECK = [
  /^tests\/e2e\/caddy\.spec\.ts$/,
  /^tests\/e2e\/images\//,
  /^tests\/e2e\/admin-api\.ts$/,
  /^tests\/e2e\/package\.json$/,
  /^scripts\/check-image-tree\.mjs$/,
]
const isImageSafe = (file) =>
  isDocs(file) ||
  (NO_PAGE.some((place) => place.test(file)) && !IMAGE_CHECK.some((own) => own.test(file)))

/**
 * The three scopes of the backend's tests, the browser tests and the speed budget, each wider than
 * the one before: what it runs, and what the log says. `docs` is docs and the files only Docker
 * reads. The image check is apart from them: it runs for some files of every scope.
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

/** Whether each output's jobs run, as the script writes them. No file at all runs every job. */
export function outputsOf(files) {
  const { tests, speed } = SCOPES[scopeOf(files)]
  return { tests, speed, images: files.length === 0 || !files.every(isImageSafe) }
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
  const outputs = outputsOf(files)
  console.log(`ci-scope: ${files.length} ${files.length === 1 ? "file" : "files"} changed`)
  // Quoted, so no file's name can start a line the runner reads as a command.
  for (const file of files) console.log(`  ${JSON.stringify(file)}`)
  console.log(`ci-scope: ${SCOPES[scopeOf(files)].says}`)
  console.log(`ci-scope: ${outputs.images ? "runs" : "skips"} the image check`)
  if (process.env.GITHUB_OUTPUT) {
    const lines = Object.entries(outputs).map(([name, runs]) => `${name}=${runs}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, lines.join(""))
  }
}
