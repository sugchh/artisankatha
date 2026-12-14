import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import sharp from "sharp"

import { SeedCatalogueV1, type SeedCatalogue, type SeedImage } from "../catalogue"
import { checkSeedPhotos, webpSize } from "../photos"

// The integrity check over a folder built for each test: two small WebP photographs of one
// product, named and listed as the committed catalogue names and lists its own, then broken one
// way at a time. The photographs are made with sharp here; the check itself decodes none.
//
// The old store's file. The seed's schema names only the keys the seed reads, so a test
// photograph's record has no old name and no PNG master.

// The committed file lends its first record as the template product.
const committed = SeedCatalogueV1.parse(
  JSON.parse(readFileSync(path.join(process.cwd(), "seed", "catalogue.json"), "utf8"))
)
const HANDLE = "test-basket"

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")
const plain = (width: number, height: number, colour: string, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: colour } })
const webp = (width: number, height: number, colour: string) =>
  plain(width, height, colour).webp().toBuffer()

function imageOf(bytes: Buffer, position: number, width: number, height: number): SeedImage {
  const hash = sha(bytes)
  return {
    file: `${HANDLE}-${position}-${hash.slice(0, 12)}.webp`,
    sha256: hash,
    bytes: bytes.length,
    width,
    height,
    alt: `Test Basket photograph ${position}.`,
    shot_type: position === 1 ? "hero" : "full",
  }
}

function catalogueOf(images: SeedImage[]): SeedCatalogue {
  const [template] = committed.products
  return SeedCatalogueV1.parse({
    ...committed,
    products: [{ ...template, handle: HANDLE, images }],
  })
}

let folder: string
let photos: Buffer[]
let catalogue: SeedCatalogue

async function useFolder(files: readonly (readonly [SeedImage, Buffer])[]): Promise<void> {
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder)
  catalogue = catalogueOf(files.map(([image]) => image))
  for (const [image, bytes] of files) await writeFile(path.join(folder, image.file), bytes)
}

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "seed-photos-"))
  photos = [await webp(12, 9, "#c3502b"), await webp(9, 12, "#2b6cc3")]
  await useFolder([
    [imageOf(photos[0], 1, 12, 9), photos[0]],
    [imageOf(photos[1], 2, 9, 12), photos[1]],
  ])
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

async function refusal(): Promise<string> {
  try {
    await checkSeedPhotos(folder, catalogue)
  } catch (error) {
    return (error as Error).message
  }
  throw new Error("expected the folder to be refused")
}

