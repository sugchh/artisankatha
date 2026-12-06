import { CACHE_TAGS } from "@artisankatha/shared"
import { cacheLife, cacheTag } from "next/cache"
import { connection } from "next/server"
import { z } from "zod"

import { readStore, storePath } from "@/lib/medusa/request"
import { isHandle } from "@/lib/piece"

// The kinds of piece are Medusa's product categories, which the operator names in Admin
// (ADR 0055). Medusa's own list route answers the active, public ones only, so a category the
// operator keeps internal, or switches off, has no page.

/** What the Store API's category list answers, as far as the store reads it. */
const CategoryList = z.object({
  product_categories: z.array(
    z.object({ name: z.string(), handle: z.string(), description: z.string().nullish() })
  ),
})

/** A kind of piece: its name heads its page, and its description, when it has one, opens it. */
export type Category = Readonly<{ name: string; handle: string; description: string | null }>

/** The most categories one read takes. The store has four, one level deep. */
const CATEGORY_MAX = 50

/**
 * One category by its handle, or null when Medusa lists none under it. A handle of the wrong shape
 * costs no read, and every other handle is looked up in the one cached list: an address nobody
 * was given adds no entry to the cache and asks Medusa nothing.
 */
export async function readCategory(handle: string): Promise<Category | null> {
  if (!isHandle(handle)) return null
  await connection()
  return (await categories()).find((category) => category.handle === handle) ?? null
}

/**
 * The first of a piece's categories that a shopper may see, or null: a piece's trail ends on it.
 * Medusa's answer for a piece lists every category it is in, the ones the operator keeps
 * internal too, so each handle is looked up in the one cached list of the categories shown.
 */
export async function readFirstCategory(handles: readonly string[]): Promise<Category | null> {
  await connection()
  const shown = await categories()
  for (const handle of handles) {
    const category = shown.find((candidate) => candidate.handle === handle)
    if (category) return category
  }
  return null
}

/** The handles of every category a shopper may see, from the one cached list. */
export async function readShownCategories(): Promise<ReadonlySet<string>> {
  await connection()
  return new Set((await categories()).map((category) => category.handle))
}

/** Every category a shopper may see, kept an hour and dropped with the catalogue's tag. */
async function categories(): Promise<Category[]> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  const { product_categories } = await readStore(
    CategoryList,
    storePath`/store/product-categories`,
    { fields: "name,handle,description", limit: CATEGORY_MAX }
  )
  return product_categories.map(({ name, handle, description }) => ({
    name,
    handle,
    description: description?.trim() || null,
  }))
}
