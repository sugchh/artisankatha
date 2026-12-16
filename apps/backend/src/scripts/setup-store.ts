import {
  BUSINESS,
  CASH_ON_DELIVERY,
  RAZORPAY,
  STORE_META_DEFAULTS,
  isIndianPin,
  isIndianStateCode,
  readStoreMeta,
  writeStoreMeta,
  type AppEnv,
} from "@artisankatha/shared"
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createPricePreferencesWorkflow,
  createRegionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateApiKeysWorkflow,
  updatePricePreferencesWorkflow,
  updateRegionsWorkflow,
  updateSalesChannelsWorkflow,
  updateStoresWorkflow,
  updateTaxRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { config, scriptArguments } from "../config/env"
import { storeSwitchesProblem } from "../lib/store-switches"
import { WAREHOUSE_FIRST } from "../lib/warehouse"
import { GST_PROVIDER_ID } from "../modules/gst"
import { setUpDeliveryWorkflow } from "../workflows/set-up-delivery"

// Medusa's boot already makes a store, a sales channel and a publishable key under its own names.
// setup-store takes them as the store's own and renames them, so a fresh database ends with one of
// each, not two.

export type SetupKind =
  | "store"
  | "sales_channel"
  | "publishable_key"
  | "region"
  | "payment_provider"
  | "price_preference"
  | "tax_region"
  | "warehouse"
  | "shipping_profile"
  | "shipping_option"

export type SetupItem = Readonly<{ kind: SetupKind; description: string }>

export type SetupStoreOptions = Readonly<{ appEnv: AppEnv; check: boolean }>

export type SetupStoreResult = Readonly<{
  /** The live publishable key linked to the storefront's sales channel, when one exists. */
  publishableKey: string | undefined
  /** What was missing when the run began: reported by `--check`, filled otherwise. */
  missing: readonly SetupItem[]
}>

const STORE_NAME = BUSINESS.trade_name
const CHANNEL_NAME = `${BUSINESS.trade_name} Storefront`
const CURRENCY = "inr"
const REGION = { name: "India", currency_code: CURRENCY, countries: ["in"], is_tax_inclusive: true }
// The names Medusa's boot gives its defaults. A record still named so is the store's to rename.
const MEDUSA_NAMES = {
  store: "Medusa Store",
  channel: "Default Sales Channel",
  key: "Default Publishable API Key",
}
// Development and tests only: production never invents a warehouse. A made-up address, since the
// Store API shows it to anyone with the publishable key and a cart.
const DEMO_WAREHOUSE = {
  name: "Studio (demo address)",
  address: {
    address_1: "Demo studio, not the pickup address",
    city: "Purulia",
    province: "in-wb",
    postal_code: "723155",
    country_code: "in",
  },
}
// What a courier needs to collect from the warehouse.
const WAREHOUSE_FIELDS = [
  "address_1",
  "city",
  "province",
  "postal_code",
  "country_code",
  "phone",
] as const
const LOCATIONS_PAGE = "Admin, Settings › Locations & Shipping"

type Run = Readonly<{
  container: MedusaContainer
  logger: { info(message: string): void }
  production: boolean
  check: boolean
  missing: SetupItem[]
}>

type Store = Readonly<{ id: string; name: string; default_sales_channel_id?: string | null }>
type PublishableKey = Readonly<{
  id: string
  token: string
  title: string
  revoked_at: Date | null
  sales_channels?: readonly ({ id: string } | null)[] | null
}>
type Warehouse = Readonly<{
  id: string
  name: string
  address: Partial<Record<(typeof WAREHOUSE_FIELDS)[number], string | null>> | null
  sales_channels?: readonly ({ id: string } | null)[] | null
}>

