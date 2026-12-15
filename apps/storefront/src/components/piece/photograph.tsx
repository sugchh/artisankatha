import { getImageProps } from "next/image"
import type { CSSProperties, SyntheticEvent } from "react"

/**
 * When the browser fetches a photograph: first, at once, when it nears the screen, or, for a
 * slide the gallery keeps out of sight, when it nears the screen and after the rest. `low` is at
 * once but at low priority, which React never preloads: for a photograph in the not-found page,
 * which every page's answer carries, so a preload there would be on every page.
 */
export type PhotoFetch = "high" | "eager" | "lazy" | "hidden" | "low"

/**
 * Where a photograph is drawn: on a card, in a slide, as a thumbnail, on a bag line, on a tile of
 * Shop by type, in a craft's row of the menu, in the lightbox, where a photograph taller than wide
 * is drawn by its height, filling a box that its parent draws, or in the plate's trio, whole from
 * 768 to 1,023 px.
 */
export type PhotoLook =
  | "card"
  | "slide"
  | "thumbnail"
  | "line"
  | "tile"
  | "row"
  | "lightbox"
  | "lightboxTall"
  | "fill"
  | "trio"

// The 4:5 khadi well a piece's photograph sits in. A piece without one shows the well alone.
const WELL = "aspect-piece rounded-md bg-khadi"
const LOOKS: Record<PhotoLook, string> = {
  // A card crops its photograph to the well.
  card: `${WELL} w-full object-cover`,
  // A gallery's photograph fills its slide's square, cropped round its middle (ADR 0070).
  slide: "size-full rounded-md bg-khadi object-cover",
  // A thumbnail is cropped to 64 by 80 px, at the 12 px corner that sits inside its ring.
  thumbnail: "block h-20 w-16 rounded-thumb bg-khadi object-cover",
  // A bag line's is a thumbnail below 1,024 px, and 144 by 180 px at the 16 px corner from there.
  line: "block h-20 w-16 rounded-thumb bg-khadi object-cover lg:h-45 lg:w-36 lg:rounded-md",
  // A tile of Shop by type fills its square. Marked, it sits in the tile's ring, whose 16 px corner
  // less the gap takes the 12 px one.
  tile: "block size-full rounded-md bg-khadi object-cover group-aria-[current=page]/tile:rounded-thumb",
  // A craft's row in the menu: a 40 px square at the 8 px corner, whatever the text's size, so the
  // name beside it keeps the width it needs.
  row: "block size-[40px] shrink-0 rounded-sm bg-khadi object-cover",
  // The lightbox's photograph keeps its own shape on the lightbox's dark ground, as wide as its
  // slide's square, or as tall for one taller than wide (ADR 0071).
  lightbox: "h-auto w-full max-h-full rounded-tile object-contain",
  lightboxTall: "h-full w-auto max-w-full rounded-tile object-contain",
  // A box its parent draws, which gives the shape and the corner: a photograph's well
  // (photo-well.tsx), or a tile of the order's head.
  fill: "size-full object-cover",
  // The plate's trio fills its wells, cropped round the middle, except from 768 to 1,023 px, where
  // its row of three shows each photograph whole in its khadi well.
  trio: "size-full object-cover md:max-lg:object-contain",
}

/**
 * The lightbox's photograph, zoomed: that many times as wide as it fits, or as tall for one taller
 * than wide. It overflows its slide, which scrolls to pan it, so it neither shrinks to the slide
 * nor stops at its edge: Tailwind's base styles hold every img to its box's width (ADR 0072).
 */
function zoomed(look: PhotoLook, zoom: number): CSSProperties | undefined {
  if (zoom <= 1) return undefined
  const size = `${zoom * 100}%`
  const side = look === "lightboxTall" ? { height: size } : { width: size }
  return { ...side, maxWidth: "none", maxHeight: "none", flexShrink: 0 }
}

/**
 * A piece's photograph, written on the server as a plain img. `getImageProps` works out what
 * Next.js's `<Image>` would put on its img: the photograph's address at each width through the
 * optimiser, and the width and height that hold its place while it loads. `<Image>` is a client
 * module, and this is not, so a photograph hands the browser no script (ADR 0060).
 */
export function Photograph({
  src,
  width,
  sizes,
  fetch,
  alt = "",
  look = "card",
  zoom = 1,
  onLoad,
}: {
  /** The photograph's address, or null for a piece without one. */
  src: string | null
  /** The widest the photograph is drawn, in CSS pixels. Its height follows, at 4:5. */
  width: number
  /**
   * How wide the photograph is in each layout. The browser reads it to pick one address. Left out
   * for a photograph drawn at its width in every layout, such as a thumbnail: Next.js then gives
   * it two addresses, at 1x and 2x.
   */
  sizes?: string
  fetch: PhotoFetch
  /** What a screen reader says. A card's is empty, since the piece's name beside it says it. */
  alt?: string
  /** Where it is drawn: on a card, unless said otherwise. */
  look?: PhotoLook
  /** How many times its size the lightbox draws it: 1, its whole size, unless zoomed. */
  zoom?: number
  /** Called once the file has loaded: the lightbox reads the photograph's shape there. */
  onLoad?: (event: SyntheticEvent<HTMLImageElement>) => void
}) {
  // A piece without a photograph shows the well alone, in the shape and corner of its look.
  if (!src) return <div className={look === "card" ? WELL : LOOKS[look]} />
  const { props } = getImageProps({
    src,
    alt,
    width,
    height: (width * 5) / 4,
    sizes,
    loading: fetch === "high" || fetch === "eager" || fetch === "low" ? "eager" : "lazy",
    fetchPriority:
      fetch === "high" ? "high" : fetch === "hidden" || fetch === "low" ? "low" : undefined,
  })
  // The alt is written out again here, because the lint rule that wants an alt on every img
  // can't see inside `props`.
  return (
    // eslint-disable-next-line @next/next/no-img-element -- getImageProps wrote this img's attributes
    <img
      {...props}
      alt={alt}
      className={LOOKS[look]}
      style={{ ...props.style, ...zoomed(look, zoom) }}
      onLoad={onLoad}
    />
  )
}
