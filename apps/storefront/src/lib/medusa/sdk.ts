import "server-only"

import Medusa from "@medusajs/js-sdk"

import { serverEnv } from "@/lib/env"

let client: Medusa | undefined

/** The one Medusa client. It is made on first use, and only the server holds it. */
export function medusa(): Medusa {
  client ??= new Medusa({
    baseUrl: serverEnv().medusaBackendUrl,
    publishableKey: serverEnv().medusaPublishableKey,
    auth: { type: "jwt", jwtTokenStorageMethod: "nostore" },
  })
  return client
}
