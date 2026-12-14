import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import sharp from "sharp"

import {
  HEIC_REFUSAL,
  dimensionProblem,
  hasGpsTags,
  keptName,
  sniffImage,
  stripImage,
  validateUpload,
  validateUploadedImages,
  type UploadedFile,
} from "../media-validation"
import { UPLOAD_LIMITS } from "../upload-limits"
import { HEIC, gpsJpeg, image, isobmff, jpeg, png, webp } from "./photos"

// The seam is the validator and the re-encoder (04 F.4): a file's name, MIME
// type and bytes in; a refusal, or the same photograph in its own format with
// no metadata, out. The GPS-tagged photograph is checked to carry GPS before
// the strip.

const file = (originalname: string, mimetype: string, buffer: Buffer): UploadedFile => ({
  originalname,
  mimetype,
  buffer,
  size: buffer.byteLength,
})

const exifOf = async (buffer: Buffer) => (await sharp(buffer).metadata()).exif

/** The sentence of a refusal: a MedusaError of the invalid-data type. */
const refusal = async (attempt: Promise<unknown>) => {
  try {
    await attempt
  } catch (error) {
    expect(error).toBeInstanceOf(MedusaError)
    expect((error as MedusaError).type).toBe(MedusaError.Types.INVALID_DATA)
    return (error as MedusaError).message
  }
  throw new Error("the upload was accepted")
}

describe("sniffImage", () => {
  it("names JPEG, PNG and WebP by their magic bytes", async () => {
    expect(sniffImage(await jpeg())).toBe("jpeg")
    expect(sniffImage(await png())).toBe("png")
    expect(sniffImage(await webp())).toBe("webp")
  })

  it("recognises a HEIC and an AVIF by their brands without decoding them", () => {
    for (const brand of ["heic", "heix", "hevc"]) expect(sniffImage(isobmff(brand))).toBe("heic")
    expect(sniffImage(HEIC)).toBe("heic")
    expect(sniffImage(isobmff("mif1", "heic"))).toBe("heic")
    expect(sniffImage(isobmff("avif", "mif1", "miaf"))).toBe("avif")
    expect(sniffImage(isobmff("avis"))).toBe("avif")
    // An AVIF whose major brand is the structural mif1 names avif among the
    // compatible brands: an AVIF, not an iPhone photo.
    expect(sniffImage(isobmff("mif1", "avif", "miaf"))).toBe("avif")
    // A container that names neither is neither.
    expect(sniffImage(isobmff("mif1"))).toBeNull()
  })

  it("answers null for anything else", () => {
    expect(sniffImage(Buffer.alloc(0))).toBeNull()
    expect(sniffImage(Buffer.from("%PDF-1.7 not a photo"))).toBeNull()
    expect(sniffImage(Buffer.from("RIFF....WAVE"))).toBeNull()
  })
})

describe("hasGpsTags", () => {
  it("finds the GPS directory a phone photo carries, in either byte order", async () => {
    const exif = await exifOf(await gpsJpeg())
    expect(exif).toBeDefined()
    expect(hasGpsTags(exif!)).toBe(true)
    // A hand-built big-endian TIFF header whose one IFD0 entry is the GPS pointer.
    const bigEndian = Buffer.from([
      0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x88, 0x25, 0x00, 0x04, 0x00,
      0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x1a, 0x00, 0x00, 0x00, 0x00,
    ])
    expect(hasGpsTags(bigEndian)).toBe(true)
    expect(hasGpsTags(Buffer.concat([Buffer.from("Exif\0\0"), bigEndian]))).toBe(true)
  })

  it("is false for EXIF without a GPS directory, and for bytes that are not EXIF", async () => {
    const exif = await exifOf(
      await image()
        .jpeg()
        .withExif({ IFD0: { Make: "Test phone" } })
        .toBuffer()
    )
    expect(exif).toBeDefined()
    expect(hasGpsTags(exif!)).toBe(false)
    expect(hasGpsTags(Buffer.alloc(0))).toBe(false)
    expect(hasGpsTags(Buffer.from("Exif\0\0II*\0"))).toBe(false)
    expect(hasGpsTags(Buffer.from("not a tiff header at all"))).toBe(false)
  })
})

describe("dimensionProblem", () => {
  it("allows up to 8,000 px a side and 40 megapixels", () => {
    expect(dimensionProblem(8_000, 5_000)).toBeNull()
    expect(dimensionProblem(1, 1)).toBeNull()
    expect(dimensionProblem(8_001, 1)).toMatch(/8,000 px/)
    expect(dimensionProblem(1, 8_001)).toMatch(/8,000 px/)
    expect(dimensionProblem(8_000, 5_001)).toMatch(/40 megapixels/)
    expect(dimensionProblem(0, 10)).toMatch(/no pixels/)
  })
})

