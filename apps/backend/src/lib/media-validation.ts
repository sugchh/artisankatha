import path from "node:path"

import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import sharp from "sharp"

import { MB, UPLOAD_LIMITS } from "./upload-limits"

// Every photograph Admin uploads passes through here first (ADR 0115). This middleware sits on
// Medusa's own POST /admin/uploads. It runs after Medusa has read the files into memory, and before
// Medusa's handler stores them through the file provider: R2, or the backend's own folder. A phone
// photograph taken in a maker's home carries the place it was taken (GPS) and the phone's details
// in its EXIF block. So each file is checked by its bytes, then written again with sharp in its own
// format: the pixels turned upright and into sRGB, and no EXIF, XMP, IPTC or colour profile kept.
// Only those bytes reach the provider. A refusal is a 400 whose sentence Admin shows the operator.

/** What the operator reads when an iPhone photograph arrives as HEIC. */
export const HEIC_REFUSAL =
  "Set iPhone Camera Formats to Most Compatible, or share the photo as JPEG"

export type ImageFormat = "jpeg" | "png" | "webp"

/** A file as Medusa's upload route reads it into memory: the fields read and rewritten here. */
export type UploadedFile = { originalname: string; mimetype: string; buffer: Buffer; size: number }

// The formats the store keeps: the MIME type and the endings that must match the bytes, and how
// the clean copy is written. JPEG and WebP at quality 90, the JPEG at full colour detail (4:4:4),
// so a weave's or a stitch's fine detail survives. PNG loses nothing.
const FORMATS: Readonly<
  Record<
    ImageFormat,
    Readonly<{
      mime: string
      extensions: readonly string[]
      label: string
      encode: (pipeline: sharp.Sharp) => sharp.Sharp
    }>
  >
> = {
  jpeg: {
    mime: "image/jpeg",
    extensions: [".jpg", ".jpeg"],
    label: "JPEG",
    encode: (pipeline) => pipeline.jpeg({ quality: 90, chromaSubsampling: "4:4:4" }),
  },
  png: { mime: "image/png", extensions: [".png"], label: "PNG", encode: (p) => p.png() },
  webp: {
    mime: "image/webp",
    extensions: [".webp"],
    label: "WebP",
    encode: (pipeline) => pipeline.webp({ quality: 90 }),
  },
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const EXIF_HEADER = Buffer.from("Exif\0\0")
// An iPhone's HEIC and an AVIF both start with an `ftyp` box that names brands: the main one,
// then the compatible ones. An AVIF may name `mif1` first and `avif` only among the others. Neither
// file is ever decoded here: HEIC decoders have a long history of security holes.
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs"])
const AVIF_BRANDS = new Set(["avif", "avis"])
// The EXIF tag in the first directory that points at the GPS directory.
const GPS_IFD_POINTER = 0x8825

const limits = {
  file: `${UPLOAD_LIMITS.bytes_per_file / MB} MB`,
  side: `${UPLOAD_LIMITS.px_per_side.toLocaleString("en-IN")} px`,
  pixels: `${UPLOAD_LIMITS.pixels / 1_000_000} megapixels`,
  batch: `${UPLOAD_LIMITS.batch_bytes / MB} MB`,
}

/**
 * The name a kept file goes by: its own name in lowercase words parted by hyphens, and its
 * format's ending. Medusa puts the name into the photograph's public address, so a folder in it, a
 * dot pair, a space or a right-to-left mark never gets there. A name with no letters or digits
 * becomes "photo".
 */
export function keptName(name: string, format: ImageFormat): string {
  const words = path
    .parse(name)
    .name.normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "")
  return `${words || "photo"}${FORMATS[format].extensions[0]}`
}

/** Stops the upload with a sentence for the operator: Medusa answers it as a 400. */
function refuse(message: string): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

/** The brands of a file's `ftyp` box, or none when it starts without one. */
function isobmffBrands(bytes: Buffer): string[] {
  if (bytes.length < 12 || bytes.toString("ascii", 4, 8) !== "ftyp") return []
  const boxEnd = Math.min(bytes.readUInt32BE(0), bytes.length)
  const brands = [bytes.toString("ascii", 8, 12)]
  for (let at = 16; at + 4 <= boxEnd; at += 4) brands.push(bytes.toString("ascii", at, at + 4))
  return brands
}

/** What the bytes say they are: a kept format, a HEIC or an AVIF by its brands, or null. */
export function sniffImage(bytes: Buffer): ImageFormat | "heic" | "avif" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg"
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return "png"
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp"
  }
  const brands = isobmffBrands(bytes)
  if (brands.some((brand) => AVIF_BRANDS.has(brand))) return "avif"
  if (brands.some((brand) => HEIC_BRANDS.has(brand))) return "heic"
  return null
}

/**
 * Whether an EXIF block, with or without its `Exif\0\0` header, has a GPS directory. The first
 * directory is walked for the pointer to it, in either byte order. Bytes that don't read as EXIF
 * count as no GPS: a clean copy has no EXIF at all.
 */
