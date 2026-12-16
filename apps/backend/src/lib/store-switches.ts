import {
  STORE_META_DEFAULTS,
  StoreMetaV3,
  readStoreMeta,
  type StoreMeta,
} from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { Logger } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

// The store switches in the store's metadata, as the backend reads them, by one rule for switches
// it can't read: a store with none yet, or an edit in Admin's metadata editor that left a shape the
// store doesn't know. An operator's script stops and names the fix, since setup-store writes them
// afresh. A shopper's request goes on with the defaults, ordering open and no holidays, and logs a
// fixed label, so a PIN code check never fails on the operator's edit.

/**
 * What is wrong with switches the operator typed, each value named, or null: none yet, or every
 * value well formed. A request reads past a day that is none, and setup-store stops on it, so the
 * operator hears of the typo.
 */
export function storeSwitchesProblem(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || !("v" in metadata)) return null
  const parsed = StoreMetaV3.safeParse(metadata)
  if (parsed.success) return null
  const named = parsed.error.issues.map(({ path, message }) =>
    path[0] === "dispatch_holidays" ? `dispatch_holidays: ${message}` : path.join(".")
  )
  return `The store switches in the store's metadata are malformed (${named.join(", ")}): correct them in Admin, Settings › Store`
}

/** Who reads the switches: an operator's script, or a shopper's request. */
type Reader = "script" | "request"

/** A store's switches from its metadata, by the rule for switches that can't be read. */
export function storeSwitchesOf(
  metadata: unknown,
  reader: Reader,
  log: Pick<Logger, "warn"> = logger
): StoreMeta {
  const switches = readStoreMeta(metadata)
  if (switches) return switches
  if (reader === "script") {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "The store's switches can't be read from its metadata: run setup-store, which writes them (npx medusa exec ./src/scripts/setup-store.ts)"
    )
  }
  log.warn("store switches unreadable")
  return STORE_META_DEFAULTS
}
