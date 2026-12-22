import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import lockingRedis from "@medusajs/medusa/locking-redis"

import InTurnLockingProvider from "./service"

// The store's own provider of Medusa's locking module (ADR 0167), over Medusa's Redis one, whose
// loader opens the connection to Redis. medusa-config.ts registers it with the id `locking`.
export default ModuleProvider(Modules.LOCKING, {
  services: [InTurnLockingProvider],
  loaders: lockingRedis.loaders,
})