describe("validateUpload", () => {
  it("accepts a JPEG, a PNG and a WebP whose MIME type and extension match their bytes", async () => {
    expect(await validateUpload(file("saree.jpg", "image/jpeg", await jpeg()))).toBe("jpeg")
    expect(
      await validateUpload(file("saree.JPEG", "image/jpeg; charset=binary", await jpeg()))
    ).toBe("jpeg")
    expect(await validateUpload(file("saree.png", "image/png", await png(3, 5)))).toBe("png")
    expect(await validateUpload(file("saree.webp", "image/webp", await webp()))).toBe("webp")
  })

  it("refuses a HEIC with the iPhone message, whatever its name or MIME type says", async () => {
    expect(await refusal(validateUpload(file("IMG_0001.heic", "image/heic", HEIC)))).toContain(
      HEIC_REFUSAL
    )
    expect(await refusal(validateUpload(file("IMG_0001.jpg", "image/jpeg", HEIC)))).toContain(
      HEIC_REFUSAL
    )
  })

  it("refuses an AVIF and anything that is not a JPEG, PNG or WebP", async () => {
    expect(
      await refusal(validateUpload(file("photo.avif", "image/avif", isobmff("avif"))))
    ).toMatch(/JPEG, PNG or WebP/)
    expect(
      await refusal(validateUpload(file("photo.jpg", "image/jpeg", Buffer.from("%PDF-1.7"))))
    ).toMatch(/JPEG, PNG or WebP/)
  })

  it("refuses a MIME type or an extension that does not match the bytes", async () => {
    expect(await refusal(validateUpload(file("saree.png", "image/png", await jpeg())))).toMatch(
      /sent as image\/png/
    )
    expect(await refusal(validateUpload(file("saree.png", "image/jpeg", await jpeg())))).toMatch(
      /end in \.jpg or \.jpeg/
    )
    expect(await refusal(validateUpload(file("saree", "image/webp", await webp())))).toMatch(
      /end in \.webp/
    )
  })

  it("refuses an empty file, one over 10 MB, and an unusable name", async () => {
    expect(await refusal(validateUpload(file("saree.jpg", "image/jpeg", Buffer.alloc(0))))).toMatch(
      /empty/
    )
    const tooBig = Buffer.alloc(UPLOAD_LIMITS.bytes_per_file + 1)
    expect(await refusal(validateUpload(file("saree.jpg", "image/jpeg", tooBig)))).toMatch(/10 MB/)
    for (const name of ["", "bad\u0000name.jpg", `${"a".repeat(252)}.jpg`]) {
      expect(await refusal(validateUpload(file(name, "image/jpeg", await jpeg())))).toMatch(/name/)
    }
  })

  it("refuses a photograph wider than 8,000 px from its header, before decoding it", async () => {
    expect(
      await refusal(validateUpload(file("wide.png", "image/png", await png(8_001, 1))))
    ).toMatch(/8,000 px/)
  })

  it("refuses bytes with a JPEG signature that sharp cannot read as one", async () => {
    const garbage = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("not a jpeg")])
    expect(await refusal(validateUpload(file("saree.jpg", "image/jpeg", garbage)))).toMatch(
      /could not be read as a photo/
    )
  })
})

describe("stripImage", () => {
  it("re-encodes a GPS-tagged JPEG as a JPEG without any EXIF, so no GPS", async () => {
    const source = await gpsJpeg()
    expect(hasGpsTags((await exifOf(source))!)).toBe(true)

    const stripped = await stripImage("saree.jpg", source, "jpeg")

    const metadata = await sharp(stripped).metadata()
    expect(metadata.format).toBe("jpeg")
    expect(metadata.width).toBe(4)
    expect(metadata.height).toBe(2)
    expect(metadata.exif).toBeUndefined()
    expect(metadata.xmp).toBeUndefined()
    expect(metadata.iptc).toBeUndefined()
  })

  it("applies the EXIF orientation to the pixels and drops the tag", async () => {
    const rotated = await image(4, 2).jpeg().withMetadata({ orientation: 6 }).toBuffer()
    expect((await sharp(rotated).metadata()).orientation).toBe(6)

    const metadata = await sharp(await stripImage("saree.jpg", rotated, "jpeg")).metadata()
    expect([metadata.width, metadata.height]).toEqual([2, 4])
    expect(metadata.orientation).toBeUndefined()
  })

  it("keeps a PNG a PNG and a WebP a WebP", async () => {
    const asPng = await stripImage("back.png", await png(), "png")
    expect((await sharp(asPng).metadata()).format).toBe("png")
    const asWebp = await stripImage("back.webp", await webp(), "webp")
    expect((await sharp(asWebp).metadata()).format).toBe("webp")
  })

  it("refuses a photograph whose pixels cannot be decoded, as a 400 and not a crash", async () => {
    const whole = await jpeg(64, 64)
    const truncated = whole.subarray(0, whole.byteLength / 2)
    expect(await refusal(stripImage("saree.jpg", truncated, "jpeg"))).toMatch(
      /saree\.jpg could not be read as a photo/
    )
  })
})

