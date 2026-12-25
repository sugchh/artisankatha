import { photoName } from "@/lib/slide-track"

// What a dot looks like on each ground (DESIGN.md, Dot pager). Under the gallery, on cotton, the
// photograph shown is a kajal pill and a dot turns dust under a pointer. In the lightbox, on its
// kajal backdrop, the pill is cotton, a dot turns jute, and the focus line is cotton.
//
// The keyboard's focus stops a dot 20 px higher than the page's own room for the buy bar asks, as high
// as it stops a 44 px control: with the text at twice its size the bar grows past that room, and
// would hide a 24 px button whole (ADR 0183).
const BUTTON =
  "group flex size-6 scroll-mb-5 touch-manipulation items-center justify-center rounded-pill"
const TONES = {
  cotton: { button: BUTTON, shown: "bg-kajal", dot: "group-hover:bg-dust" },
  kajal: {
    button: `${BUTTON} focus-visible:outline-cotton`,
    shown: "bg-cotton",
    dot: "group-hover:bg-jute",
  },
} as const

/**
 * A dot for each photograph of a row, centred under it: a 24 px button named by the photograph's
 * place, the one shown marked current. Its drawn dot is its only mark: a 20 by 6 px pill for the
 * photograph shown, a 6 px sutli dot for the others. `className` places the row and hides it from
 * the width where something else takes over.
 */
export function DotPager({
  count,
  shown,
  show,
  tone,
  className,
}: {
  count: number
  shown: number
  show: (index: number) => void
  tone: keyof typeof TONES
  className: string
}) {
  const colours = TONES[tone]
  return (
    <div className={`flex justify-center ${className}`}>
      {Array.from({ length: count }, (_, index) => (
        <button
          key={index}
          type="button"
          aria-label={photoName(index, count)}
          aria-current={index === shown ? "true" : undefined}
          onClick={() => show(index)}
          className={colours.button}
        >
          <span
            aria-hidden="true"
            className={
              index === shown
                ? `h-1.5 w-5 rounded-pill ${colours.shown}`
                : `size-1.5 rounded-pill bg-sutli transition-colors ${colours.dot}`
            }
          />
        </button>
      ))}
    </div>
  )
}
