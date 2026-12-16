import {
  STORE_META_DEFAULTS,
  writeStoreMeta,
  type OrderingBodyOutput,
  type OrderingDTO,
  type PauseSwitches,
  type StorefrontDTO,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { Refusal } from "./errors"
import { storeSwitchesOf } from "./store-switches"
import type { Query } from "./warehouse"

// Whether the store takes orders (ADR 0126). The operator pauses ordering in Admin, the storefront
// says so on every page, and the backend starts no payment and takes no cash order until it opens
// again. A payment that began before the pause still makes its order: the money is on its way.

type StoreRecord = Readonly<{ id: string; name: string; metadata: unknown }>

/** The store's own record: Medusa keeps one, made when the backend first starts. */
export async function readStoreRecord(query: Query): Promise<StoreRecord> {
  const { data } = await query.graph({ entity: "store", fields: ["id", "name", "metadata"] })
  const [store] = data
  if (!store) throw new MedusaError(MedusaError.Types.NOT_FOUND, "The store has no record yet")
  return { id: store.id, name: store.name, metadata: store.metadata }
}

/** The pause as the metadata holds it: switches that can't be read answer as ordering open. */
function pauseOf(metadata: unknown): PauseSwitches {
  const { ordering_paused, paused_until } = storeSwitchesOf(metadata, "request")
  return { ordering_paused, paused_until: paused_until ?? null }
}

/** The store as the shop's pages read it. */
export function storefrontOf({ name, metadata }: Omit<StoreRecord, "id">): StorefrontDTO {
  return { store: { name, ...pauseOf(metadata) } }
}

/** The same switch as Admin's form reads it. */
export function orderingOf(metadata: unknown): OrderingDTO {
  return { ordering: pauseOf(metadata) }
}

/**
 * The store's metadata with ordering paused or open. Medusa writes the whole metadata at once, so
 * everything else in it is kept as it stands, a holiday the operator mistyped included. The day
 * goes when ordering opens.
 */
export function withOrdering(
  metadata: Readonly<Record<string, unknown>> | null,
  change: OrderingBodyOutput
): Record<string, unknown> {
  const { paused_until: _day, ...kept } = { ...metadata }
  return {
    ...writeStoreMeta(STORE_META_DEFAULTS),
    ...kept,
    v: STORE_META_DEFAULTS.v,
    ordering_paused: change.ordering_paused,
    ...(change.ordering_paused && change.paused_until ? { paused_until: change.paused_until } : {}),
  }
}

/** Refuses a new order while ordering is paused, with ordering_paused. */
export async function refuseWhilePaused(query: Query): Promise<void> {
  const { metadata } = await readStoreRecord(query)
  if (storeSwitchesOf(metadata, "request").ordering_paused) throw new Refusal("ordering_paused")
}

/** The same rule before Medusa's route that starts a payment, so Razorpay is asked for nothing. */
export async function refusePaymentsWhilePaused(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  await refuseWhilePaused(req.scope.resolve(ContainerRegistrationKeys.QUERY))
  next()
}
