import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import ShiprocketProviderService from "./service"

export { STANDARD_DELIVERY, type BookedShipment } from "./service"

// The store's own Shiprocket provider of Medusa's fulfilment module (ADR 0141). medusa-config.ts
// registers it with the id `shiprocket`, and setup-store puts Standard delivery on it. Shiprocket's
// client (client.ts) lives beside it.
export default ModuleProvider(Modules.FULFILLMENT, { services: [ShiprocketProviderService] })

/** The provider's id as the fulfilment module stores it: the identifier, then the config's id. */
export const SHIPROCKET_PROVIDER_ID = `${ShiprocketProviderService.identifier}_shiprocket`
