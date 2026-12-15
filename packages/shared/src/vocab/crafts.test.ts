import { describe, expect, it } from "vitest"

import { INDIAN_STATES } from "../india"
import { SLUG_PATTERN } from "../slug"
import {
  CRAFTS,
  CRAFT_HANDLES,
  CRAFT_SKU_CODE,
  craftByHandle,
  // @ts-expect-error slice 42 brings the crafts' other spellings
  craftTerms,
  // @ts-expect-error slice 42 brings the crafts' other spellings
  findCraft,
  // @ts-expect-error slice 42 brings the crafts' other spellings
  findCraftClashes,
  // @ts-expect-error slice 72 brings a post's crafts
  inRegistryOrder,
  // @ts-expect-error slice 72 brings a post's crafts
  isCraftHandle,
  // @ts-expect-error slice 42 brings the crafts' other spellings
  normalizeTerm,
  // @ts-expect-error slice 42 brings the crafts' other spellings
  suggestCraft,
  type Craft,
  type CraftPlace,
} from "./crafts"

// The old store's crafts.test.ts. The registry is code, so the seam is the constant itself and the
// lookup by handle. This store's registry holds no schema (the storefront reads it without zod), so
// the old cases of the CraftV1 schema are gone: the types refuse a craft with no place and a
// district without its source, and the store's own case below checks what a type can't say. The
// lines of a GI registration are gone with its three fields, since no craft of the store records
// one. A craft's other spellings come with the search (slice 42), and the crafts of a post with the
// Blog (slice 72).

