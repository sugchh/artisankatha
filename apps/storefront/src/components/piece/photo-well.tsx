import { Photograph, type PhotoFetch } from "@/components/piece/photograph"
import { cn } from "@/lib/utils"

/**
 * A photograph in a khadi well whose shape and corner the caller's classes give, with nothing on
 * it. The photograph is laid over the well, so its own shape never sets the well's height once its
 * file arrives. Without one the well shows alone.
 */
export function PhotoWell({
  src,
  alt = "",
  sizes,
  fetch,
  look = "fill",
  className,
}: {
  src: string | null
  alt?: string
  /** How wide the well is in each layout, for the browser to pick a file. */
  sizes: string
  fetch: PhotoFetch
  /** How the photograph fills the well: cropped, or, in the plate's trio, whole from 768 to 1,023 px. */
  look?: "fill" | "trio"
  /** The well's shape and corner: "aspect-landscape rounded-lg". */
  className: string
}) {
  return (
    <div className={cn("relative overflow-clip bg-khadi", className)}>
      <div className="absolute inset-0">
        <Photograph src={src} alt={alt} width={640} sizes={sizes} fetch={fetch} look={look} />
      </div>
    </div>
  )
}
