import sharp from "sharp"

// The photographs the upload tests post, made with sharp at test time so no
// binary is committed: a plain JPEG, PNG or WebP of a few pixels; a JPEG
// carrying the GPS directory a phone writes; and the `ftyp` header of an ISO
// base media file (a HEIC from an iPhone, an AVIF), which is never decoded.

/** The GPS directory of a phone photo, as sharp writes it. */
export const GPS = {
  GPSLatitudeRef: "N",
  GPSLatitude: "22/1 34/1 0/1",
  GPSLongitudeRef: "E",
  GPSLongitude: "88/1 21/1 0/1",
}

export const image = (width = 4, height = 2) =>
  sharp({ create: { width, height, channels: 3, background: { r: 120, g: 80, b: 40 } } })

export const jpeg = (width?: number, height?: number) => image(width, height).jpeg().toBuffer()
export const png = (width?: number, height?: number) => image(width, height).png().toBuffer()
export const webp = () => image().webp().toBuffer()

/** A JPEG with the device and GPS tags a phone writes. */
export const gpsJpeg = () =>
  image()
    .jpeg()
    .withExif({ IFD0: { Make: "Test phone" }, IFD3: GPS })
    .toBuffer()

/**
 * The `ftyp` box an ISO base media file starts with: the box size, "ftyp",
 * the major brand, the minor version, then the compatible brands.
 */
export const isobmff = (brand: string, ...compatible: string[]) =>
  Buffer.concat([
    Buffer.from([0, 0, 0, 16 + 4 * compatible.length]),
    Buffer.from("ftyp"),
    Buffer.from(brand),
    Buffer.alloc(4),
    ...compatible.map((name) => Buffer.from(name)),
  ])

/** The start of a HEIC as an iPhone writes it. */
export const HEIC = isobmff("heic", "mif1", "heic")
