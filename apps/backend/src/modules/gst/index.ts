import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import GstTaxProvider from "./service"

// The store's own `gst` provider of Medusa's tax module (ADR 0117). medusa-config.ts registers it
// with the id `gst`, and setup-store puts the tax region India on it.
export default ModuleProvider(Modules.TAX, { services: [GstTaxProvider] })

/** The provider's id as the tax module stores it: `tp_`, the identifier, then the config's id. */
export const GST_PROVIDER_ID = `tp_${GstTaxProvider.identifier}_gst`