describe("validateUploadedImages", () => {
  const run = async (files: UploadedFile[] | undefined) => {
    const req = { files } as unknown as MedusaRequest
    const next = jest.fn() as unknown as MedusaNextFunction & jest.Mock
    await validateUploadedImages(req, {} as MedusaResponse, next)
    return { req, next }
  }
  const filesOf = (req: MedusaRequest) => (req as MedusaRequest & { files: UploadedFile[] }).files
  const errorOf = (next: jest.Mock) => next.mock.calls[0]![0] as MedusaError

  it("replaces every parsed file with its stripped bytes and passes the request on", async () => {
    const source = await gpsJpeg()
    const { req, next } = await run([
      file("saree.jpg", "image/jpeg", source),
      file("back.png", "image/png", await png()),
    ])

    expect(next).toHaveBeenCalledWith()
    const files = filesOf(req)
    expect(files).toHaveLength(2)
    expect(files[0]!.buffer.equals(source)).toBe(false)
    expect((await sharp(files[0]!.buffer).metadata()).exif).toBeUndefined()
    expect(files[0]!.size).toBe(files[0]!.buffer.byteLength)
    expect(files[0]!.mimetype).toBe("image/jpeg")
    expect((await sharp(files[1]!.buffer).metadata()).format).toBe("png")
  })

  it("leaves a request without files to Medusa's own handler", async () => {
    const { next } = await run(undefined)
    expect(next).toHaveBeenCalledWith()
  })

  it("hands a refusal to the error handler and replaces nothing", async () => {
    const photo = await jpeg()
    const heic = file("IMG_0001.heic", "image/heic", HEIC)
    const { req, next } = await run([file("saree.jpg", "image/jpeg", photo), heic])

    const error = errorOf(next)
    expect(error).toBeInstanceOf(MedusaError)
    expect(error.message).toContain(HEIC_REFUSAL)
    // No bytes were replaced, the valid file's included: the batch is refused as a whole.
    expect(filesOf(req)[0]!.buffer).toBe(photo)
    expect(filesOf(req)[1]).toBe(heic)
  })

  it("refuses more than 12 files, or more than 50 MB in one upload", async () => {
    const photo = await jpeg()
    const many = Array.from({ length: UPLOAD_LIMITS.files + 1 }, (_, i) =>
      file(`photo-${i}.jpg`, "image/jpeg", photo)
    )
    expect(errorOf((await run(many)).next).message).toMatch(/12 photos/)

    const big = Buffer.alloc(UPLOAD_LIMITS.bytes_per_file)
    const heavy = Array.from({ length: 6 }, (_, i) => file(`photo-${i}.jpg`, "image/jpeg", big))
    expect(errorOf((await run(heavy)).next).message).toMatch(/50 MB/)
  })
})

// The store's own (ADR 0115): Medusa puts a kept file's name into its public address.
describe("keptName", () => {
  it("keeps a name of plain words, with its format's ending", () => {
    expect(keptName("kantha-saree-1.jpg", "jpeg")).toBe("kantha-saree-1.jpg")
    expect(keptName("IMG_0412 Front.JPEG", "jpeg")).toBe("img-0412-front.jpg")
    expect(keptName("Back view.png", "png")).toBe("back-view.png")
  })

  it("lets no folder, dot pair or right-to-left mark into the address", () => {
    expect(keptName("../../etc/passwd.webp", "webp")).toBe("passwd.webp")
    expect(keptName("a/b/c.jpg", "jpeg")).toBe("c.jpg")
    expect(keptName("photo\u202egpj.png", "png")).toBe("photo-gpj.png")
  })

  it("names a photograph with no letters or digits photo", () => {
    expect(keptName("___.jpg", "jpeg")).toBe("photo.jpg")
    expect(keptName("ಕಾಂತಾ.webp", "webp")).toBe("photo.webp")
  })
})

describe("validateUploadedImages, the kept name", () => {
  it("gives each kept file its kept name", async () => {
    const req = {
      files: [file("Front View.JPG", "image/jpeg", await jpeg())],
    } as unknown as MedusaRequest
    const next = jest.fn() as unknown as MedusaNextFunction
    await validateUploadedImages(req, {} as MedusaResponse, next)
    expect((req as MedusaRequest & { files: UploadedFile[] }).files[0]!.originalname).toBe(
      "front-view.jpg"
    )
  })
})
