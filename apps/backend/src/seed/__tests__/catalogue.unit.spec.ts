import { readFileSync } from "node:fs"
import path from "node:path"

import { lintClaims } from "@artisankatha/shared"

import {
  OWNER_PHOTO_LICENCE,
  SeedCatalogueV1,
  readSeedCatalogue,
  seedDetails,
  seedProductInput,
  seedVariants,
  unsupportedClaims,
  type SeedCatalogue,
  type SeedImage,
} from "../catalogue"

// The committed catalogue file parses in the unit tests, so a bad edit fails the pull request
// rather than a seed run; the schema's own rules are proved on edited copies of it.
//
// The old store's file. A saved fact is the owner's word (ADR 0112), so its cases about the
// confirmed craft of the wall pieces, the family questions, the demo sources, a district without
// its confidence and the generic materials a demo fact kept to are deleted, and the hand fan's and
// the bedspread's lines about a source are gone. The schema names only the keys the seed reads, so
// the photographs' old names and masters are read from the file itself, and seedDetails takes a
// piece and its photographs alone. The store's seed saves what it saved before this slice: a piece
// with one variant names it Default, a claim word needs its fact, not a confirmed one, and a
// product's input carries no SKU, since the facts workflow writes the SKUs, as Admin's facts form
// does.

const FILE = path.join(process.cwd(), "seed", "catalogue.json")
const raw = () => JSON.parse(readFileSync(FILE, "utf8")) as SeedCatalogue
const committed = SeedCatalogueV1.parse(raw())

const count = <T>(values: readonly T[]) =>
  values.reduce<Record<string, number>>((counts, value) => {
    counts[String(value)] = (counts[String(value)] ?? 0) + 1
    return counts
  }, {})

function issuesOf(edit: (catalogue: SeedCatalogue) => void): string[] {
  const catalogue = raw()
  edit(catalogue)
  const parsed = SeedCatalogueV1.safeParse(catalogue)
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message)
}

