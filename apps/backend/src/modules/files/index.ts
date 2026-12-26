import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import StoreFileProvider from "./service"

// The store's own provider of Medusa's File module (ADR 0214), over Medusa's two: R2's, or its local
// one. medusa-config.ts registers it with the id `files`.
export default ModuleProvider(Modules.FILE, { services: [StoreFileProvider] })
