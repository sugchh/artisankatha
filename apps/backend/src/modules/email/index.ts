import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import EmailProviderService from "./service"

// The store's email provider for Medusa's Notification module (ADR 0127). medusa-config.ts
// registers it with the id `email`, for the channel `email`. The rest of the backend sends through
// it with src/lib/send-email.ts.
export default ModuleProvider(Modules.NOTIFICATION, { services: [EmailProviderService] })
