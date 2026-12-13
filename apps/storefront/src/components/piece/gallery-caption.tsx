import { CameraIcon } from "lucide-react"
import type { ReactNode } from "react"

import type { GalleryPhoto } from "@/lib/product"

/**
 * The caption of the photograph shown, as one cell that is always as tall as the longest caption,
 * so a photograph with a longer one, as a credit makes, never moves the page under the shopper's
 * thumb (ADR 0114). The other captions hold the cell open from CSS alone, out of the page's words
 * and hidden from screen readers, so only the shown caption is read. `children` follows the shown
 * caption in its span: the gallery's polite status.
 */
export function CaptionCell({
  photos,
  shown,
  children,
}: {
  photos: readonly GalleryPhoto[]
  shown: number
  children?: ReactNode
}) {
  return (
    <span className="grid">
      {photos.map((photo, index) =>
        index === shown ? (
          <span key={index} className="[grid-area:1/1]">
            {`${photo.caption} `}
            {children}
          </span>
        ) : (
          <span
            key={index}
            aria-hidden="true"
            data-caption={photo.caption}
            className="invisible [grid-area:1/1] before:content-[attr(data-caption)]"
          />
        )
      )}
    </span>
  )
}

/**
 * The caption of a piece's gallery, the figure's last child: the photograph shown named by its
 * role, or a small batch's line led by the 16 px camera, and the credit its licence asks for, in
 * Small dust (ADR 0114). On screen it comes first in the figure's caption row and takes the rest of
 * it from View larger, its line centred on the button's 44 px; a caption too long for one line
 * beside the button takes the row whole, and the button goes to a line of its own at the content's
 * left edge. `children` is the polite status that says the place once the row comes to rest (ADR 0068),
 * inside the caption as in the old store, so the figure's words hold it.
 */
export function GalleryCaption({
  photos,
  shown,
  children,
}: {
  photos: readonly GalleryPhoto[]
  shown: number
  children?: ReactNode
}) {
  return (
    <figcaption className="order-1 mt-2 flex min-w-0 flex-auto items-start gap-2 self-center text-small text-dust">
      {photos[shown]?.batch ? (
        <CameraIcon
          size={16}
          className="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
          focusable="false"
        />
      ) : null}
      <CaptionCell photos={photos} shown={shown}>
        {children}
      </CaptionCell>
    </figcaption>
  )
}
