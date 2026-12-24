import { IMAGE_WIDTHS, behindCloudflare, copiesPath } from "@artisankatha/shared"

import { config, type BackendConfig } from "../config/env"

/**
 * What Admin puts before a photograph's address for its 480 px copy: the shop's own resizer, or
 * nothing on a store that has none, whose originals Admin loads (ADR 0175). The shop decides the same
 * at its build (ADR 0115). Admin is built before anybody knows which store it is for, so the backend
 * says it, from the two addresses it runs with.
 */
export function smallCopiesAt(settings: BackendConfig = config): string {
  if (settings.phase !== "run" || !settings.s3) return ""
  const shop = new URL(settings.storefrontUrl)
  if (!behindCloudflare([new URL(settings.s3.fileUrl), shop])) return ""
  return new URL(copiesPath(IMAGE_WIDTHS[0]), shop).href
}
