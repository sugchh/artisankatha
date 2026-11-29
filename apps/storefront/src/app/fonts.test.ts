import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { brotliDecompressSync } from "node:zlib"

import { describe, expect, it, vi } from "vitest"

import * as fonts from "./fonts"

// The font budget check (05 §3.3, §12; ADR-139, ADR-157, ADR-242): Haat's two
// faces in self-hosted woff2 subset files, inside the caps that stay as
// ceilings: at most five files, at most three of them preloaded, the
// preloaded files within 52 KB and all of them within 84 KB, with each
// family's OFL licence beside them. It reads the loads fonts.ts
// declares, through a stand-in for next/font/local (which runs only inside
// Next's compiler) that hands back the options it was given, so the files
// and preloads it checks are the ones the app loads, and it reads each
// file's own tables.
//
// The old repo's test, brought in lesson 38. Its 05 sections and ADR numbers
// are the old repo's.
vi.mock("next/font/local", () => ({ default: (options: unknown) => options }))

type FontLoad = Readonly<{
  src: string
  weight: string
  display: string
  preload?: boolean
}>

const FONTS = fileURLToPath(new URL("fonts/", import.meta.url))
const KB = 1024
// Over the measured 33,312 bytes preloaded and 46,116 in all (ADR-242).
const BUDGET = { files: 5, preloaded: 3, preloadedBytes: 52 * KB, allBytes: 84 * KB }

const loads = Object.values(fonts) as unknown as FontLoad[]
const fileOf = (load: FontLoad) => load.src.replace(/^\.\/fonts\//, "")
const bytesOf = (file: string) => readFileSync(`${FONTS}${file}`)
const sizeOf = (files: string[]) => files.reduce((sum, file) => sum + bytesOf(file).length, 0)

describe("the self-hosted fonts", () => {
  const files = readdirSync(FONTS).sort()
  const woff2 = files.filter((file) => file.endsWith(".woff2"))
  const preloaded = loads.filter((load) => load.preload !== false).map(fileOf)

  it("are the two subset files of 05 §3.3, each loaded by fonts.ts, within five", () => {
    expect(woff2).toEqual([
      "bricolage-grotesque-400-700-latin-inr.woff2",
      "kalam-700-latin-inr.woff2",
    ])
    expect(loads.map(fileOf).sort()).toEqual(woff2)
    expect(woff2.length).toBeLessThanOrEqual(BUDGET.files)
    for (const file of woff2) expect(bytesOf(file).subarray(0, 4).toString("latin1")).toBe("wOF2")
  })

  it("preload only Bricolage, within three", () => {
    expect(preloaded).toEqual(["bricolage-grotesque-400-700-latin-inr.woff2"])
    expect(preloaded.length).toBeLessThanOrEqual(BUDGET.preloaded)
  })

  it("swap in Kalam, and keep Bricolage optional (ADR-181)", () => {
    // A lead at weight 500 wraps to more lines in Bricolage than in its
    // fallback, sized at 400, so a late swap would move the page under it.
    expect(Object.fromEntries(loads.map((load) => [fileOf(load), load.display]))).toEqual({
      "bricolage-grotesque-400-700-latin-inr.woff2": "optional",
      "kalam-700-latin-inr.woff2": "swap",
    })
  })

  it("stay inside the byte caps: 52 KB preloaded, 84 KB in all", () => {
    expect(sizeOf(preloaded)).toBeLessThanOrEqual(BUDGET.preloadedBytes)
    expect(sizeOf(woff2)).toBeLessThanOrEqual(BUDGET.allBytes)
  })

  it("carry no TrueType hinting, which the phones ignore (ADR-157)", () => {
    for (const file of woff2) {
      const hinting = Object.keys(woff2Tables(bytesOf(file))).filter((tag) =>
        ["fpgm", "prep", "cvt "].includes(tag)
      )
      expect(hinting, file).toEqual([])
    }
  })

  it("carry each family's OFL licence", () => {
    expect(files.filter((file) => file.startsWith("OFL-"))).toEqual([
      "OFL-bricolage-grotesque.txt",
      "OFL-kalam.txt",
    ])
  })

  it("set every price in a face with ₹ and tabular figures (ADR-152)", () => {
    const bricolage = woff2Tables(bytesOf("bricolage-grotesque-400-700-latin-inr.woff2"))
    expect(codePoints(bricolage.cmap).has(0x20b9)).toBe(true)
    expect(featureTags(bricolage.GSUB)).toContain("tnum")
    const kalam = woff2Tables(bytesOf("kalam-700-latin-inr.woff2"))
    expect(codePoints(kalam.cmap).has(0x20b9)).toBe(true)
  })

  it("cut Bricolage to one variable file of 400 to 700 whose default is 400 (ADR-157, ADR-242)", () => {
    // The default instance is what next/font sizes the metric-matched
    // fallback from, so it is the body text's weight. The optical-size axis
    // is not kept: with it the file measured 64,628 to 68,872 bytes, past
    // the 52 KB preload cap, so optical size stays fixed at the source's 96.
    const bricolage = woff2Tables(bytesOf("bricolage-grotesque-400-700-latin-inr.woff2"))
    expect(axes(bricolage.fvar)).toEqual([{ tag: "wght", min: 400, default: 400, max: 700 }])
    expect(loads.find((load) => fileOf(load).startsWith("bricolage"))?.weight).toBe("400 700")
  })
})

// A WOFF2 file's tables, decompressed (W3C WOFF2 §4 and §5): the 48-byte
// header, the table directory, then one brotli stream holding the tables in
// directory order. cmap, GSUB and fvar are never transformed, so they come
// out as they are in the TrueType font.
const KNOWN_TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf",
  "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT",
  "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT",
  "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar",
  "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd",
  "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill",
] // prettier-ignore

