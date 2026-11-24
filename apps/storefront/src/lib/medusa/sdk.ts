import "server-only"

import Medusa from "@medusajs/js-sdk"

let client: Medusa | undefined

/** Reads one setting from the environment, and stops the request when it is missing. */
export function setting(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`${name} is not set. Copy .env.example to .env.local in apps/storefront.`)
  }
  return value
}

/** The one Medusa client. It is made on first use, and only the server holds it. */
export function medusa(): Medusa {
  client ??= new Medusa({
    baseUrl: setting("MEDUSA_BACKEND_URL"),
    publishableKey: setting("MEDUSA_PUBLISHABLE_KEY"),
    auth: { type: "jwt", jwtTokenStorageMethod: "nostore" },
  })
  return client
}
