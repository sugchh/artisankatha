import type { CacheTag } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { Logger } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { config } from "../config/env"

// Asks the storefront to drop the cache tags a change touched (ADR 0051). It posts them to the
// storefront's POST /api/revalidate with the store's secret, which the route asks for (ADR 0050).
// A call that fails is one warning, never an error: the change is saved either way, and nothing is
// undone for it. Nothing retries it either, since the cached reads of the catalogue and the settings
// refresh within the hour. About is the exception: a saved version stays until its tag is dropped
// (ADR 0175), so its save says whether the storefront was told, and the operator sends it again.

type RevalidateDeps = Readonly<{
  /** The storefront's address on the store's own network. */
  baseUrl: string
  /** REVALIDATE_SECRET, the same value in both apps. */
  secret: string
  logger: Pick<Logger, "warn">
  fetch?: typeof fetch
  timeoutMs?: number
}>

const TIMEOUT_MS = 5_000

function configuredDeps(): RevalidateDeps {
  if (config.phase !== "run") {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "medusa build asks the storefront for nothing"
    )
  }
  return { baseUrl: config.storefrontInternalUrl, secret: config.revalidateSecret, logger }
}

/** Drops the tags on the storefront: true once it has, false after a warning otherwise. */
export async function revalidateStorefront(
  tags: readonly CacheTag[],
  deps: RevalidateDeps = configuredDeps()
): Promise<boolean> {
  // The warning names the tags and the status, never the secret.
  const failed = (outcome: number | "network") => {
    deps.logger.warn(`storefront revalidate ${tags.join(",")} failed ${outcome}`)
    return false
  }
  try {
    const response = await (deps.fetch ?? fetch)(new URL("/api/revalidate", deps.baseUrl), {
      method: "POST",
      headers: {
        authorization: `Bearer ${deps.secret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ tags }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS),
    })
    return response.ok || failed(response.status)
  } catch {
    return failed("network")
  }
}