/** The whole run behind the script's arguments, so a test can drive it with any APP_ENV. */
export async function runSetupStore(
  container: MedusaContainer,
  options: SetupStoreOptions
): Promise<SetupStoreResult> {
  const run: Run = {
    container,
    logger: container.resolve(ContainerRegistrationKeys.LOGGER),
    production: options.appEnv === "production",
    check: options.check,
    missing: [],
  }
  if (run.production && !run.check) {
    // Before the first write, so a refused run leaves nothing behind.
    const problem = warehouseProblem(await findWarehouse(run))
    if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
  }

  const store = await ensureStore(run)
  const channelId = await ensureSalesChannel(run, store)
  const key = await ensurePublishableKey(run, channelId)
  const regionId = await ensureRegion(run)
  await ensurePaymentProviders(run, regionId)
  await ensurePricePreferences(run, regionId)
  await ensureTaxRegion(run)
  const warehouse = await ensureWarehouse(run, channelId)
  const profileId = await ensureShippingProfile(run)
  await ensureDelivery(run, warehouse, profileId)

  const count = run.missing.length
  if (run.check) {
    run.logger.info(
      count === 0
        ? "setup-store --check: the store is complete"
        : `setup-store --check: ${count} item(s) missing`
    )
  } else {
    run.logger.info(
      count === 0 ? "setup-store: nothing to create" : `setup-store: created ${count} item(s)`
    )
  }
  run.logger.info(
    key
      ? `MEDUSA_PUBLISHABLE_KEY=${key}`
      : "MEDUSA_PUBLISHABLE_KEY: none yet; run setup-store to make one"
  )
  return { publishableKey: key, missing: run.missing }
}

/** Sets the store up, as the browser and backend tests need it, and returns the storefront's key. */
export async function setupStore(container: MedusaContainer): Promise<{ publishableKey: string }> {
  const { publishableKey } = await runSetupStore(container, { appEnv: config.appEnv, check: false })
  if (!publishableKey) throw new Error("setup-store ended with no publishable key")
  return { publishableKey }
}

/** Puts an item on the list of what was missing when the run began, and says so. */
function report(run: Run, kind: SetupKind, description: string): void {
  run.missing.push({ kind, description })
  run.logger.info(`${run.check ? "missing" : "created"}: ${description}`)
}

/** A missing item: written now, or under `--check` only reported. */
async function fill<Result>(
  run: Run,
  kind: SetupKind,
  description: string,
  write: () => Promise<Result>
): Promise<Result | undefined> {
  const result = run.check ? undefined : await write()
  report(run, kind, description)
  return result
}

/**
 * The store's name, its one currency and its switches. A name the operator chose in Admin stays,
 * and so do switches the operator edited.
 */
async function ensureStore(run: Run): Promise<Store> {
  const [store] = await run.container
    .resolve(Modules.STORE)
    .listStores({}, { relations: ["supported_currencies"] })
  if (!store) throw new Error("No store exists. Medusa makes one when the backend starts.")
  const [currency, ...others] = store.supported_currencies ?? []
  const rupeesOnly =
    currency?.currency_code === CURRENCY && currency.is_default && others.length === 0
  const name = store.name === MEDUSA_NAMES.store ? STORE_NAME : store.name
  if (name !== store.name || !rupeesOnly) {
    await fill(run, "store", `store ${name} in rupees`, () =>
      updateStoresWorkflow(run.container).run({
        input: {
          selector: { id: store.id },
          // Medusa writes the currency's price preference from is_tax_inclusive (ADR 0117).
          update: {
            name,
            supported_currencies: [
              { currency_code: CURRENCY, is_default: true, is_tax_inclusive: true },
            ],
          },
        },
      })
    )
  }
  const problem = storeSwitchesProblem(store.metadata)
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
  if (!readStoreMeta(store.metadata)) {
    // No dispatch holidays: the operator enters them in the metadata editor, and the seed fills in
    // the national ones. Ordering is open, but a new production store starts paused, and the
    // operator opens it in Admin once the first order can be packed (ADR 0126).
    const metadata = writeStoreMeta({ ...STORE_META_DEFAULTS, ordering_paused: run.production })
    await fill(run, "store", "store switches, with no dispatch holidays", () =>
      updateStoresWorkflow(run.container).run({
        input: { selector: { id: store.id }, update: { metadata } },
      })
    )
  }
  return store
}

