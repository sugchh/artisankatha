import type { CatalogImageDTO } from "@artisankatha/shared"
import Link from "next/link"
import type { ComponentProps, ReactNode } from "react"

import { MakersThread } from "@/components/editorial/makers-thread"
import { PhotoWell } from "@/components/piece/photo-well"
import type { PhotoFetch } from "@/components/piece/photograph"
import { buttonVariants, flushLink } from "@/components/ui/button-variants"
import { pageContainer } from "@/lib/layout"
import { cn } from "@/lib/utils"

// A showcase (DESIGN.md; ADR 0169): a heading, a line and one way to the pieces, joined by the
// maker's thread to four of their photographs, each 4:5, with nothing set on them. It knows no
// batch: whoever draws it hands it the words, the photographs and whose craft the thread is of. The
// words come first. Below 640 px three photographs follow them, and from 640 px four in a waving
// row. From 1,024 px the words take the left of one box with the photographs, level with their
// middle, and the box grows under words that need more room, so the thread never meets them.

/** Somewhere a showcase leads, and the words that say so. */
export type Way = Readonly<{ label: string; href: ComponentProps<typeof Link>["href"] }>

const ACTIONS =
  "mt-2 flex w-full flex-col items-start gap-4 md:w-auto md:flex-row md:flex-wrap md:items-center md:gap-x-8"

// The scene's box: 350 by 376 px on a phone 390 px wide, 704 by 264 on a tablet at 768 px, and 1,312
// by 500 once the page's container is full. The photographs stand in it by its percentages, and the
// thread is drawn in its px (makers-thread.tsx), so a change here is a change there.
const SCENE =
  "relative aspect-[350/376] sm:aspect-[704/264] lg:col-start-1 lg:row-start-1 lg:aspect-[1312/500] lg:self-end"
// How wide the first photograph and the rest are drawn, for the browser to pick a file. Below 640 px
// the first asks for less than the 53vw it is drawn at, so that the widest phones take the 640 px
// file and not one twice its weight for a twelfth more width. No share is under 21vw, since Next.js
// then lists files as small as Shop by type's tiles, on every address the page carries.
const LEAD_SIZES =
  "(min-width: 90rem) 280px, (min-width: 64rem) 21vw, (min-width: 40rem) 25vw, 48vw"
const REST_SIZES = "(min-width: 64rem) 208px, (min-width: 40rem) 22vw, 34vw"

type Place = Readonly<{ className: string; sizes: string; fetch: PhotoFetch }>
/** Where each photograph stands, and when a page's head fetches it. The fourth waits: a phone hides it. */
const PLACES: readonly Place[] = [
  {
    className:
      "top-[9.574%] left-0 w-[58.857%] rounded-lg sm:top-[12.879%] sm:w-[26.136%] lg:top-[11.2%] lg:left-[43.902%] lg:w-[21.341%]",
    sizes: LEAD_SIZES,
    fetch: "high",
  },
  {
    className:
      "top-0 left-[63.429%] w-[36.571%] rounded-md sm:left-[28.977%] sm:w-[22.727%] lg:left-[67.073%] lg:w-[15.244%] lg:rounded-tile",
    sizes: REST_SIZES,
    fetch: "eager",
  },
  {
    className:
      "top-[48.936%] left-[63.429%] w-[36.571%] rounded-md sm:top-[23.485%] sm:left-[54.545%] sm:w-[22.727%] lg:top-[20.8%] lg:left-[84.146%] lg:w-[15.854%] lg:rounded-tile",
    sizes: REST_SIZES,
    fetch: "eager",
  },
  {
    className:
      "rounded-md max-sm:hidden sm:top-[5.303%] sm:left-[80.114%] sm:w-[19.886%] lg:top-[54.8%] lg:left-[67.073%] lg:w-[12.805%] lg:rounded-tile",
    sizes: REST_SIZES,
    fetch: "lazy",
  },
]

export function Showcase({
  id,
  heading,
  lead,
  action,
  more,
  photos,
  craft,
  head = false,
  aside,
  className,
}: {
  /** The heading's id, which names the section. */
  id: string
  heading: string
  lead: string
  /** The way to the pieces, as a button. */
  action: Way
  /** A second way, as a link after the button. */
  more?: Way | null
  /** Three photographs or four, the first the largest; or one alone, which no thread joins; or none. */
  photos: readonly CatalogImageDTO[]
  /** The handle of the craft whose thread it is, or null for no one craft's. */
  craft: string | null
  /**
   * Whether it heads its page. Then its heading is the page's h1, its button the page's one haldi
   * and its first photograph the first fetched. Elsewhere the page's own head has all three.
   */
  head?: boolean
  /** The page's chalk aside, over the heading of a page's head. */
  aside?: ReactNode
  className?: string
}) {
  const Heading = head ? "h1" : "h2"
  const joined = photos.length > 2
  return (
    <section aria-labelledby={id} className={cn(pageContainer, className)}>
      <div className="flex flex-col gap-6 md:gap-8 lg:grid">
        <div
          className={cn(
            "flex flex-col items-start gap-6 lg:col-start-1 lg:row-start-1 lg:self-center",
            joined ? "lg:relative lg:z-1 lg:w-[42%] lg:pb-[6%]" : "lg:w-1/2"
          )}
        >
          {aside}
          <Heading
            id={id}
            className={cn("text-balance text-kajal", head ? "text-display" : "text-h2")}
          >
            {heading}
          </Heading>
          <p className="max-w-measure text-lead text-kajal">{lead}</p>
          <div className={ACTIONS}>
            {/* The button takes the column's width on a phone, and its words' from 640 px, up to the column's. */}
            <Link
              href={action.href}
              className={cn(
                buttonVariants({ variant: head ? "primary" : "outline", size: "lg" }),
                "max-w-full max-sm:w-full"
              )}
            >
              {action.label}
            </Link>
            {more ? (
              <Link href={more.href} className={cn(flushLink, "md:-mr-2")}>
                {more.label}
              </Link>
            ) : null}
          </div>
        </div>
        {joined ? (
          <div className={SCENE}>
            <MakersThread craft={craft} />
            {photos.slice(0, PLACES.length).map(({ url, alt }, index) => {
              const place = PLACES[index]!
              return (
                <PhotoWell
                  key={url}
                  src={url}
                  alt={alt}
                  sizes={place.sizes}
                  fetch={head ? place.fetch : "lazy"}
                  className={`absolute aspect-piece ${place.className}`}
                />
              )
            })}
          </div>
        ) : photos[0] ? (
          <PhotoWell
            src={photos[0].url}
            alt={photos[0].alt}
            sizes={LEAD_SIZES}
            fetch={head ? "high" : "lazy"}
            className="aspect-piece w-[58.857%] rounded-lg sm:w-[26.136%] lg:col-start-1 lg:row-start-1 lg:w-[21.341%] lg:justify-self-end"
          />
        ) : null}
      </div>
    </section>
  )
}
