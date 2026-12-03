import { getImageProps } from "next/image"

/** When the browser fetches a photograph: first, at once, or when it nears the screen. */
export type PhotoFetch = "high" | "eager" | "lazy"

// The 4:5 khadi well a piece's photograph sits in. A piece without one shows the well alone.
const WELL = "aspect-piece rounded-md bg-khadi"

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
}: {
  /** The photograph's address, or null for a piece without one. */
  src: string | null
  /** The widest the photograph is drawn, in CSS pixels. Its height follows, at 4:5. */
  width: number
  /** How wide the photograph is in each layout. The browser reads it to pick one address. */
  sizes: string
  fetch: PhotoFetch
}) {
  if (!src) return <div className={WELL} />
  const { props } = getImageProps({
    src,
    alt: "",
    width,
    height: (width * 5) / 4,
    sizes,
    loading: fetch === "lazy" ? "lazy" : "eager",
    fetchPriority: fetch === "high" ? "high" : undefined,
  })
  // The piece's name is the text beside its photograph, so the alt is empty. It is written out
  // again here, because the lint rule that wants an alt on every img can't see inside `props`.
  // eslint-disable-next-line @next/next/no-img-element -- getImageProps wrote this img's attributes
  return <img {...props} alt="" className={`${WELL} w-full object-cover`} />
}
