import { GalleryTrack } from "@/components/piece/gallery-track"
import { PhotoAlone } from "@/components/piece/photo-alone"
import { Photograph } from "@/components/piece/photograph"
import type { GalleryPhoto } from "@/lib/product"

// How wide a slide can be: 6 of the 12 columns from 1,024 px less the thumbnails' column and its
// gap (86 px), so 558 px once the page's container is full at 1,440 px. Below 640 px it takes the
// page's whole column inside its margins. Between them the screen's height often holds it narrower
// (GALLERY), which this leaves out: a photograph wider than 4:5 is drawn wider than its box, so the
// browser picks its file by the wider number (ADR 0183).
const SIZES =
  "(min-width: 90rem) 558px, (min-width: 64rem) calc(50vw - 138px), (min-width: 40rem) 40rem, calc(100vw - 2.5rem)"
// A photograph alone has no thumbnails beside it, and takes the gallery's columns whole.
const SIZES_ALONE =
  "(min-width: 90rem) 644px, (min-width: 64rem) calc(50vw - 52px), (min-width: 40rem) 40rem, calc(100vw - 2.5rem)"

// The gallery's block: from 640 to 1,023 px as wide as a 4:5 photograph 60 percent of the screen
// tall, or 40rem, so the buy column under it starts nearer a tablet's first screen. From 1,024 px it
// fills its half of the page, beside the buy column. The small viewport's unit holds still while a
// phone's address bar comes and goes (ADR 0070).
const GALLERY = "sm:max-lg:max-w-[calc(min(60svh,40rem)*4/5)]"
// A slide's box: 4:5 at every width, as a card's, the photograph cropped to fill it (ADR 0183).
const SLIDE = "aspect-piece"

/**
 * A piece's photographs, in the operator's order, each cropped to 4:5, the first fetched
 * before anything else on the page, each described by its own alt text and captioned under the
 * row (ADR 0114). One photograph stands alone. More sit in a row that scrolls sideways and stops on
 * each, moved by a swipe or the arrow keys with no script, and by the gallery's dots and
 * thumbnails once its island runs. A screen reader hears the row as a carousel of slides, "2 of
 * 3", and each thumbnail by its role and place. The island also opens the lightbox, which shows
 * the photographs whole.
 */
export function PieceGallery({
  photos,
  title,
}: {
  photos: readonly GalleryPhoto[]
  title: string
}) {
  return (
    <div className={GALLERY}>
      <Photos photos={photos} title={title} />
    </div>
  )
}

function Photos({ photos, title }: { photos: readonly GalleryPhoto[]; title: string }) {
  const [first, ...rest] = photos
  if (!first) return <div className={`${SLIDE} rounded-md bg-khadi`} />
  // One photograph opens the lightbox too, from itself and from "View larger".
  if (rest.length === 0) {
    return (
      <PhotoAlone photo={first} title={title}>
        <span className={`block ${SLIDE}`}>
          <Photograph
            src={first.url}
            alt={first.alt}
            width={960}
            sizes={SIZES_ALONE}
            fetch="high"
            look="slide"
          />
        </span>
      </PhotoAlone>
    )
  }
  return (
    <GalleryTrack
      photos={photos}
      title={title}
      // Each slide sits in a button that opens the lightbox, so its box is a span.
      slides={photos.map(({ url, alt }, index) => (
        <span key={url} className={`block ${SLIDE}`}>
          <Photograph
            src={url}
            alt={alt}
            width={960}
            sizes={SIZES}
            // The first is the page's largest paint. The others wait out of sight until moved to.
            fetch={index === 0 ? "high" : "hidden"}
            look="slide"
          />
        </span>
      ))}
      // A thumbnail's button carries its name, so its photograph says nothing.
      thumbnails={photos.map(({ url }) => (
        <Photograph key={url} src={url} width={64} fetch="lazy" look="thumbnail" />
      ))}
    />
  )
}
