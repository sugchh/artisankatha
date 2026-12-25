import { MedusaError } from "@medusajs/framework/utils"

import { config, type BackendConfig } from "../config/env"

// Whether a photograph's address is one that the store's own file storage gave (ADR 0175), so no
// page the operator edits can show another site's picture. The storage is the one medusa-config.ts
// sets (ADR 0115): R2 under its public address, or the backend's own folder. Outside production both
// count, since a Mac's folder still serves what was uploaded before R2.

/** What Medusa's local file provider puts before a file's name, as medusa-config.ts leaves it. */
const LOCAL_FOLDER = "http://localhost:9000/static/"

/** What each address of the store's own files starts with. */
export function ownStorage(settings: BackendConfig = config): string[] {
  if (settings.phase !== "run") {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "medusa build keeps no file")
  }
  const { s3, appEnv } = settings
  return [
    ...(s3 ? [new URL(`${s3.fileUrl}/`).href] : []),
    ...(appEnv === "production" ? [] : [LOCAL_FOLDER]),
  ]
}

/**
 * Whether an address is one of the store's own storage, in the form the storage writes. It writes one
 * as a browser reads it, so an address a browser would read as another, such as one with "..", isn't
 * the storage's: inside a small copy's address (small-copies.ts) it could lead to another file. It
 * doesn't ask the storage whether the file is there.
 */
export function isOwnFile(address: string, storage: readonly string[] = ownStorage()): boolean {
  if (!URL.canParse(address)) return false
  const { href, pathname } = new URL(address)
  if (href !== address || leadsElsewhere(pathname)) return false
  return storage.some((start) => address.startsWith(start))
}

/**
 * Whether a path on the storage's own host can lead past its files. Medusa encodes each part of a
 * file's path by itself, so no part of a real one hides a slash. And Cloudflare answers /cdn-cgi/ on
 * every host of a zone, where its resizer takes another site's picture unless a setting stops it.
 */
function leadsElsewhere(pathname: string): boolean {
  try {
    return pathname
      .split("/")
      .map((part) => decodeURIComponent(part))
      .some((part) => /[/\\]/.test(part) || part.toLowerCase() === "cdn-cgi")
  } catch {
    return true // a "%" that starts no letter, which the storage never writes
  }
}
