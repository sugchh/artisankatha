import { createHash, timingSafeEqual } from "node:crypto"

import { CACHE_TAGS } from "@artisankatha/shared"
import { revalidateTag } from "next/cache"
import { z } from "zod"

import { serverEnv } from "@/lib/env"

/** What the backend posts: one or more of the storefront's cache tags. */
const RevalidateBody = z.object({ tags: z.array(z.enum(CACHE_TAGS)).min(1) })

/**
 * POST /api/revalidate (ADR 0050): the backend names the cache tags a change touched, and each one
 * expires at once, so the next request reads Medusa afresh. A caller without the store's secret
 * gets 401 before its body is read. Any other body gets 400, and nothing expires. The backend
 * reads the status alone.
 */
export async function POST(request: Request): Promise<Response> {
  if (!hasSecret(request)) return new Response(null, { status: 401 })
  const body: unknown = await request.json().catch(() => undefined)
  const parsed = RevalidateBody.safeParse(body)
  if (!parsed.success) return new Response(null, { status: 400 })
  // { expire: 0 } and not "max": "max" answers the next request with the old page while it
  // refreshes, so an operator who checks an edit would see the page they just changed.
  for (const tag of parsed.data.tags) revalidateTag(tag, { expire: 0 })
  return new Response(null, { status: 204 })
}

// Whether the request carries `Authorization: Bearer <REVALIDATE_SECRET>`. Both sides are hashed
// first, so timingSafeEqual compares two values of one length, and how long it takes tells the
// caller nothing about the secret.
function hasSecret(request: Request): boolean {
  const sent = request.headers.get("authorization") ?? ""
  return timingSafeEqual(sha256(sent), sha256(`Bearer ${serverEnv().revalidateSecret}`))
}

const sha256 = (value: string): Buffer => createHash("sha256").update(value).digest()