describe("the committed catalogue.json", () => {
  it("holds the 73 pieces and 182 photographs of the starting catalogue", () => {
    expect(committed.products).toHaveLength(73)
    expect(committed.products.flatMap((product) => product.images)).toHaveLength(182)
    expect(count(committed.products.map((product) => product.images.length))).toEqual({
      "1": 9,
      "2": 20,
      "3": 43,
      "4": 1,
    })
  })

  it("records the launch-quality WebP exports, each traceable to its stand-in and its PNG master", () => {
    // Exported once from the owner's PNG masters, never enlarged.
    const file = JSON.parse(readFileSync(FILE, "utf8")) as {
      basis: string
      products: { images: (SeedImage & { original_name: string; source_png: string })[] }[]
    }
    expect(file.basis).toContain("WebP")
    expect(file.basis).toContain("quality 80")
    for (const image of file.products.flatMap((product) => product.images)) {
      expect(image.file).toMatch(/\.webp$/)
      expect(image.original_name).toMatch(/\.avif$/)
      expect(image.source_png).toMatch(/\.png$/)
      expect(Math.max(image.width, image.height)).toBeLessThanOrEqual(2000)
      expect(Math.max(image.width, image.height)).toBeGreaterThan(1200)
    }
  })

  it("refuses a stand-in's AVIF name: the folder holds WebP files only", () => {
    expect(
      issuesOf((catalogue) => {
        const [image] = catalogue.products[0].images
        image.file = image.file.replace(/\.webp$/, ".avif")
      })
    ).toContain("<handle>-<n>-<hash12>.webp")
  })

  it("keeps the M3 totals by craft, category, item type and batch", () => {
    const products = committed.products
    expect(count(products.map((product) => product.craft_key))).toEqual({
      kantha: 35,
      sabai: 14,
      dokra: 11,
      pattachitra: 11,
      "chhau-mask-making": 2,
    })
    expect(count(products.map((product) => product.category))).toEqual({
      textiles: 18,
      "home-and-living": 36,
      jewellery: 4,
      art: 15,
    })
    expect(count(products.map((product) => product.item_type))).toEqual({
      Saree: 17,
      Diary: 9,
      "Spectacle case": 8,
      Basket: 7,
      Figurine: 7,
      Tray: 7,
      "Wall hanging": 6,
      "Jewellery set": 4,
      Utensil: 2,
      Mask: 2,
      Teapot: 1,
      Bedspread: 1,
      "Hand fan": 1,
      Hat: 1,
    })
    expect(count(products.map((product) => product.batch))).toEqual({
      "arrived-kantha": 35,
      "arrived-sabai": 14,
      "arrived-dokra": 11,
      "arrived-pattachitra": 5,
      null: 8,
    })
    // 73 records, 74 variants (the option saree has two): 216 units in
    // stock and ₹1,56,299 for one of each variant.
    const variants = products.flatMap(seedVariants)
    expect(variants).toHaveLength(74)
    expect(count(products.map((product) => product.stock_nature))).toEqual({
      small_batch: 71,
      made_to_order: 1,
      one_of_a_kind: 1,
    })
    expect(variants.reduce((sum, variant) => sum + variant.quantity, 0)).toBe(216)
    expect(variants.reduce((sum, variant) => sum + variant.price, 0)).toBe(156_299)
  })

  // The old totals had seven pieces with no district. The owner named them on 15 December 2026, a
  // fact and no demo value: the woven hat is from Jhargram, the six painted wall pieces from
  // Paschim Medinipur.
  it("keeps the M3 totals by district, with the seven the owner named", () => {
    expect(count(committed.products.map((product) => product.district))).toEqual({
      Birbhum: 35,
      Jhargram: 14,
      Bankura: 11,
      "Paschim Medinipur": 11,
      Purulia: 2,
    })
  })

  describe("the four demo states (the owner's decision of 2026-09-29, issue #23)", () => {
    const record = (handle: string) => {
      const found = committed.products.find((product) => product.handle === handle)
      if (!found) throw new Error(`no ${handle} in the catalogue`)
      return found
    }
    const placement = {
      status: "draft" as const,
      type_id: "ptyp_1",
      category_id: "pcat_1",
      shipping_profile_id: "sp_1",
      sales_channel_id: "sc_1",
    }

    it("gives the last saree a blouse-piece option with a variant per value, the second sold out", () => {
      const saree = record("yellow-floral-stripe-saree")
      expect(saree.price).toBeUndefined()
      expect(saree.quantity).toBeUndefined()
      expect(seedVariants(saree)).toEqual([
        {
          title: "Not included",
          option_title: "Blouse piece",
          value: "Not included",
          price: 3300,
          quantity: 3,
        },
        {
          title: "Included",
          option_title: "Blouse piece",
          value: "Included",
          price: 3800,
          quantity: 0,
        },
      ])
      const input = seedProductInput(saree, placement)
      expect(input.options).toEqual([
        { title: "Blouse piece", values: ["Not included", "Included"] },
      ])
      expect(input.variants).toMatchObject([
        {
          title: "Not included",
          options: { "Blouse piece": "Not included" },
          prices: [{ amount: 3300, currency_code: "inr" }],
          manage_inventory: true,
          allow_backorder: false,
          weight: 700,
        },
        {
          title: "Included",
          options: { "Blouse piece": "Included" },
          prices: [{ amount: 3800, currency_code: "inr" }],
        },
      ])
    })

    it("ranks the saree's variants in the file's order, as Admin's product form ranks a new product's", () => {
      const saree = record("yellow-floral-stripe-saree")
      const input = seedProductInput(saree, placement)
      expect(input.variants?.map(({ title, variant_rank }) => ({ title, variant_rank }))).toEqual([
        { title: "Not included", variant_rank: 0 },
        { title: "Included", variant_rank: 1 },
      ])
    })

    it("keeps every other record on the one Default variant, as the store's seed has it", () => {
      const basket = record("bird-motif-lidded-basket")
      expect(seedVariants(basket)).toEqual([
        { title: "Default", option_title: "Default", price: 1250, quantity: 3 },
      ])
      const input = seedProductInput(basket, placement)
      expect(input.options).toEqual([{ title: "Default", values: ["Default"] }])
      expect(input.variants).toMatchObject([{ title: "Default", options: { Default: "Default" } }])
      expect(committed.products.filter((product) => product.option)).toHaveLength(1)
      expect(committed.products.filter((product) => product.dispatch_days)).toHaveLength(1)
      expect(committed.products.filter((product) => product.assorted_note !== null)).toHaveLength(1)
    })

    it("makes the bedspread to order, dispatched in 21 to 28 days, never cash on delivery or returnable", () => {
      const bedspread = record("bird-vine-medallion-bedspread")
      expect(bedspread.stock_nature).toBe("made_to_order")
      const details = seedDetails(bedspread, ["img_1", "img_2"])
      expect(details).toMatchObject({
        stock_nature: "made_to_order",
        dispatch_days_min: 21,
        dispatch_days_max: 28,
        cod_eligible: false,
        returnable: false,
      })
    })

    it("makes the hand fan an assorted design: one fan, chosen by us, with its note", () => {
      const fan = record("painted-figural-hand-fan-set")
      expect(fan.title).toBe("Painted Figural Hand Fan")
      expect(fan.price).toBe(599)
      expect(fan.whats_included).toEqual({
        items: [{ quantity: 1, item: "hand fan" }],
        excludes: [],
      })
      const details = seedDetails(fan, ["img_1", "img_2", "img_3", "img_4"])
      expect(details).toMatchObject({
        is_assorted: true,
        assorted_note: "One fan, design chosen by us; the photographs show the range",
        stock_nature: "small_batch",
        cod_eligible: true,
        returnable: true,
      })
      // The ready-to-ship defaults stand where the record states no lead time.
      expect(details).toMatchObject({ dispatch_days_min: 1, dispatch_days_max: 2 })
    })

    it("makes the openwork turtle a sold one-of-a-kind piece: one variant, nothing in stock", () => {
      const turtle = record("dokra-openwork-turtle")
      expect(turtle).toMatchObject({ stock_nature: "one_of_a_kind", quantity: 0, price: 2200 })
      expect(seedVariants(turtle)).toEqual([
        { title: "Default", option_title: "Default", price: 2200, quantity: 0 },
      ])
      expect(seedDetails(turtle, ["a", "b", "c"]).stock_nature).toBe("one_of_a_kind")
    })
  })

  it("taxes the sarees as fabric at a flat 5%, and keeps the apparel threshold for the made-up bedspread (ADR-237)", () => {
    // A saree under a fabric heading (5208) is fabric at any price; the
    // threshold is for garments and made-ups, HSN chapters 61 to 63.
    const sarees = committed.products.filter((product) => product.item_type === "Saree")
    expect(count(sarees.map((saree) => `${saree.hs_code} ${saree.gst_rate_class}`))).toEqual({
      "5208 flat_5": 17,
    })
    const thresholdPieces = committed.products.filter(
      (product) => product.gst_rate_class === "apparel_threshold"
    )
    expect(thresholdPieces.map((product) => [product.handle, product.hs_code])).toEqual([
      ["bird-vine-medallion-bedspread", "6304"],
    ])
  })

  it("taxes the four jewellery sets as imitation jewellery at a flat 3%, and nothing else (ADR-237)", () => {
    const flat3 = committed.products.filter((product) => product.gst_rate_class === "flat_3")
    expect(flat3.map((product) => [product.handle, product.item_type, product.hs_code])).toEqual([
      ["black-bead-round-pendant-jewellery-set", "Jewellery set", "7117"],
      ["owl-pendant-jewellery-set", "Jewellery set", "7117"],
      ["red-black-bead-jewellery-set", "Jewellery set", "7117"],
      ["sunwheel-pendant-jewellery-set", "Jewellery set", "7117"],
    ])
    expect(
      committed.products.filter(
        (product) => product.hs_code === "7117" && product.gst_rate_class !== "flat_3"
      )
    ).toEqual([])
  })

  it("gives the painted-wood tray wooden tableware's HSN, and the woven trays basketwork's (ADR-237)", () => {
    const trays = committed.products.filter((product) => product.item_type === "Tray")
    expect(
      trays
        .filter((tray) => tray.materials.includes("wood"))
        .map((tray) => [tray.handle, tray.hs_code])
    ).toEqual([["colourful-fish-motif-tray", "4419"]])
    expect(count(trays.map((tray) => tray.hs_code))).toEqual({ "4602": 6, "4419": 1 })
  })

  it("gives every photograph an alt sentence with no dash and no claim, and photograph 1 the hero shot", () => {
    for (const product of committed.products) {
      product.images.forEach((image, position) => {
        expect(image.file).toBe(
          `${product.handle}-${position + 1}-${image.sha256.slice(0, 12)}.webp`
        )
        expect(image.alt).not.toMatch(/\p{Pd}/u)
        expect(image.alt).toMatch(/\.$/)
        expect([position + 1, image.shot_type === "hero"]).toEqual([position + 1, position === 0])
      })
      expect(new Set(product.images.map((image) => image.alt)).size).toBe(product.images.length)
    }
    expect(unsupportedClaims(committed)).toEqual([])
  })

  it("carries no demo-price sentence, no provisional disclaimer and no food-contact wording into the copy", () => {
    for (const product of committed.products) {
      expect(product.description).not.toMatch(/illustrative|demo|unverified|view|food|provisional/i)
      expect(product.care_text).not.toMatch(/provisional/i)
    }
    expect(
      committed.products.find((product) => product.handle === "green-bird-bamboo-saree")?.title
    ).toBe("Green Bird & Bamboo Motif Saree")
  })

  it("reads through readSeedCatalogue as the seed reads it", async () => {
    await expect(readSeedCatalogue(FILE)).resolves.toEqual(committed)
  })
})