/** The store's default sales channel, under the business record's name. */
async function ensureSalesChannel(run: Run, store: Store): Promise<string> {
  const id = store.default_sales_channel_id
  if (!id)
    throw new Error("The store has no sales channel. Medusa makes one when the backend starts.")
  const channel = await run.container.resolve(Modules.SALES_CHANNEL).retrieveSalesChannel(id)
  if (channel.name === MEDUSA_NAMES.channel) {
    await fill(run, "sales_channel", `sales channel ${CHANNEL_NAME}`, () =>
      updateSalesChannelsWorkflow(run.container).run({
        input: { selector: { id }, update: { name: CHANNEL_NAME } },
      })
    )
  }
  return id
}

/**
 * The storefront's key: a live publishable key linked to the sales channel. Medusa's own is
 * renamed, and one the operator renamed in Admin stays as it is. With none live, a new one is
 * made, so a revoked key is replaced at the next run.
 */
async function ensurePublishableKey(run: Run, channelId: string): Promise<string | undefined> {
  const query = run.container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "api_key",
    fields: ["id", "token", "title", "revoked_at", "sales_channels.id"],
    filters: { type: "publishable" },
  })
  const live = (data as PublishableKey[]).filter(
    (key) =>
      !key.revoked_at && (key.sales_channels ?? []).some((channel) => channel?.id === channelId)
  )
  const key = live.find(({ title }) => title === CHANNEL_NAME) ?? live[0]
  if (key?.title === MEDUSA_NAMES.key) {
    await fill(run, "publishable_key", `publishable key ${CHANNEL_NAME}`, () =>
      updateApiKeysWorkflow(run.container).run({
        input: { selector: { id: key.id }, update: { title: CHANNEL_NAME } },
      })
    )
  }
  if (key) return key.token
  return fill(
    run,
    "publishable_key",
    `publishable key ${CHANNEL_NAME}, linked to the sales channel`,
    async () => {
      const { result } = await createApiKeysWorkflow(run.container).run({
        input: {
          api_keys: [{ title: CHANNEL_NAME, type: "publishable", created_by: "setup-store" }],
        },
      })
      await linkSalesChannelsToApiKeyWorkflow(run.container).run({
        input: { id: result[0].id, add: [channelId] },
      })
      return result[0].token
    }
  )
}

/** The region India, in rupees. */
async function ensureRegion(run: Run): Promise<string | undefined> {
  const [region] = await run.container.resolve(Modules.REGION).listRegions({ name: REGION.name })
  if (region) return region.id
  return fill(run, "region", `region ${REGION.name} in rupees`, async () => {
    const { result } = await createRegionsWorkflow(run.container).run({
      input: { regions: [REGION] },
    })
    return result[0].id
  })
}

/**
 * The region takes the ways to pay that this backend has, and no other (ADR 0100). Each one it
 * lacks is an item, and so is each other provider, such as Medusa's own system provider, whose
 * sessions skip the store's rules for cash. Medusa's region update writes the whole list at once.
 */
async function ensurePaymentProviders(run: Run, regionId: string | undefined): Promise<void> {
  const ways = { id: [RAZORPAY, CASH_ON_DELIVERY], is_enabled: true }
  const registered = (await run.container.resolve(Modules.PAYMENT).listPaymentProviders(ways)).map(
    ({ id }) => id
  )
  const offered = ways.id.filter((id) => registered.includes(id))
  let taken: string[] = []
  if (regionId) {
    const { data } = await run.container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "region",
      fields: ["payment_providers.id"],
      filters: { id: regionId },
    })
    // Medusa writes this answer's types when its dev server runs, and a fresh clone has none.
    const [region] = data as { payment_providers?: ({ id: string } | null)[] | null }[]
    taken = (region?.payment_providers ?? []).flatMap((provider) => provider?.id ?? [])
  }
  const added = offered.filter((id) => !taken.includes(id))
  const removed = taken.filter((id) => !offered.includes(id))
  if (added.length + removed.length === 0) return
  if (!run.check && regionId) {
    await updateRegionsWorkflow(run.container).run({
      input: { selector: { id: regionId }, update: { payment_providers: offered } },
    })
  }
  for (const id of added) {
    report(run, "payment_provider", `payment provider ${id} in region ${REGION.name}`)
  }
  for (const id of removed) {
    report(run, "payment_provider", `payment provider ${id} taken off region ${REGION.name}`)
  }
}

