import { isIP } from "node:net"

import type { MedusaRequest } from "@medusajs/framework/http"
import { CLIENT_IP_HEADER, UNKNOWN_CLIENT_IP } from "@artisankatha/shared"

/**
 * The shopper's address, as the storefront's server forwards it (ADR 0091). No other header,
 * Express's `req.ip` or the socket's address is read: the socket is the storefront's. A missing,
 * blank or malformed value is `unknown`, so every such request shares one bucket, and no made-up
 * value opens a bucket of its own.
 */
export function clientIp(req: Pick<MedusaRequest, "headers">): string {
  const value = req.headers[CLIENT_IP_HEADER]
  if (typeof value !== "string") return UNKNOWN_CLIENT_IP
  const trimmed = value.trim()
  return isIP(trimmed) ? trimmed : UNKNOWN_CLIENT_IP
}