describe("SeedCatalogueV1", () => {
  it("refuses a duplicate handle", () => {
    expect(
      issuesOf((catalogue) => {
        catalogue.products.push(catalogue.products[0])
      })
    ).toContain("a duplicate handle")
  })

  it("refuses a photograph whose name does not match its handle, position and hash", () => {
    expect(
      issuesOf((catalogue) => {
        const [first, second] = catalogue.products[0].images
        catalogue.products[0].images = [second, first]
      })
    ).toEqual(
      expect.arrayContaining([expect.stringMatching(/^the photograph at position 1 is named/)])
    )
  })

  it("refuses a hero shot anywhere but photograph 1", () => {
    expect(
      issuesOf((catalogue) => {
        catalogue.products[0].images[1].shot_type = "hero"
      })
    ).toEqual(["photograph 1, and only photograph 1, is the hero shot"])
  })

  it("refuses a dash in an alt sentence, the hyphen included", () => {
    expect(
      issuesOf((catalogue) => {
        catalogue.products[0].images[0].alt = "A lift-off lid."
      })
    ).toEqual(["an alt sentence has no dash of any kind"])
  })

  it("refuses a record with both an option and its own price, or with neither", () => {
    const message = "a price and a quantity, or an option with a variant per value, never both"
    expect(
      issuesOf((catalogue) => {
        catalogue.products[0].option = {
          title: "Size",
          variants: [
            { value: "Small", price: 900, quantity: 2 },
            { value: "Large", price: 1200, quantity: 1 },
          ],
        }
      })
    ).toEqual([message])
    expect(
      issuesOf((catalogue) => {
        delete catalogue.products[0].price
      })
    ).toEqual([message])
  })

  it("refuses an option that names a value twice", () => {
    expect(
      issuesOf((catalogue) => {
        const saree = catalogue.products.find(
          (product) => product.handle === "yellow-floral-stripe-saree"
        )!
        saree.option!.variants[1].value = "Not included"
      })
    ).toEqual(["each option value once"])
  })

  it("refuses a piece with no district, which the gate would hide", () => {
    expect(
      issuesOf((catalogue) => {
        catalogue.products[0].district = " "
      })
    ).toHaveLength(1)
  })

  it("refuses a made-to-order piece that states no dispatch days", () => {
    expect(
      issuesOf((catalogue) => {
        catalogue.products[0].stock_nature = "made_to_order"
      })
    ).toEqual(["a made-to-order piece states its dispatch days"])
  })
})