describe("checkSeedPhotos", () => {
  it("passes a folder that matches the catalogue and hands back the bytes it checked", async () => {
    const verified = await checkSeedPhotos(folder, catalogue)
    const [first, second] = catalogue.products[0].images
    expect([...verified.keys()].sort()).toEqual([first.file, second.file])
    expect(verified.get(first.file)).toEqual(photos[0])
  })

  it("refuses a photograph the catalogue does not list, naming the file and the rule", async () => {
    const orphan = await webp(4, 4, "#000")
    const name = `${HANDLE}-3-${sha(orphan).slice(0, 12)}.webp`
    await writeFile(path.join(folder, name), orphan)
    const message = await refusal()
    expect(message).toMatch(/^seed_photo_mismatch: /)
    expect(message).toContain(
      `${name}: not among the photographs catalogue.json lists for ${HANDLE}`
    )
  })

  it("refuses a photograph of a handle no product has", async () => {
    const stray = await webp(4, 4, "#000")
    const name = `no-such-piece-1-${sha(stray).slice(0, 12)}.webp`
    await writeFile(path.join(folder, name), stray)
    expect(await refusal()).toContain(
      `${name}: no product in catalogue.json has the handle no-such-piece`
    )
  })

  it("refuses a photograph missing from the folder", async () => {
    const [, second] = catalogue.products[0].images
    await rm(path.join(folder, second.file))
    expect(await refusal()).toContain(
      `${second.file}: listed in catalogue.json but not in the folder`
    )
  })

  it("refuses a misnamed photograph, such as an old name with or without its index", async () => {
    await writeFile(path.join(folder, "basket-set-four-color-woven-6fac0ca2ff82.webp"), photos[0])
    await writeFile(
      path.join(folder, "basket-natural-fiber-lidded-storage-1-411c18547674.webp"),
      photos[0]
    )
    const message = await refusal()
    expect(message).toContain(
      "basket-set-four-color-woven-6fac0ca2ff82.webp: not named <handle>-<n>-<hash12>.webp"
    )
    expect(message).toContain(
      "basket-natural-fiber-lidded-storage-1-411c18547674.webp: no product in catalogue.json has the handle basket-natural-fiber-lidded-storage"
    )
  })

  it("refuses an AVIF stand-in beside the WebP files, and a subfolder", async () => {
    await writeFile(path.join(folder, `${HANDLE}-1-${sha(photos[0]).slice(0, 12)}.avif`), photos[0])
    await mkdir(path.join(folder, "extra"))
    const message = await refusal()
    expect(message).toContain(".avif: not named <handle>-<n>-<hash12>.webp")
    expect(message).toContain("extra: not a photograph file")
  })

  it("refuses a changed photograph by its length and its hash", async () => {
    const [first] = catalogue.products[0].images
    await writeFile(path.join(folder, first.file), Buffer.concat([photos[0], Buffer.from([0])]))
    const message = await refusal()
    expect(message).toContain(
      `${first.file}: ${first.bytes + 1} bytes, catalogue.json says ${first.bytes}`
    )
    expect(message).toContain(`${first.file}: its sha256 is not the one catalogue.json records`)
  })

  it("refuses a file that is not a WebP, before reading it any further", async () => {
    const png = await plain(4, 4, "#fff").png().toBuffer()
    const avif = await plain(4, 4, "#fff").avif().toBuffer()
    await useFolder([
      [imageOf(png, 1, 4, 4), png],
      [imageOf(avif, 2, 4, 4), avif],
    ])
    const [first, second] = catalogue.products[0].images
    const message = await refusal()
    const rule = "not a WebP file (no RIFF container with the WEBP form type)"
    expect(message).toContain(`${first.file}: ${rule}`)
    expect(message).toContain(`${second.file}: ${rule}`)
  })

  it("refuses a photograph whose header states another pixel size than the catalogue's", async () => {
    const [first, second] = catalogue.products[0].images
    catalogue = catalogueOf([{ ...first, width: 1200, height: 900 }, second])
    expect(await refusal()).toContain(`${first.file}: 12 x 9 px, catalogue.json says 1200 x 900`)
  })

  it("reads the pixel size from the header and decodes nothing, so a file cut after its header passes", async () => {
    // A WebP header with no image data after it: no decoder can read it, and
    // the check never asks one to.
    const header = photos[0].subarray(0, 30)
    await useFolder([[imageOf(header, 1, 12, 9), header]])
    await expect(checkSeedPhotos(folder, catalogue)).resolves.toBeDefined()
    await expect(sharp(header).raw().toBuffer()).rejects.toThrow()
  })

  it("names every problem in one refusal", async () => {
    const [first, second] = catalogue.products[0].images
    await rm(path.join(folder, first.file))
    await writeFile(path.join(folder, second.file), Buffer.from("not a photograph"))
    const message = await refusal()
    expect(message.split("\n")[0]).toMatch(/^seed_photo_mismatch: \d+ problem\(s\)$/)
    expect(message).toContain(first.file)
    expect(message).toContain(second.file)
  })
})

describe("webpSize", () => {
  it("reads the canvas of a lossy, a lossless and an extended WebP", async () => {
    const lossy = await plain(1447, 1087, "#c3502b").webp({ quality: 80 }).toBuffer()
    const lossless = await plain(1087, 1447, "#2b6cc3").webp({ lossless: true }).toBuffer()
    const alpha = await plain(1254, 1254, "#2b6cc380", 4).webp().toBuffer()
    expect(lossy.toString("latin1", 12, 16)).toBe("VP8 ")
    expect(lossless.toString("latin1", 12, 16)).toBe("VP8L")
    expect(alpha.toString("latin1", 12, 16)).toBe("VP8X")
    expect(webpSize(lossy)).toEqual({ width: 1447, height: 1087 })
    expect(webpSize(lossless)).toEqual({ width: 1087, height: 1447 })
    expect(webpSize(alpha)).toEqual({ width: 1254, height: 1254 })
  })

  it("reads nothing from a header too short to hold a size", async () => {
    const lossy = await plain(4, 4, "#000").webp().toBuffer()
    expect(webpSize(lossy.subarray(0, 24))).toBeUndefined()
    expect(webpSize(Buffer.from("RIFF\0\0\0\0WEBPJUNK"))).toBeUndefined()
  })
})
