import { readFile } from "node:fs/promises"
import path from "node:path"

import {
  CRAFT_HANDLES,
  GST_RATE_CLASSES,
  IsoStateCode,
  MATERIAL_KEYS,
  BUILT_IN_VALUES,
  ProductDetailsV1,
  ProductHandle,
  SHOT_TYPES,
  STOCK_NATURES,
  SpecV1,
  WhatsIncludedV1,
  lintClaims,
  resolveFacts,
  type ProductDetails,
} from "@artisankatha/shared"
import type {
  CreateProductVariantWorkflowInputDTO,
  CreateProductWorkflowInputDTO,
  HttpTypes,
} from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"

import { refuseSeed } from "../lib/refusals"
import { READY_TO_SHIP_DISPATCH_DAYS_MAX } from "../lib/serviceability"
import { ARRIVAL_BATCH_HANDLES } from "./data/batches"
import { CATEGORY_HANDLES } from "./data/categories"
import { ITEM_TYPE_VALUES } from "./data/item-types"

// seed/catalogue.json, the seed's one data file: the old store's 73 pieces, cleaned once by hand,
// with each photograph's name, hash, size, alt text and kind of shot. SeedCatalogueV1 reads it
// before anything is written, so a bad edit fails the unit test rather than a seed run. The schema
// names only the keys the seed reads, and zod drops the rest: the old store's notes, which the seed
// never reads. A saved fact is the owner's word (ADR 0112), so the seed saves a piece's facts as
// they are. Four records carry the states the storefront must draw and the real catalogue has no
// piece in yet: a saree with a blouse-piece option whose second value is sold out, a bedspread made
// to order, a hand fan of assorted designs and a sold one-of-a-kind turtle.

/** A seed photograph's name: `<handle>-<n>-<hash12>.webp`, its piece, its place in the gallery and its hash. */
export const SEED_PHOTO_NAME = /^([a-z0-9]+(?:-[a-z0-9]+)*)-([1-9]|1[0-2])-([0-9a-f]{12})\.webp$/

/** Every dash, the hyphen included: none may appear in an alt text. */
const DASH = /\p{Pd}/u

const sha256 = z.string().regex(/^[0-9a-f]{64}$/, "a lower-case hex sha256")
const positive = z.int().positive()
const nonNegative = z.int().nonnegative()

const SeedImageV1 = z.object({
  file: z.string().regex(SEED_PHOTO_NAME, "<handle>-<n>-<hash12>.webp"),
  sha256,
  bytes: positive,
  width: positive,
  height: positive,
  alt: z
    .string()
    .trim()
    .min(1)
    .refine((alt) => !DASH.test(alt), "an alt sentence has no dash of any kind"),
  shot_type: z.enum(SHOT_TYPES),
})

// One value of a record's option: the value, its price in whole rupees and its stock. The parcel
// is the record's.
const SeedOptionVariantV1 = z.object({
  value: z.string().trim().min(1),
  price: positive,
  quantity: nonNegative,
})

// One option, such as "Blouse piece", with a variant for each value. A record has an option, or a
// price and a stock of its own, never both (below).
const SeedOptionV1 = z
  .object({
    title: z.string().trim().min(1),
    variants: z.array(SeedOptionVariantV1).min(2),
  })
  .refine(
    (option) =>
      new Set(option.variants.map((variant) => variant.value)).size === option.variants.length,
    "each option value once"
  )

const SeedProductV1 = z.object({
  handle: ProductHandle,
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  craft_key: z.enum(CRAFT_HANDLES),
  /** The district the piece comes from. Its state is the file's. */
  district: z.string().trim().min(1),
  item_type: z.enum(ITEM_TYPE_VALUES),
  category: z.enum(CATEGORY_HANDLES),
  /** The arrival batch the piece came in, or null for none. */
  batch: z.enum(ARRIVAL_BATCH_HANDLES).nullable(),
  /** The one variant's price in whole rupees; absent when the record has an option. */
  price: positive.optional(),
  /** The one variant's stock; absent when the record has an option. */
  quantity: nonNegative.optional(),
  option: SeedOptionV1.optional(),
  stock_nature: z.enum(STOCK_NATURES),
  /** The days before dispatch, which a made-to-order piece states and a ready one may leave out. */
  dispatch_days: z
    .object({ min: nonNegative, max: nonNegative })
    .refine((days) => days.min <= days.max, "min is at most max")
    .optional(),
  whats_included: WhatsIncludedV1,
  /** What the shopper gets of an assorted design: one of the designs photographed, chosen by us. */
  assorted_note: z.string().trim().min(1).nullable().default(null),
  materials: z.array(z.enum(MATERIAL_KEYS)).min(1),
  specs: z.array(SpecV1).min(1),
  care_text: z.string().trim().min(1),
  gst_rate_class: z.enum(GST_RATE_CLASSES),
  hs_code: z.string().regex(/^\d{4,8}$/),
  /** The packed parcel, in grams and centimetres, for every variant. */
  parcel: z.object({ weight: positive, length: positive, width: positive, height: positive }),
  /** The photographs in the gallery's order: the number in each name is its place. */
  images: z.array(SeedImageV1).min(1).max(12),
})