export function hasGpsTags(exif: Buffer): boolean {
  const tiff = exif.subarray(0, 6).equals(EXIF_HEADER) ? exif.subarray(6) : exif
  if (tiff.length < 8) return false
  const order = tiff.toString("ascii", 0, 2)
  if (order !== "II" && order !== "MM") return false
  const little = order === "II"
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
  const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at))
  if (u16(2) !== 42) return false
  const ifd = u32(4)
  if (ifd + 2 > tiff.length) return false
  const entries = u16(ifd)
  for (let index = 0; index < entries; index += 1) {
    const at = ifd + 2 + index * 12
    if (at + 12 > tiff.length) return false
    if (u16(at) === GPS_IFD_POINTER) return true
  }
  return false
}

/** The limit a photograph's size breaks, or null when it is within both. */
export function dimensionProblem(width: number, height: number): string | null {
  if (width < 1 || height < 1) return "The photo has no pixels"
  const size = `The photo is ${width} by ${height} px`
  if (width > UPLOAD_LIMITS.px_per_side || height > UPLOAD_LIMITS.px_per_side) {
    return `${size}; a photo can be at most ${limits.side} on a side`
  }
  if (width * height > UPLOAD_LIMITS.pixels) {
    return `${size}; a photo can be at most ${limits.pixels}`
  }
  return null
}

/** sharp's own reason, when it can't read the bytes, as the operator's refusal. */
function unreadable(name: string, error: unknown): never {
  const reason = error instanceof Error ? error.message : String(error)
  refuse(`${name} could not be read as a photo: ${reason}`)
}

/**
 * One file against the rules: a usable name, 1 byte up to the file limit, JPEG, PNG or WebP by its
 * bytes with a MIME type and an ending to match, and a size within the limits, read from its header
 * before any pixel is decoded.
 */
export async function validateUpload(file: UploadedFile): Promise<ImageFormat> {
  const name = file.originalname
  if (!name || name.length > 255 || /[\u0000-\u001f\u007f]/.test(name)) {
    refuse("The photo's file name is missing or unusable")
  }
  if (file.buffer.byteLength === 0) refuse(`${name} is empty`)
  if (file.buffer.byteLength > UPLOAD_LIMITS.bytes_per_file) {
    refuse(`${name} is larger than ${limits.file}`)
  }
  const sniffed = sniffImage(file.buffer)
  if (sniffed === "heic") refuse(`${name} is a HEIC photo. ${HEIC_REFUSAL}`)
  if (sniffed === null || sniffed === "avif") refuse(`${name} is not a JPEG, PNG or WebP photo`)
  const format = FORMATS[sniffed]
  const declared = file.mimetype.toLowerCase().split(";", 1)[0]!.trim()
  if (declared !== format.mime) refuse(`${name} is a ${format.label} but was sent as ${declared}`)
  if (!format.extensions.includes(path.extname(name).toLowerCase())) {
    refuse(
      `${name} is a ${format.label}, so its name must end in ${format.extensions.join(" or ")}`
    )
  }
  const { width, height } = await sharp(file.buffer)
    .metadata()
    .catch((error: unknown) => unreadable(name, error))
  const problem = dimensionProblem(width, height)
  if (problem) refuse(`${name}: ${problem}`)
  return sniffed
}

/**
 * The same photograph in its own format with nothing hidden in it. sharp turns the pixels upright
 * by the EXIF orientation, converts them to sRGB through any colour profile, and writes no EXIF,
 * XMP, IPTC or profile block. Bytes it can't decode are refused, and so is a copy that still
 * carries GPS.
 */
export async function stripImage(
  name: string,
  bytes: Buffer,
  format: ImageFormat
): Promise<Buffer> {
  const pipeline = sharp(bytes, { limitInputPixels: UPLOAD_LIMITS.pixels }).autoOrient()
  const stripped = await FORMATS[format]
    .encode(pipeline)
    .toBuffer()
    .catch((error: unknown) => unreadable(name, error))
  const { exif } = await sharp(stripped).metadata()
  if (exif && hasGpsTags(exif)) refuse(`${name} still carries location data after processing`)
  return stripped
}

/**
 * The middleware on POST /admin/uploads. A file that breaks a rule refuses the whole batch, and no
 * file is changed. Otherwise every file's bytes become its clean copy, under its kept name, before
 * Medusa's handler stores them. A request without files goes on to that handler, which answers
 * "No files were uploaded".
 */
export async function validateUploadedImages(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  const uploads = (req as MedusaRequest & { files?: UploadedFile[] }).files
  if (!Array.isArray(uploads) || uploads.length === 0) {
    next()
    return
  }
  try {
    if (uploads.length > UPLOAD_LIMITS.files) {
      refuse(`At most ${UPLOAD_LIMITS.files} photos can be uploaded at once`)
    }
    const total = uploads.reduce((sum, file) => sum + file.buffer.byteLength, 0)
    if (total > UPLOAD_LIMITS.batch_bytes) {
      refuse(`One upload can hold at most ${limits.batch} of photos`)
    }
    const stripped: { file: UploadedFile; buffer: Buffer; format: ImageFormat }[] = []
    for (const file of uploads) {
      const format = await validateUpload(file)
      stripped.push({
        file,
        buffer: await stripImage(file.originalname, file.buffer, format),
        format,
      })
    }
    for (const { file, buffer, format } of stripped) {
      file.buffer = buffer
      file.size = buffer.byteLength
      file.mimetype = FORMATS[format].mime
      file.originalname = keptName(file.originalname, format)
    }
  } catch (error) {
    next(error)
    return
  }
  next()
}
