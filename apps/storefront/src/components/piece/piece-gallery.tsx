import { GalleryTrack } from "@/components/piece/gallery-track"
import { Photograph } from "@/components/piece/photograph"

// How wide a slide is drawn: 7 of the 12 columns from 1,440 px and 6 from 1,024 px, less the
// thumbnails' column and its gap (86 px), then the page's whole column inside its margins.
const SIZES =
  "(min-width: 90rem) 670px, (min-width: 64rem) calc(50vw - 138px), (min-width: 48rem) calc(100vw - 4rem), calc(100vw - 2.5rem)"
// A photograph alone has no thumbnails beside it, and takes the gallery's columns whole.
const SIZES_ALONE =
  "(min-width: 90rem) 756px, (min-width: 64rem) calc(50vw - 52px), (min-width: 48rem) calc(100vw - 4rem), calc(100vw - 2.5rem)"

// A slide's box: 4:5, and from 640 to 1,023 px the column's width at no more than 60 percent of
// the screen's height, so the buy column under the gallery starts nearer a tablet's first screen.
const SLIDE = "aspect-piece sm:max-lg:aspect-auto sm:max-lg:h-[min(60svh,40rem)]"

/**
 * A piece's photographs, in the operator's order, the first fetched before anything else on the
 * page. One photograph stands alone. More sit in a row that scrolls sideways and stops on each,
 * moved by a swipe or the arrow keys with no script, and by the gallery's dots and thumbnails once
 * its island runs. A screen reader hears the row as a carousel of slides, "2 of 3". The island
 * also opens the lightbox, which draws the photographs again, larger.
 */
export function PieceGallery({ photos, title }: { photos: readonly string[]; title: string }) {
  const [first, ...rest] = photos
  if (!first) return <Photograph src={null} width={960} sizes={SIZES_ALONE} fetch="high" />
  if (rest.length === 0) {
    return (
      <div className={SLIDE}>
        <Photograph
          src={first}
          alt={title}
          width={960}
          sizes={SIZES_ALONE}
          fetch="high"
          look="slide"
        />
      </div>
    )
  }
  return (
    <GalleryTrack
      photos={photos}
      title={title}
      // Each slide sits in a button that opens the lightbox, so its box is a span.
      slides={photos.map((src, index) => (
        <span key={src} className={`block ${SLIDE}`}>
          <Photograph
            src={src}
            alt={title}
            width={960}
            sizes={SIZES}
            // The first is the page's largest paint. The others wait out of sight until moved to.
            fetch={index === 0 ? "high" : "hidden"}
            look="slide"
          />
        </span>
      ))}
      // A thumbnail's button carries its name, so its photograph says nothing.
      thumbnails={photos.map((src) => (
        <Photograph key={src} src={src} width={64} fetch="lazy" look="thumbnail" />
      ))}
    />
  )
}
