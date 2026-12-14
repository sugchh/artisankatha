import { Photograph } from "@/components/piece/photograph"
import type { PlatePhoto } from "@/lib/home"
import { cn } from "@/lib/utils"

// Three photographs as one group (DESIGN.md, "The plate"): a lead at 3:4 and the 24 px corner
// beside a stacked pair at 4:3 and the 20 px corner, 16 px apart, nothing set on any of them. The
// pair sets the row's height and the lead fills it, so the columns' shares keep the lead about 3:4,
// and the group stands about 248 px tall at 390 px, 324 px at 1,024 px and 452 px once the page
// container is full. From 768 to 1,023 px the three stand in one row instead, each 3:4 at the 20 px
// corner and each photograph whole in its khadi well. With one photograph the lead stands alone,
// at 3:4 in the lead's own track, so it is never taller than the three would stand. The plate
// places the group in its own grid (trioTracks): beside the words from 640 to
// 767 px, 7 parts of the width to their 5, and in columns 7 to 12 from 1,024 px. The lead is the
// home's LCP image: fetched first, at high priority.
const PHOTO_GRID = "grid gap-4"

/**
 * The tracks the trio and the words beside it share: 5 parts to the trio's 7, 24 px apart, from 640
 * to 767 px, where the phone's four columns hold no such split, and the page's twelve columns from
 * 1,024 px.
 */
export const trioTracks =
  "sm:max-md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] sm:max-md:gap-x-6 lg:grid-cols-12 lg:gap-x-6"
/** The words' cell beside the trio: the first track from 640 to 767 px, columns 1 to 6 from 1,024 px. */
export const besideTrio =
  "sm:max-md:col-start-1 sm:max-md:row-start-1 sm:max-md:self-center lg:col-start-1 lg:col-end-7 lg:row-start-1 lg:self-center"
/** The trio's cell: the second track from 640 to 767 px, centred on the words, columns 7 to 12 from 1,024 px. */
export const trioCell =
  "sm:max-md:col-start-2 sm:max-md:row-start-1 sm:max-md:self-center lg:col-start-7 lg:col-end-13 lg:self-start"

// The lead's share beside the pair, and three equal columns from 768 to 1,023 px. A track's least
// is nought, so no photograph widens its track past its share.
const PAIRED_TRACKS = "grid-cols-[minmax(0,1.16fr)_minmax(0,1fr)] md:max-lg:grid-cols-3"
const WELL = "relative overflow-clip bg-khadi"
const LEAD_BESIDE_PAIR =
  "row-span-2 rounded-lg md:max-lg:row-span-1 md:max-lg:aspect-hero md:max-lg:rounded-tile"
const LONE_LEAD = "rounded-lg aspect-hero md:max-lg:rounded-tile"
const PAIR = "rounded-tile aspect-landscape md:max-lg:aspect-hero"
// How wide each photograph is drawn, measured at 360, 390, 640, 700, 767, 768, 1,023, 1,024, 1,280
// and 1,440 px, for the browser to pick a file. The lone lead stands in the lead's track, as wide.
const LEAD_SIZES =
  "(min-width: 90rem) 337px, (min-width: 64rem) 24vw, (min-width: 48rem) 30vw, (min-width: 40rem) 28vw, 48vw"
const PAIR_SIZES =
  "(min-width: 90rem) 291px, (min-width: 64rem) 21vw, (min-width: 48rem) 30vw, (min-width: 40rem) 24vw, 40vw"

/**
 * The trio: the lead beside the stacked pair, the three in one row from 768 to 1,023 px, or the
 * lead alone in its track when the plate has one photograph.
 */
export function PhotoTrio({
  photos,
  className,
}: {
  photos: readonly PlatePhoto[]
  className?: string
}) {
  const [lead, ...pair] = photos
  if (!lead) return null
  return (
    <div className={cn(className, PHOTO_GRID, PAIRED_TRACKS)}>
      <div className={cn(WELL, pair.length > 0 ? LEAD_BESIDE_PAIR : LONE_LEAD)}>
        <Photograph
          src={lead.url}
          alt={lead.alt}
          width={640}
          sizes={LEAD_SIZES}
          fetch="high"
          look="trio"
        />
      </div>
      {pair.map((photo) => (
        <div key={photo.url} className={cn(WELL, PAIR)}>
          <Photograph
            src={photo.url}
            alt={photo.alt}
            width={640}
            sizes={PAIR_SIZES}
            fetch="eager"
            look="trio"
          />
        </div>
      ))}
    </div>
  )
}
