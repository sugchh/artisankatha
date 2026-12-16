import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import EmailOtpProviderService from "./service"

// The `email-otp` verification provider of the auth module (ADR 0130). medusa-config.ts registers
// it once, under the module's `verification.providers`.
export default ModuleProvider(Modules.AUTH, { services: [EmailOtpProviderService] })