function woff2Tables(file: Buffer): Record<string, Buffer> {
  const numTables = file.readUInt16BE(12)
  const compressedSize = file.readUInt32BE(20)
  let offset = 48
  const base128 = () => {
    let value = 0
    for (;;) {
      const byte = file.readUInt8(offset++)
      value = value * 128 + (byte & 0x7f)
      if (!(byte & 0x80)) return value
    }
  }
  const directory = Array.from({ length: numTables }, () => {
    const flags = file.readUInt8(offset++)
    const known = KNOWN_TAGS[flags & 0x3f]
    const tag = known ?? file.toString("latin1", offset, (offset += 4))
    const length = base128()
    const version = flags >> 6
    const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0
    return { tag, length: transformed ? base128() : length }
  })
  const data = brotliDecompressSync(file.subarray(offset, offset + compressedSize))
  const tables: Record<string, Buffer> = {}
  let start = 0
  for (const { tag, length } of directory) {
    tables[tag] = data.subarray(start, (start += length))
  }
  return tables
}

/** The code points a cmap maps to a glyph, from its format 4 or format 12 subtables. */
function codePoints(cmap: Buffer | undefined): Set<number> {
  const points = new Set<number>()
  if (!cmap) return points
  for (let record = 0; record < cmap.readUInt16BE(2); record++) {
    const table = cmap.readUInt32BE(4 + record * 8 + 4)
    const format = cmap.readUInt16BE(table)
    if (format === 4) {
      const segments = cmap.readUInt16BE(table + 6) / 2
      const ends = table + 14
      const starts = ends + segments * 2 + 2
      const deltas = starts + segments * 2
      const rangeOffsets = deltas + segments * 2
      for (let segment = 0; segment < segments; segment++) {
        const start = cmap.readUInt16BE(starts + segment * 2)
        const end = Math.min(cmap.readUInt16BE(ends + segment * 2), 0xfffe)
        const delta = cmap.readInt16BE(deltas + segment * 2)
        const at = rangeOffsets + segment * 2
        const rangeOffset = cmap.readUInt16BE(at)
        for (let point = start; point <= end; point++) {
          // Without a range offset the delta applies to the code point itself;
          // with one, to the glyph index it points at, where 0 means none.
          const index = rangeOffset
            ? cmap.readUInt16BE(at + rangeOffset + (point - start) * 2)
            : point
          if (index && (index + delta) & 0xffff) points.add(point)
        }
      }
    } else if (format === 12) {
      for (let group = 0; group < cmap.readUInt32BE(table + 12); group++) {
        const at = table + 16 + group * 12
        const [first, last, glyph] = [0, 4, 8].map((field) => cmap.readUInt32BE(at + field))
        for (let point = first; point <= last; point++) if (glyph + point - first) points.add(point)
      }
    }
  }
  return points
}

/** The feature tags a GSUB table's feature list declares. */
function featureTags(gsub: Buffer | undefined): string[] {
  if (!gsub) return []
  const list = gsub.readUInt16BE(6)
  return Array.from({ length: gsub.readUInt16BE(list) }, (_, record) =>
    gsub.toString("latin1", list + 2 + record * 6, list + 6 + record * 6)
  )
}

/** A variable font's axes and their ranges, from its fvar table. */
function axes(fvar: Buffer | undefined) {
  if (!fvar) return []
  const first = fvar.readUInt16BE(4)
  const size = fvar.readUInt16BE(10)
  const fixed = (at: number) => fvar.readInt32BE(at) / 65536
  return Array.from({ length: fvar.readUInt16BE(8) }, (_, axis) => {
    const at = first + axis * size
    return {
      tag: fvar.toString("latin1", at, at + 4),
      min: fixed(at + 4),
      default: fixed(at + 8),
      max: fixed(at + 12),
    }
  })
}
