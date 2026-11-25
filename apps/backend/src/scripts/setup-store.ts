import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createRegionsWorkflow,
  createShippingProfilesWorkflow,
  updateRegionsWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"

import { setUpDeliveryWorkflow } from "../workflows/set-up-delivery"

const STORE_NAME = "ArtisanKatha"
const CURRENCY = "inr"
const REGION = { name: "India", currency_code: CURRENCY, countries: ["in"] }
/** Cash on delivery: Medusa's own payment provider, which moves no money. */
export const CASH_ON_DELIVERY = "pp_system_default"
/** Razorpay: the store's own provider, in src/modules/razorpay. A backend with no keys has none. */
export const RAZORPAY = "pp_razorpay_razorpay"

/** The profile that Admin's "Default Shipping Profile" names. `medusa db:migrate` makes it. */
async function defaultProfileId(container: MedusaContainer): Promise<string> {
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const [profile] = await fulfillment.listShippingProfiles({ type: "default" })
  if (profile) return profile.id
  // A test's database has none.
  const { result } = await createShippingProfilesWorkflow(container).run({
    input: { data: [{ name: "Default Shipping Profile", type: "default" }] },
  })
  return result[0].id
}

/** Lets a sales channel deliver in India. A store that has a shipping option keeps the one it has. */
async function ensureDelivery(container: MedusaContainer, salesChannelId: string): Promise<void> {
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const [option] = await fulfillment.listShippingOptions({}, { take: 1 })
  if (option) return
  const shipping_profile_id = await defaultProfileId(container)
  await setUpDeliveryWorkflow(container).run({
    input: { sales_channel_id: salesChannelId, shipping_profile_id },
  })
}

/** A region as this script reads it: its id, and the payment providers that it takes. */
type RegionWithProviders = { id: string; payment_providers?: ({ id: string } | null)[] | null }

/** Lets the region take every way to pay that this backend has. One that it takes already stays. */
async function ensurePayment(container: MedusaContainer): Promise<void> {
  const payment = container.resolve(Modules.PAYMENT)
  const ways = { id: [CASH_ON_DELIVERY, RAZORPAY], is_enabled: true }
  const offered = (await payment.listPaymentProviders(ways)).map(({ id }) => id)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "region",
    fields: ["id", "payment_providers.id"],
    filters: { name: REGION.name },
  })
  // Medusa writes this answer's types when its dev server runs, and a fresh clone has none.
  const [region] = data as RegionWithProviders[]
  if (!region) throw new Error("No region exists. This script makes one before it asks.")
  const taken = (region.payment_providers ?? []).flatMap((provider) => provider?.id ?? [])
  const missing = offered.filter((id) => !taken.includes(id))
  if (missing.length === 0) return
  await updateRegionsWorkflow(container).run({
    input: {
      selector: { id: region.id },
      update: { payment_providers: [...taken, ...missing] },
    },
  })
}

/**
 * Sets the store up to sell in India, in rupees. A second run changes nothing.
 * Returns the key that the storefront sends with every request.
 */
export async function setupStore(container: MedusaContainer): Promise<{ publishableKey: string }> {
  const [store] = await container
    .resolve(Modules.STORE)
    .listStores({}, { relations: ["supported_currencies"] })
  if (!store) {
    throw new Error("No store exists. Medusa makes one when the backend starts.")
  }
  const [currency, ...others] = store.supported_currencies ?? []
  const sellsInRupeesOnly =
    currency?.currency_code === CURRENCY && currency.is_default && others.length === 0
  if (store.name !== STORE_NAME || !sellsInRupeesOnly) {
    await updateStoresWorkflow(container).run({
      input: {
        selector: { id: store.id },
        update: {
          name: STORE_NAME,
          supported_currencies: [{ currency_code: CURRENCY, is_default: true }],
        },
      },
    })
  }

  const regions = await container.resolve(Modules.REGION).listRegions({ name: REGION.name })
  if (regions.length === 0) {
    await createRegionsWorkflow(container).run({ input: { regions: [REGION] } })
  }
  await ensurePayment(container)
  if (!store.default_sales_channel_id) {
    throw new Error("The store has no sales channel. Medusa makes one when the backend starts.")
  }
  await ensureDelivery(container, store.default_sales_channel_id)

  const [key] = await container.resolve(Modules.API_KEY).listApiKeys({ type: "publishable" })
  if (!key) {
    throw new Error("No publishable key exists. Medusa makes one when the backend starts.")
  }
  return { publishableKey: key.token }
}

export default async function run({ container }: ExecArgs): Promise<void> {
  const { publishableKey } = await setupStore(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info(`The storefront's publishable key: ${publishableKey}`)
}