/**
 * Prices are entered with GST in them, which the GST provider's sums take for granted (ADR 0117).
 * Medusa reads a region's preference only for a price with a region rule, and the currency's for
 * every other rupee price, which is how Admin and the seed enter them, so both are tax-inclusive.
 * A region made by this run is made so already.
 */
async function ensurePricePreferences(run: Run, regionId: string | undefined): Promise<void> {
  await ensureTaxInclusive(run, "currency_code", CURRENCY, `currency ${CURRENCY.toUpperCase()}`)
  if (regionId) await ensureTaxInclusive(run, "region_id", regionId, `region ${REGION.name}`)
}

async function ensureTaxInclusive(
  run: Run,
  attribute: "currency_code" | "region_id",
  value: string,
  label: string
): Promise<void> {
  const { data } = await run.container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "price_preference",
    fields: ["id", "is_tax_inclusive"],
    filters: { attribute, value },
  })
  const preference = data[0]
  if (preference?.is_tax_inclusive) return
  await fill(run, "price_preference", `tax-inclusive prices for ${label}`, () =>
    preference
      ? updatePricePreferencesWorkflow(run.container).run({
          input: { selector: { id: preference.id }, update: { is_tax_inclusive: true } },
        })
      : createPricePreferencesWorkflow(run.container).run({
          input: [{ attribute, value, is_tax_inclusive: true }],
        })
  )
}

/**
 * The tax region India on the store's GST provider. One made before the provider existed runs on
 * Medusa's own system provider, which charges nothing, and is moved across.
 */
async function ensureTaxRegion(run: Run): Promise<void> {
  const { data } = await run.container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "tax_region",
    fields: ["id", "province_code", "provider_id"],
    filters: { country_code: "in" },
  })
  const taxRegion = data.find((candidate) => !candidate.province_code)
  if (taxRegion?.provider_id === GST_PROVIDER_ID) return
  await fill(run, "tax_region", `tax region India on the provider ${GST_PROVIDER_ID}`, () =>
    taxRegion
      ? updateTaxRegionsWorkflow(run.container).run({
          input: [{ id: taxRegion.id, provider_id: GST_PROVIDER_ID }],
        })
      : createTaxRegionsWorkflow(run.container).run({
          input: [{ country_code: "in", provider_id: GST_PROVIDER_ID }],
        })
  )
}

/** The store's one stock location: the one the operator entered in Admin, or the first there is. */
async function findWarehouse(run: Run): Promise<Warehouse | undefined> {
  const { data } = await run.container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "stock_location",
    fields: ["id", "name", "address.*", "sales_channels.id"],
    pagination: WAREHOUSE_FIRST,
  })
  return (data as Warehouse[])[0]
}

/** Why production can't send parcels from this warehouse, or nothing when it can. */
function warehouseProblem(warehouse: Warehouse | undefined): string | undefined {
  if (!warehouse) {
    return `Production has no warehouse, and setup-store never invents one. In ${LOCATIONS_PAGE}, create the stock location with the pickup address (address line, city, state, PIN, country India) and a phone.`
  }
  const address = warehouse.address ?? {}
  const absent = WAREHOUSE_FIELDS.filter((field) => !address[field]?.trim())
  if (absent.length > 0)
    return `The warehouse ${warehouse.name} has no ${absent.join(", ")}. Complete its address in ${LOCATIONS_PAGE}.`
  const wrong = [
    ...(address.country_code?.toLowerCase() === "in" ? [] : ["country_code (India)"]),
    ...(isIndianStateCode(address.province ?? "") ? [] : ["province (a code such as in-wb)"]),
    ...(isIndianPin(address.postal_code ?? "") ? [] : ["postal_code (a six-digit PIN)"]),
  ]
  if (wrong.length > 0)
    return `The warehouse ${warehouse.name} has a wrong ${wrong.join(", ")}. Correct its address in ${LOCATIONS_PAGE}.`
  return undefined
}

