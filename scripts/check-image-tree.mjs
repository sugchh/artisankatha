// The backend image's lockfile check (ADR 0146). The image's Dockerfile runs it on the tree that
// npm ci installed: `node check-image-tree.mjs <workspace root>` stops the build when a package
// sits where the root's package-lock.json places none, or at another version than the one it locks
// there. It walks every node_modules folder on disk, the workspaces' own included, and passes over
// the workspace links. A package that the lockfile places and the disk lacks is left to npm ci,
// which installs every one, and to the image's start.
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"))

/** One line for each package on disk that the lockfile doesn't place there at that version. */
export function treeMismatches(root) {
  const locked = readJson(path.join(root, "package-lock.json")).packages
  const mismatches = []
  const visit = (folder) => {
    if (!existsSync(path.join(root, folder))) return
    for (const name of readdirSync(path.join(root, folder))) {
      if (name.startsWith(".")) continue
      const names = name.startsWith("@")
        ? readdirSync(path.join(root, folder, name)).map((scoped) => `${name}/${scoped}`)
        : [name]
      for (const pkg of names) check(`${folder}/${pkg}`)
    }
  }
  const check = (at) => {
    if (locked[at]?.link && lstatSync(path.join(root, at)).isSymbolicLink()) return
    const { version } = readJson(path.join(root, at, "package.json"))
    if (!locked[at]) mismatches.push(`${at} ${version}, not in the lockfile`)
    else if (locked[at].version !== version)
      mismatches.push(`${at} ${version}, locked at ${locked[at].version}`)
    visit(`${at}/node_modules`)
  }
  // The root and each workspace's folder: the lockfile's keys outside node_modules.
  for (const at of Object.keys(locked)) {
    if (!at.includes("node_modules")) visit(path.posix.join(at, "node_modules"))
  }
  return mismatches
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mismatches = treeMismatches(process.argv[2])
  for (const mismatch of mismatches) console.error(mismatch)
  if (mismatches.length > 0) process.exit(1)
}
