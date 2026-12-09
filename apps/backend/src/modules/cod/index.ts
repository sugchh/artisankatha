import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import CodPaymentProviderService from "./service"

// The store's own cash-on-delivery provider of Medusa's payment module (ADR 0100). medusa-config.ts
// registers it with the id `cod`, and setup-store offers it in the region India.
export default ModuleProvider(Modules.PAYMENT, { services: [CodPaymentProviderService] })

/** The provider's id as the payment module stores it: `pp_`, the identifier, then the config's id. */
export const COD_PROVIDER_ID = `pp_${CodPaymentProviderService.identifier}_cod`