/**
 * Where the parcels leave from, linked to the sales channel. In development and tests a demo
 * studio stands in. In production the operator's own must be complete, or the run stops.
 */
async function ensureWarehouse(run: Run, channelId: string): Promise<Warehouse | undefined> {
  const existing = await findWarehouse(run)
  const problem = run.production ? warehouseProblem(existing) : undefined
  if (problem) {
    // Only `--check` comes this far: a run stops before its first write.
    report(run, "warehouse", problem)
    return undefined
  }
  const warehouse: Warehouse | undefined =
    existing ??
    (await fill(run, "warehouse", `stock location ${DEMO_WAREHOUSE.name}`, async () => {
      const { result } = await createStockLocationsWorkflow(run.container).run({
        input: { locations: [DEMO_WAREHOUSE] },
      })
      return { id: result[0].id, name: result[0].name, address: DEMO_WAREHOUSE.address }
    }))
  if (!warehouse) return undefined
  if (!(warehouse.sales_channels ?? []).some((channel) => channel?.id === channelId)) {
    await fill(
      run,
      "warehouse",
      `stock location ${warehouse.name}, linked to the sales channel`,
      () =>
        linkSalesChannelsToStockLocationWorkflow(run.container).run({
          input: { id: warehouse.id, add: [channelId] },
        })
    )
  }
  return warehouse
}

/** The profile that Admin's "Default Shipping Profile" names. `medusa db:migrate` makes it. */
async function ensureShippingProfile(run: Run): Promise<string | undefined> {
  const fulfillment = run.container.resolve(Modules.FULFILLMENT)
  const [profile] = await fulfillment.listShippingProfiles({ type: "default" })
  if (profile) return profile.id
  return fill(run, "shipping_profile", "the default shipping profile", async () => {
    const { result } = await createShippingProfilesWorkflow(run.container).run({
      input: { data: [{ name: "Default Shipping Profile", type: "default" }] },
    })
    return result[0].id
  })
}

/** Delivery anywhere in India from the warehouse. A store that has a shipping option keeps it. */
async function ensureDelivery(
  run: Run,
  warehouse: Warehouse | undefined,
  profileId: string | undefined
): Promise<void> {
  const [option] = await run.container
    .resolve(Modules.FULFILLMENT)
    .listShippingOptions({}, { take: 1 })
  if (option) return
  await fill(run, "shipping_option", "delivery in India, Standard delivery", async () => {
    if (!warehouse || !profileId)
      throw new Error("No warehouse or shipping profile to deliver from")
    await setUpDeliveryWorkflow(run.container).run({
      input: { stock_location_id: warehouse.id, shipping_profile_id: profileId },
    })
  })
}

/**
 * `npx medusa exec ./src/scripts/setup-store.ts`, and `-- --check` after it to read without
 * writing. Medusa's CLI refuses an option it doesn't know, so `--check` comes after `--`.
 */
export default async function run({ container }: ExecArgs): Promise<void> {
  const words = scriptArguments(process.argv)
  const unknown = words.filter((word) => word !== "--check")
  if (unknown.length > 0)
    throw new Error(`setup-store takes only --check, not ${unknown.join(" ")}`)
  const check = words.includes("--check")
  const { missing } = await runSetupStore(container, { appEnv: config.appEnv, check })
  if (check && missing.length > 0) {
    throw new Error("setup-store --check: run setup-store to make what is missing")
  }
}
