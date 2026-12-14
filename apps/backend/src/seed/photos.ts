import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"

import { sniffImage } from "../lib/media-validation"
import { refuseSeed } from "../lib/refusals"
import { SEED_PHOTO_NAME, type SeedCatalogue, type SeedImage } from "./catalogue"

// The seed's photographs: the owner's own photographs of the pieces, in seed/photos/ as WebP files
// named `<handle>-<n>-<hash12>.webp`. The whole folder is checked against catalogue.json before
// anything is written or uploaded, and each file is then uploaded exactly as it was checked.
// Nothing here decodes a photograph: the format comes from the file's first bytes, and the size in
// pixels from its WebP header.

/** Each photograph's bytes as the check read them, by file name, so the upload sends exactly what was checked. */
export type VerifiedPhotos = ReadonlyMap<string, Buffer>

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")

/**
 * The size a WebP file's header states, read without decoding it: from the `VP8X` chunk of an
 * extended file (width and height in 24 bits, less one), the key frame of a lossy `VP8 ` file
 * (14 bits each, after its start code) or the header of a lossless `VP8L` one (14 bits each, less
 * one, after its signature byte). Undefined when the header is too short or none of the three.
 */
export function webpSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 30) return undefined
  switch (bytes.toString("latin1", 12, 16)) {
    case "VP8X":
      return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 }
    case "VP8 ":
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return undefined
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
    case "VP8L": {
      if (bytes[20] !== 0x2f) return undefined
      const bits = bytes.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
    default:
      return undefined
  }
}

/**
 * Checks that the folder holds exactly the photographs catalogue.json lists, each named for its
 * piece and its place in the gallery, with the catalogue's length and sha256, a WebP file's first
 * bytes, and the catalogue's size in its header. Hands back the bytes it checked, or refuses with
 * seed_photo_mismatch, naming each file and the rule it breaks.
 */
export async function checkSeedPhotos(
  folder: string,
  catalogue: SeedCatalogue
): Promise<VerifiedPhotos> {
  const listed = new Map<string, SeedImage>()
  const handles = new Set<string>()
  for (const product of catalogue.products) {
    handles.add(product.handle)
    for (const image of product.images) listed.set(image.file, image)
  }

  const problems: string[] = []
  const verified = new Map<string, Buffer>()
  const entries = await readdir(folder, { withFileTypes: true })
  const present = new Set(entries.map((entry) => entry.name))
  for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    const name = entry.name
    if (!entry.isFile()) {
      problems.push(`${name}: not a photograph file (the folder holds photographs only)`)
      continue
    }
    const match = SEED_PHOTO_NAME.exec(name)
    if (!match) {
      problems.push(`${name}: not named <handle>-<n>-<hash12>.webp`)
      continue
    }
    const image = listed.get(name)
    if (!image) {
      const handle = match[1] ?? ""
      problems.push(
        handles.has(handle)
          ? `${name}: not among the photographs catalogue.json lists for ${handle}`
          : `${name}: no product in catalogue.json has the handle ${handle}`
      )
      continue
    }
    const bytes = await readFile(path.join(folder, name))
    const before = problems.length
    if (bytes.length !== image.bytes) {
      problems.push(`${name}: ${bytes.length} bytes, catalogue.json says ${image.bytes}`)
    }
    if (sha256(bytes) !== image.sha256) {
      problems.push(`${name}: its sha256 is not the one catalogue.json records`)
    }
    if (sniffImage(bytes) !== "webp") {
      problems.push(`${name}: not a WebP file (no RIFF container with the WEBP form type)`)
    }
    if (problems.length > before) continue
    const size = webpSize(bytes)
    if (size?.width !== image.width || size.height !== image.height) {
      problems.push(
        `${name}: ${size ? `${size.width} x ${size.height} px` : "no pixel size in its header"}, catalogue.json says ${image.width} x ${image.height}`
      )
      continue
    }
    verified.set(name, bytes)
  }
  for (const file of listed.keys()) {
    if (!present.has(file)) problems.push(`${file}: listed in catalogue.json but not in the folder`)
  }

  if (problems.length > 0) refuseSeed("seed_photo_mismatch", problems)
  return verified
}
