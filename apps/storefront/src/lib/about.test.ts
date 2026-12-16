import type { CatalogTypeFacetValueDTO } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { card, catalogue } from "@/lib/catalogue.fixtures"

import { aboutPhotographs } from "./about"

// About's photographs: the opening's three show the
// range of what the stall sells, one kind of piece each, then the newest
// pieces' to fill three; none is one the craft tiles show. About has no
// other photographs.

const photo = (name: string) => ({
  url: `https://media.localhost/${name}.webp`,
  alt: `The ${name}`,
})
const kind = (key: string, count: number, images = [photo(key)]): CatalogTypeFacetValueDTO => ({
  key,
  label: key,
  count,
  images,
  plural: null,
})
const cards = (...names: string[]) =>
  names.map((name) => card({ handle: name, image: photo(name) }))

describe("aboutPhotographs", () => {
  it("opens with a kind of piece each, most pieces first, and only three", () => {
    const answer = catalogue({
      facets: {
        craft: [],
        price: [],
        type: [kind("fan", 2), kind("saree", 9), kind("mask", 1), kind("diary", 5)],
      },
      cards: cards("a", "b", "c", "d", "e", "f", "g"),
    })
    expect(aboutPhotographs(answer, [])).toEqual([photo("saree"), photo("diary"), photo("fan")])
  })

  it("shows no photograph twice: the opening leaves out the craft tiles' and fills from the newest pieces", () => {
    const answer = catalogue({
      facets: {
        craft: [],
        price: [],
        type: [kind("saree", 9, [photo("a")]), kind("stole", 6), kind("diary", 5)],
      },
      cards: cards("a", "b", "c", "d"),
    })
    expect(aboutPhotographs(answer, [photo("c"), photo("stole"), null])).toEqual([
      photo("a"),
      photo("diary"),
      photo("b"),
    ])
  })

  it("passes over a kind or a piece with no photograph, and shows none when the stall has none", () => {
    const answer = catalogue({
      facets: {
        craft: [],
        price: [],
        type: [kind("saree", 9), { ...kind("diary", 5), images: [] }],
      },
      cards: [card({ handle: "x", image: null }), ...cards("b")],
    })
    expect(aboutPhotographs(answer, [])).toEqual([photo("saree"), photo("b")])
    expect(aboutPhotographs(catalogue(), [])).toEqual([])
  })
})
