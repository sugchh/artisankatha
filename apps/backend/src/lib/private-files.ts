import { readdir, rm, stat } from "node:fs/promises"
import path from "node:path"

import { logger } from "@medusajs/framework/logger"
import { MedusaError } from "@medusajs/framework/utils"

import { now } from "./clock"
import { causeOf } from "./errors"

// The files that Admin alone may open (ADR 0214): what Admin exports, and what an import writes while
// it runs. Each is kept for an hour in a folder of the backend's own, which nothing serves, and Admin's
// notice links the route that hands it to a signed-in Admin user.

/** Where they are kept, beside `static`, which Medusa serves to anybody. */
export const PRIVATE_FOLDER = path.join(process.cwd(), "private")

/** How long one can be downloaded: as long as a link works that Medusa signs to a file in R2. */
const KEPT_MS = 60 * 60_000

/** How often a backend deletes those whose hour is over. */
const LOOK_EVERY_MS = 5 * 60_000

/** What Medusa's local provider puts before a private file's name: a word, and when it was made. */
const MARK = /^private-\d+-(?=[^/\\\0]+$)/

/** Whether a file's key is that of a private one. */
export const isPrivateFile = (key: string): boolean => MARK.test(key)

/** The name that Medusa gave it, which Admin's notice shows. */
export const privateFileName = (key: string): string => key.replace(MARK, "")

/**
 * Where Admin finds one: a path on the host that Admin is open on, since that host's cookie holds the
 * operator's session.
 */
export const privateFileLink = (key: string): string =>
  `/admin/private-files/${encodeURIComponent(key)}`

/** Whether a file is there, and was written less than an hour ago. */
async function isKept(key: string): Promise<boolean> {
  const file = await stat(path.join(PRIVATE_FOLDER, key)).catch(() => undefined)
  return file !== undefined && now().getTime() - file.mtimeMs < KEPT_MS
}

/** Refuses a private file that has gone, or whose hour is over, though it isn't deleted yet. */
export async function assertKept(key: string): Promise<void> {
  if (await isKept(key)) return
  throw new MedusaError(
    MedusaError.Types.NOT_FOUND,
    "Admin has this file no more: it keeps one for an hour. Export again, and download the new one."
  )
}

/** Deletes those whose hour is over. A file that is being written counts from its last line. */
export async function removeOldPrivateFiles(): Promise<void> {
  const names = await readdir(PRIVATE_FOLDER).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [] // no folder before the first export
    throw error
  })
  for (const name of names.filter(isPrivateFile)) {
    if (!(await isKept(name))) await rm(path.join(PRIVATE_FOLDER, name), { force: true })
  }
}

/**
 * Deletes them from now on, for as long as the process runs, and at once those that a stopped backend
 * left. No job does it: a job runs in any backend, and each has a disk of its own.
 */
export function clearPrivateFiles(): void {
  const clear = () =>
    void removeOldPrivateFiles().catch((cause: unknown) =>
      logger.warn(`Admin's old exports weren't deleted: ${causeOf(cause)}`)
    )
  clear()
  setInterval(clear, LOOK_EVERY_MS).unref()
}