export const SeedCatalogueV1 = z
  .object({
    v: z.literal(1),
    /** The one state every piece of the file comes from. */
    state: z.object({ code: IsoStateCode }),
    products: z.array(SeedProductV1).min(1),
  })
  .superRefine((catalogue, context) => {
    const seen = new Set<string>()
    catalogue.products.forEach((product, index) => {
      const at = (...rest: (string | number)[]) => ["products", index, ...rest]
      if (seen.has(product.handle)) {
        context.addIssue({ code: "custom", path: at("handle"), message: "a duplicate handle" })
      }
      seen.add(product.handle)
      const own = product.price !== undefined && product.quantity !== undefined
      if (product.option ? product.price !== undefined || product.quantity !== undefined : !own) {
        context.addIssue({
          code: "custom",
          path: at("option"),
          message: "a price and a quantity, or an option with a variant per value, never both",
        })
      }
      if (product.stock_nature === "made_to_order" && product.dispatch_days === undefined) {
        context.addIssue({
          code: "custom",
          path: at("dispatch_days"),
          message: "a made-to-order piece states its dispatch days",
        })
      }
      product.images.forEach((image, position) => {
        const expected = `${product.handle}-${position + 1}-${image.sha256.slice(0, 12)}.webp`
        if (image.file !== expected) {
          context.addIssue({
            code: "custom",
            path: at("images", position, "file"),
            message: `the photograph at position ${position + 1} is named ${expected}`,
          })
        }
        if ((position === 0) !== (image.shot_type === "hero")) {
          context.addIssue({
            code: "custom",
            path: at("images", position, "shot_type"),
            message: "photograph 1, and only photograph 1, is the hero shot",
          })
        }
      })
    })
  })

  // Each piece carries the file's state, so whoever writes a piece needs no more than its record.
  .transform((catalogue) => ({
    ...catalogue,
    products: catalogue.products.map((product) => ({
      ...product,
      state_code: catalogue.state.code,
    })),
  }))

export type SeedCatalogue = z.infer<typeof SeedCatalogueV1>
export type SeedProduct = SeedCatalogue["products"][number]
export type SeedImage = SeedProduct["images"][number]

/**
 * The seed's folder, seed/ at the backend's root, which holds catalogue.json and photos/: where
 * the seed scripts read the catalogue from.
 */
export const seedFolder = () => path.join(process.cwd(), "seed")

/** Reads the catalogue file, or refuses with seed_catalogue_invalid and every problem in it. */
export async function readSeedCatalogue(file: string): Promise<SeedCatalogue> {
  const parsed = SeedCatalogueV1.safeParse(JSON.parse(await readFile(file, "utf8")))
  if (!parsed.success) {
    refuseSeed(
      "seed_catalogue_invalid",
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    )
  }
  return parsed.data
}

/** Whose every seed photograph is: the owner's own photograph of the piece. */
export const OWNER_PHOTO_LICENCE = "Owner's own photograph"

/** One variant a record makes: its title (the option's value), the option it answers, its price and its stock. */
export type SeedVariant = Readonly<{
  title: string
  option_title: string
  price: number
  quantity: number
}>

/**
 * A record's variants, in the order the piece lists them: one for each value of its option, or
 * one named Default, the name of a piece with one variant. The schema has made sure a record
 * without an option has its own price and quantity.
 */
export function seedVariants(product: SeedProduct): SeedVariant[] {
  if (product.option) {
    const { title, variants } = product.option
    return variants.map((variant) => ({ title: variant.value, option_title: title, ...variant }))
  }
  return [
    {
      title: "Default",
      option_title: "Default",
      price: product.price!,
      quantity: product.quantity!,
    },
  ]
}