describe("CRAFTS", () => {
  it("holds the five approved crafts with their SKU codes, in registry order", () => {
    expect(CRAFTS.map((craft) => [craft.handle, craft.name, craft.sku_code])).toEqual([
      ["kantha", "Kantha", "KANTHA"],
      ["dokra", "Dokra", "DOKRA"],
      ["sabai", "Sabai", "SABAI"],
      ["pattachitra", "Pattachitra", "PATT"],
      ["chhau-mask-making", "Chhau mask making", "CHHAU"],
    ])
  })

  it("names home regions by the shared ISO codes", () => {
    const codes = new Set<string>(INDIAN_STATES.map((state) => state.code))
    for (const craft of CRAFTS) {
      expect(craft.places.length).toBeGreaterThan(0)
      for (const place of craft.places) expect(codes.has(place.state_code)).toBe(true)
    }
  })

  it("records the district each craft's content file's source establishes, Odisha's Pattachitra without one", () => {
    expect(
      CRAFTS.map((craft) => [
        craft.handle,
        craft.places.map((place) => [place.state_code, place.district]),
      ])
    ).toEqual([
      ["kantha", [["in-wb", "Birbhum"]]],
      ["dokra", [["in-wb", "Bankura"]]],
      ["sabai", [["in-wb", "Jhargram"]]],
      [
        "pattachitra",
        [
          ["in-wb", "Paschim Medinipur"],
          ["in-od", null],
        ],
      ],
      ["chhau-mask-making", [["in-wb", "Purulia"]]],
    ])
  })

  it("carries each district's source, a page with its title and publisher read on a recorded day", () => {
    const places: CraftPlace[] = CRAFTS.flatMap((craft: Craft) => [...craft.places])
    for (const place of places) {
      if (place.district === null) {
        expect(place.source).toBeNull()
        continue
      }
      expect(place.source.title).toMatch(/\S/)
      expect(place.source.publisher).toMatch(/\S/)
      expect(place.source.url).toMatch(/^https:\/\//)
      expect(place.source.accessed_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it.skip("slice 42: carries the owner's aliases: Pattachitra is one craft and Dhokra finds Dokra", () => {
    expect(findCraft("Patachitra")?.handle).toBe("pattachitra")
    expect(findCraft("pata chitra")?.handle).toBe("pattachitra")
    expect(findCraft("Dhokra")?.handle).toBe("dokra")
    expect(findCraft("Babui")?.handle).toBe("sabai")
    expect(findCraft("Chhau masks")?.handle).toBe("chhau-mask-making")
  })

  it.skip("slice 42: has no clash between any name, alias or SKU code", () => {
    expect(findCraftClashes(CRAFTS)).toEqual([])
  })
})

describe("findCraftClashes", () => {
  const base = (handle: string, name: string, sku_code: string, aliases: string[]) => ({
    ...CRAFTS[0],
    handle,
    name,
    aliases,
    sku_code,
  })

  it.skip("slice 42: names the term and both crafts when an alias repeats a name or another alias", () => {
    const clashes = findCraftClashes([
      base("dokra", "Dokra", "DOKRA", ["Dhokra"]),
      base("sabai", "Sabai", "SABAI", ["dhokra ", "Babui"]),
      base("kantha", "Kantha", "KANTHA", ["Sabai"]),
    ])
    expect(clashes).toEqual([
      '"dhokra" is an alias of Dokra and an alias of Sabai',
      '"sabai" is the name of Sabai and an alias of Kantha',
    ])
  })

  it.skip("slice 42: names a repeated SKU code and a repeated handle", () => {
    expect(
      findCraftClashes([
        base("dokra", "Dokra", "PATT", []),
        base("pattachitra", "Pattachitra", "PATT", []),
        base("dokra", "Dokra copy", "DOKRA", []),
      ])
    ).toEqual([
      'SKU code "PATT" belongs to Dokra and Pattachitra',
      'handle "dokra" belongs to Dokra and Dokra copy',
    ])
  })
})

describe("normalizeTerm and craftTerms", () => {
  it.skip("slice 42: folds case, accents, hyphens and spacing so spellings meet", () => {
    expect(normalizeTerm("  Pata-Chitra ")).toBe("pata chitra")
    expect(normalizeTerm("Kāntha")).toBe("kantha")
    expect(craftTerms().get("dhokra")?.handle).toBe("dokra")
    expect(craftTerms().get("nakshi kantha")?.handle).toBe("kantha")
  })

  it.skip("slice 42: keeps an Indic script's vowel signs, so a native name folds whole", () => {
    expect(normalizeTerm("কাঁথা")).toBe("কাঁথা")
    expect(normalizeTerm(" ছৌ-মুখোশ ")).toBe("ছৌ মুখোশ")
    expect(normalizeTerm("কাঁথা")).not.toBe(normalizeTerm("কথা"))
  })
})

describe("suggestCraft", () => {
  it.skip("slice 42: offers the canonical name for a near miss and nothing for a distant word", () => {
    expect(suggestCraft("kanta")).toBe("Kantha")
    expect(suggestCraft("dokhra")).toBe("Dokra")
    expect(suggestCraft("patachitr")).toBe("Pattachitra")
    expect(suggestCraft("ajrak")).toBeNull()
    expect(suggestCraft("")).toBeNull()
  })

  it.skip("slice 42: offers nothing for a term that already names a craft", () => {
    expect(suggestCraft("Dokra")).toBeNull()
    expect(suggestCraft("dhokra")).toBeNull()
  })
})

describe("craftByHandle and isCraftHandle", () => {
  it("finds a craft by its exact handle, and nothing by a name, an alias or another case", () => {
    expect(craftByHandle("chhau-mask-making")?.name).toBe("Chhau mask making")
    expect(craftByHandle("Kantha")).toBeUndefined()
    expect(craftByHandle("dhokra")).toBeUndefined()
    expect(craftByHandle("pashmina")).toBeUndefined()
  })

  it.skip("slice 72: knows a craft's handle from any other word", () => {
    expect(isCraftHandle("sabai")).toBe(true)
    expect(isCraftHandle("pashmina")).toBe(false)
    expect(isCraftHandle("toString")).toBe(false)
  })
})

describe("inRegistryOrder", () => {
  it.skip("slice 72: keeps the registry's crafts among the handles, each once, in the registry's order", () => {
    expect(inRegistryOrder(["sabai", "kantha", "sabai", "pashmina", "dokra"])).toEqual([
      "kantha",
      "dokra",
      "sabai",
    ])
    expect(inRegistryOrder([])).toEqual([])
  })
})

// The store's own cases: what the old schema and the old clash check said of the crafts there are.
describe("the store's own registry", () => {
  it("gives each craft a handle an address takes and a SKU code, each its own, and each home state once", () => {
    expect(CRAFT_HANDLES).toEqual(CRAFTS.map((craft) => craft.handle))
    for (const key of ["handle", "name", "sku_code"] as const) {
      expect(new Set(CRAFTS.map((craft) => craft[key])).size).toBe(CRAFTS.length)
    }
    for (const craft of CRAFTS) {
      expect(craft.handle).toMatch(SLUG_PATTERN)
      expect(craft.sku_code).toMatch(CRAFT_SKU_CODE)
      expect(new Set(craft.places.map((place) => place.state_code)).size).toBe(craft.places.length)
    }
  })

  it("gives each craft its name in its own script, with the language a page marks it with", () => {
    expect(CRAFTS.map((craft) => [craft.native_name, craft.native_lang])).toEqual([
      ["কাঁথা", "bn"],
      ["ডোকরা", "bn"],
      ["সাবাই", "bn"],
      ["পটচিত্র", "bn"],
      ["ছৌ মুখোশ", "bn"],
    ])
  })
})
