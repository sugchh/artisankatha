import Link from "next/link"

// The mark and the lockup (05 §7.39; ADR-242, ADR-249). The mark is the haldi
// disc, a ring of running stitches (kantha) and the Devanagari "क" of Yatra
// One (Catherine Leigh Schmidt, OFL), all in kajal: one inline SVG, so no
// font carries the glyph. Its geometry is taken from the canvas "ArtisanKatha
// brand marks", not redrawn: the stitches are filled shapes, and the क is
// the font's outline at 100 units, placed by its transform. The mark has
// three cuts by size, and every lockup draws it at 32 to 44px, so the lockup
// holds only the cut for 24 to 47px (the canvas's mark-small.svg): 20
// stitches 5 units wide in the 120-unit disc, round a slightly larger क than
// the full cut's. The lockup is one link home named "artisankatha, home", at
// least 44px square with the mark at its start: below 768px the mark alone,
// in the header, the menu and the footer, since a phone's header has room
// for nothing more; from 768px the mark, then "artisankatha" in text-h3 at
// 700, lowercase as written. The mark is hidden from assistive technology,
// since the link's name says it all. The mark is 32px in the phone header
// and 40px from 768px, 10px from the wordmark (ADR-259); the footer's is
// 40px on a phone and 44px from 768px, 12px from the wordmark; the menu's is
// 32px at every width, 8px from it. Where enlarged text leaves the lockup's
// place too narrow for one line, the wordmark wraps under the mark
// (ADR-182).
const STITCHES =
  "M113.5 60A53.5 53.5 0 0 1 112.669 69.392L107.747 68.515A48.5 48.5 0 0 0 108.5 60ZM110.882 76.532A53.5 53.5 0 0 1 107.189 85.208L102.779 82.852A48.5 48.5 0 0 0 106.126 74.987ZM103.282 91.447A53.5 53.5 0 0 1 97.09 98.557L93.623 94.953A48.5 48.5 0 0 0 99.237 88.508ZM91.447 103.282A53.5 53.5 0 0 1 83.36 108.131L81.176 103.633A48.5 48.5 0 0 0 88.508 99.237ZM76.532 110.882A53.5 53.5 0 0 1 67.343 112.994L66.657 108.041A48.5 48.5 0 0 0 74.987 106.126ZM60 113.5A53.5 53.5 0 0 1 50.608 112.669L51.485 107.747A48.5 48.5 0 0 0 60 108.5ZM43.468 110.882A53.5 53.5 0 0 1 34.792 107.189L37.148 102.779A48.5 48.5 0 0 0 45.013 106.126ZM28.553 103.282A53.5 53.5 0 0 1 21.443 97.09L25.047 93.623A48.5 48.5 0 0 0 31.492 99.237ZM16.718 91.447A53.5 53.5 0 0 1 11.869 83.36L16.367 81.176A48.5 48.5 0 0 0 20.763 88.508ZM9.118 76.532A53.5 53.5 0 0 1 7.006 67.343L11.959 66.657A48.5 48.5 0 0 0 13.874 74.987ZM6.5 60A53.5 53.5 0 0 1 7.331 50.608L12.253 51.485A48.5 48.5 0 0 0 11.5 60ZM9.118 43.468A53.5 53.5 0 0 1 12.811 34.792L17.221 37.148A48.5 48.5 0 0 0 13.874 45.013ZM16.718 28.553A53.5 53.5 0 0 1 22.91 21.443L26.377 25.047A48.5 48.5 0 0 0 20.763 31.492ZM28.553 16.718A53.5 53.5 0 0 1 36.64 11.869L38.824 16.367A48.5 48.5 0 0 0 31.492 20.763ZM43.468 9.118A53.5 53.5 0 0 1 52.657 7.006L53.343 11.959A48.5 48.5 0 0 0 45.013 13.874ZM60 6.5A53.5 53.5 0 0 1 69.392 7.331L68.515 12.253A48.5 48.5 0 0 0 60 11.5ZM76.532 9.118A53.5 53.5 0 0 1 85.208 12.811L82.852 17.221A48.5 48.5 0 0 0 74.987 13.874ZM91.447 16.718A53.5 53.5 0 0 1 98.557 22.91L94.953 26.377A48.5 48.5 0 0 0 88.508 20.763ZM103.282 28.553A53.5 53.5 0 0 1 108.131 36.64L103.633 38.824A48.5 48.5 0 0 0 99.237 31.492ZM110.882 43.468A53.5 53.5 0 0 1 112.994 52.657L108.041 53.343A48.5 48.5 0 0 0 106.126 45.013Z"
const KA =
  "M37.5-52.3L-2.7-52.3L-2.7-61.9L86.1-61.9L86.1-52.3L50-52.3L50-41.1Q55.8-46.2 64.2-45.9L64.2-45.9Q67-45.8 73.15-39.4Q79.3-33 82.5-28.3L82.5-28.3Q85.9-23.1 80.35-16.05Q74.8-9 66.3-6.1L66.3-6.1L56.9-14.7Q67.7-18.5 71-23.3L71-23.3Q73.3-26.6 73.45-29.5Q73.6-32.4 71.95-33.85Q70.3-35.3 67.5-35.7Q64.7-36.1 61.1-34.4L61.1-34.4Q52.6-30.5 50-22.5L50-22.5L50 5.6L37.5 0L37.5-14Q31.5-7 25.3-7L25.3-7Q13.4-7 3.5-26.2L3.5-26.2Q1.4-30.2 6.05-35.8Q10.7-41.4 17.3-44.6Q23.9-47.8 26.8-45.9L26.8-45.9Q31.8-42.2 37.5-38.6L37.5-38.6L37.5-52.3ZM13.2-20L13.2-20Q14.3-18.7 16.6-17.9Q18.9-17.1 22.2-17.05Q25.5-17 29.65-19.5Q33.8-22 37.5-27L37.5-27L37.5-33.3Q29.9-37.1 23.7-35Q17.5-32.9 14.05-27.8Q10.6-22.7 13.2-20Z"

// The mark's size and its gap to the wordmark, by where the lockup sits.
const PLACES = {
  header: { mark: "size-8 md:size-10", gap: "md:gap-2.5" },
  footer: { mark: "size-10 md:size-11", gap: "md:gap-3" },
  menu: { mark: "size-8", gap: "gap-2" },
} as const

function Mark({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <circle cx="60" cy="60" r="60" className="fill-haldi" />
      <path d={STITCHES} className="fill-kajal" />
      <path d={KA} transform="translate(28.07,81.56) scale(0.7658)" className="fill-kajal" />
    </svg>
  )
}

export function Lockup({ place }: { place: keyof typeof PLACES }) {
  return (
    <Link
      href="/"
      aria-label="artisankatha, home"
      className={`inline-flex min-h-11 min-w-[min(2.75rem,20vw)] flex-wrap items-center text-h3 font-bold text-kajal no-underline hover:underline ${PLACES[place].gap}`}
    >
      <Mark className={PLACES[place].mark} />
      <span className="hidden md:inline">artisankatha</span>
    </Link>
  )
}