/** Where a record's piece goes: the ids the seed looked up, and its status. */
export type SeedProductPlacement = Readonly<{
  status: "draft" | "published"
  type_id: string
  category_id: string
  collection_id?: string
  shipping_profile_id: string
  sales_channel_id: string
}>

/**
 * createProductsWorkflow's input with each variant's rank, which Medusa saves and Admin's product
 * form sends, though the workflow's input type leaves it out.
 */
export type SeedProductInput = Omit<
  CreateProductWorkflowInputDTO,
  "images" | "thumbnail" | "variants"
> & {
  variants: (CreateProductVariantWorkflowInputDTO &
    Pick<HttpTypes.AdminCreateProductVariant, "variant_rank">)[]
}

/**
 * The Medusa product of one record: its variants ranked in the record's order, each with its price
 * in whole rupees and the record's parcel, stock managed with no backorders, in the storefront's
 * sales channel. The photographs are the caller's to add, once they are uploaded, and the SKUs the
 * facts workflow's, as Admin's facts form writes them.
 */
export function seedProductInput(
  product: SeedProduct,
  placement: SeedProductPlacement
): SeedProductInput {
  const variants = seedVariants(product)
  return {
    title: product.title,
    handle: product.handle,
    description: product.description,
    status: placement.status,
    type_id: placement.type_id,
    category_ids: [placement.category_id],
    collection_id: placement.collection_id,
    hs_code: product.hs_code,
    shipping_profile_id: placement.shipping_profile_id,
    sales_channels: [{ id: placement.sales_channel_id }],
    options: [
      {
        title: variants[0]?.option_title ?? "Default",
        values: variants.map((variant) => variant.title),
      },
    ],
    variants: variants.map((variant, index) => ({
      title: variant.title,
      variant_rank: index,
      options: { [variant.option_title]: variant.title },
      manage_inventory: true,
      allow_backorder: false,
      prices: [{ amount: variant.price, currency_code: "inr" }],
      ...product.parcel,
    })),
  }
}

/**
 * A record's days before dispatch: its own, or a ready-to-ship piece's, 1 to the most the delivery
 * promise counts for one. A made-to-order record always states its own: the schema asks for them.
 */
export function seedDispatchDays(
  product: SeedProduct
): Pick<ProductDetails, "dispatch_days_min" | "dispatch_days_max"> {
  return {
    dispatch_days_min: product.dispatch_days?.min ?? 1,
    dispatch_days_max: product.dispatch_days?.max ?? READY_TO_SHIP_DISPATCH_DAYS_MAX,
  }
}

/**
 * A record's facts, as the facts workflow saves them, with a note for each photograph in the
 * gallery's order: the owner's own photograph of the piece itself. `imageIds` are the photographs'
 * ids in that order. A photograph past the record's, which only the operator adds, takes the
 * piece's name for its words.
 */
export function seedDetails(product: SeedProduct, imageIds: readonly string[]): ProductDetails {
  return ProductDetailsV1.parse({
    craft_key: product.craft_key,
    state_code: product.state_code,
    district: product.district,
    whats_included: product.whats_included,
    is_assorted: product.assorted_note !== null,
    assorted_note: product.assorted_note,
    stock_nature: product.stock_nature,
    ...seedDispatchDays(product),
    materials: product.materials,
    specs: product.specs,
    care_text: product.care_text,
    gst_rate_class: product.gst_rate_class,
    image_notes: imageIds.map((image_id, index) => ({
      image_id,
      alt: product.images[index]?.alt ?? `${product.title}, photo ${index + 1}`,
      shot_type: product.images[index]?.shot_type ?? "full",
      is_actual_piece: true,
      source: "operator_photo",
      licence: OWNER_PHOTO_LICENCE,
      credit: null,
    })),
  })
}

/**
 * Every claim word in the file that its piece's facts don't support, in its title, its description
 * or an alt text, as the publish gate would find it, so a bad edit refuses before anything is
 * written.
 */
export function unsupportedClaims(catalogue: SeedCatalogue): string[] {
  return catalogue.products.flatMap((product) => {
    const details = seedDetails(
      product,
      product.images.map((image) => image.file)
    )
    const facts = resolveFacts(details, BUILT_IN_VALUES)
    const texts: [string, string][] = [
      ["title", product.title],
      ["description", product.description],
      ...product.images.map((image): [string, string] => [`alt of ${image.file}`, image.alt]),
    ]
    return texts.flatMap(([field, text]) =>
      lintClaims(text, facts).map(
        (finding) => `${product.handle} ${field}: "${finding.word}" ${finding.reason}`
      )
    )
  })
}
