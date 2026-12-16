import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { EMAIL_MARK_PATH } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

// The store's icons are Next's metadata files in this directory, each a
// render of the mark at the cut for its size (05 §7.39; ADR-249): the क
// alone on the disc under 24 px, the heavier ring from 24 to 47 px and the
// full mark from 48 px. Their pixels are renders from the canvas
// "ArtisanKatha brand marks"; what is read here is that each file is the one
// its size asks for, and that no other icon file is left to serve an older
// mark. icon.svg is the one that writes its colours as text, since a
// favicon cannot read theme.css's custom properties, so its two fills are
// held to the haldi and kajal theme.css declares (04 B.9, "No duplicated
// rules").
const APP = fileURLToPath(new URL(".", import.meta.url))
const read = (file: string) => readFileSync(`${APP}${file}`)

/** The value theme.css declares for one custom property, as written there. */
function declared(property: string): string {
  const match = read("theme.css")
    .toString("utf8")
    .match(new RegExp(`^\\s*${property}:\\s*([^;]+);`, "m"))
  if (!match?.[1]) throw new Error(`theme.css declares no ${property}`)
  return match[1].trim()
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// A PNG's width and height, once its signature says it is one: they sit in
// its IHDR chunk, after the signature, the chunk's length and its type.
const sizeOfPng = (png: Buffer) => {
  expect(png.subarray(0, 8)).toEqual(PNG_SIGNATURE)
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

describe("the store's icons", () => {
  it("are favicon.ico, icon.svg, icon.png and apple-icon.png, and nothing else", () => {
    const icons = readdirSync(APP).filter((file) => /^(favicon|icon|apple-icon)\d*\./.test(file))

    expect(icons.sort()).toEqual(["apple-icon.png", "favicon.ico", "icon.png", "icon.svg"])
  })

  it("pack 16, 32 and 48 px PNGs into favicon.ico", () => {
    const ico = read("favicon.ico")
    // ICONDIR: reserved 0, type 1 (an icon), then the count of images.
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3])

    const images = [0, 1, 2].map((index) => {
      // Each 16-byte ICONDIRENTRY gives the image's width and height, its byte length and offset.
      const entry = 6 + 16 * index
      const png = ico.subarray(
        ico.readUInt32LE(entry + 12),
        ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8)
      )
      return { entry: [ico.readUInt8(entry), ico.readUInt8(entry + 1)], ...sizeOfPng(png) }
    })

    expect(images).toEqual([
      { entry: [16, 16], width: 16, height: 16 },
      { entry: [32, 32], width: 32, height: 32 },
      { entry: [48, 48], width: 48, height: 48 },
    ])
  })

  it("draw icon.svg as the kajal क alone on the haldi disc, without the ring", () => {
    const svg = read("icon.svg").toString("utf8")
    const paths = svg.match(/<path\b[^>]*>/g) ?? []

    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 120 120"/)
    expect(svg).toContain(`<circle cx="60" cy="60" r="60" fill="${declared("--color-haldi")}"`)
    expect(paths).toHaveLength(1)
    expect(paths[0]).toContain(`fill="${declared("--color-kajal")}"`)
    expect(paths[0]).toContain('transform="translate(19.61,87.26) scale(0.9685)"')
  })

  it("render icon.png at 192 px and apple-icon.png at 180 px", () => {
    expect(sizeOfPng(read("icon.png"))).toEqual({ width: 192, height: 192 })
    expect(sizeOfPng(read("apple-icon.png"))).toEqual({ width: 180, height: 180 })
  })

  // The emails' header shows the mark at 40 px, from the storefront (ADR 0127): a PNG three times
  // that size, since a mail app shows no SVG, at the path the backend's emails point to.
  it("serve the emails' mark as a 120 px PNG at the path the emails point to", () => {
    const mark = readFileSync(
      fileURLToPath(new URL(`../../public${EMAIL_MARK_PATH}`, import.meta.url))
    )

    expect(sizeOfPng(mark)).toEqual({ width: 120, height: 120 })
  })
})
