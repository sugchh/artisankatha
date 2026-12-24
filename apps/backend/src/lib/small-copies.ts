import { IMAGE_WIDTHS, behindCloudflare, copiesPath } from "@artisankatha/shared"

import { config, type BackendConfig } from "../config/env"

/**
 * What Admin puts before a photograph's address for its 480 px copy: the shop's own resizer, or
 * nothing on a store that has none, whose originals Admin loads (ADR 0175). The shop decides at its
 * build, from its photographs' addresses alone (ADR 0115). The backend reads the shop's own address as
 * well, since the copies stand there, and a shop on a Mac has none. Admin is built before anybody
 * knows which store it is for, so the backend says it as it runs.
 */
export function smallCopiesAt(settings: BackendConfig = config): string {
  if (settings.phase !== "run" || !settings.s3) return ""
  const shop = new URL(settings.storefrontUrl)
  if (!behindCloudflare([new URL(settings.s3.fileUrl), shop])) return ""
  return new URL(copiesPath(IMAGE_WIDTHS[0]), shop).href
}