describe("seedDetails", () => {
  const product = (handle: string) => {
    const found = committed.products.find((candidate) => candidate.handle === handle)
    if (!found) throw new Error(`no ${handle} in the catalogue`)
    return found
  }

  it("records each photograph as the owner's own photograph of the piece, keyed by the created image", () => {
    const basket = product("bird-motif-lidded-basket")
    const details = seedDetails(basket, ["img_a", "img_b"])
    expect(details.image_notes).toEqual(
      basket.images.map((image, position) => ({
        image_id: ["img_a", "img_b"][position],
        alt: image.alt,
        shot_type: image.shot_type,
        is_actual_piece: true,
        source: "operator_photo",
        licence: OWNER_PHOTO_LICENCE,
        credit: null,
        requires_attribution: false,
      }))
    )
    expect(OWNER_PHOTO_LICENCE).toBe("Owner's own photograph")
  })

  it("places a piece in the file's one state and in its own district", () => {
    expect(seedDetails(product("openwork-woven-hat"), ["img_1"])).toMatchObject({
      state_code: "in-wb",
      district: "Jhargram",
      cluster: null,
    })
  })

  it("lets the linter find what the gate would find", () => {
    const edited = raw()
    edited.products[0].description = "A handmade basket."
    expect(unsupportedClaims(SeedCatalogueV1.parse(edited))).toEqual([
      'bird-motif-lidded-basket description: "handmade" needs a hand making method',
    ])
    expect(lintClaims("A handmade basket.", null)).toHaveLength(1)
  })
})
