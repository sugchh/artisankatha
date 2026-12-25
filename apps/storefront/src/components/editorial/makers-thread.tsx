// The maker's thread (DESIGN.md; ADR 0169): the one line that joins a showcase's words to its
// photographs and runs behind them, drawn as its craft is made. Kantha's is a running stitch from a
// knot to a needle, and dokra's the wax wire wound round a model before it is cast, from its loops
// to a coil. Any other craft has the stitch of the store's own mark, from a knot to a knot, until a
// line of its own is drawn here.
//
// Each line is drawn three times, since the photographs stand differently on a phone, on a tablet
// and beside the words. A drawing is in the px of its scene, the box showcase.tsx places the
// photographs in, so both grow together. Only the line's own width and its stitches keep their size.

const SCENES = [
  { key: "phone", box: "0 0 350 376", shown: "sm:hidden" },
  { key: "tablet", box: "0 0 704 264", shown: "max-sm:hidden lg:hidden" },
  { key: "laptop", box: "0 0 1312 500", shown: "max-lg:hidden" },
] as const
type Scene = (typeof SCENES)[number]["key"]

/** The stitched line: its way, from `start` to `end`, and where the needle lies with its eye there. */
const STITCHED: Record<Scene, { way: string; start: Point; end: Point; needle: string }> = {
  phone: {
    way: "M6 12C50-6 100 32 150 14 190 0 210 22 240 32L320 52C359 74 361 140 353 176 345 206 320 222 290 252L230 322C210 344 186 348 156 349",
    start: [6, 12],
    end: [156, 349],
    needle: "translate(64 354)rotate(-3)scale(.8)",
  },
  tablet: {
    way: "M6 14C60-8 130 34 204 14L340 30C372 44 392 56 420 40 462 14 482 0 500 14 516 28 492 50 476 36 462 20 500 0 540 22 560 34 570 50 600 70L690 96C716 106 722 150 716 186 711 214 698 227 672 230",
    start: [6, 14],
    end: [672, 230],
    needle: "translate(580 240)rotate(-6)scale(.8)",
  },
  laptop: {
    way: "M6 480C136 446 266 520 406 480 516 448 546 400 636 360L796 260C856 222 896 200 976 150L1056 110C1086 88 1100 30 1148 20 1198 10 1212 72 1174 76 1136 79 1140 22 1198 14 1276 4 1344 50 1348 170 1352 290 1350 380 1306 422 1266 458 1226 460 1187 464",
    start: [6, 480],
    end: [1187, 464],
    needle: "translate(1072 480)rotate(-8)",
  },
}
type Point = readonly [x: number, y: number]

/** One loop of the wound wire, 24 px along: over itself and on. */
const LOOP = "c16 0 22-18 12-18s-4 18 12 18"
/** The coil a phone's and a tablet's wire ends in, wound inwards from its right side. */
const SMALL_COIL =
  "a29.9 29.9 0 0 1-59.7 0 25.5 25.5 0 0 1 51.1 0 21.2 21.2 0 0 1-42.5 0 17 17 0 0 1 33.9 0 12.6 12.6 0 0 1-25.3 0 8.3 8.3 0 0 1 16.7 0"
const COIL =
  "a53.1 53.1 0 0 1-106.3 0 47.4 47.4 0 0 1 94.8 0 41.6 41.6 0 0 1-83.3 0 35.9 35.9 0 0 1 71.8 0 30.1 30.1 0 0 1-60.3 0 24.4 24.4 0 0 1 48.8 0 18.6 18.6 0 0 1-37.3 0 12.9 12.9 0 0 1 25.8 0"

const WOUND: Record<Scene, string> = {
  phone: `M4 20${LOOP.repeat(6)}C182 20 198 14 240 32L320 52C359 74 361 140 353 176 345 206 320 222 290 252L230 322C206 340 162 312 162 342${SMALL_COIL}`,
  tablet: `M4 24${LOOP.repeat(7)}C196 24 206 16 230 18L340 30C372 44 400 52 430 36 480 8 530 8 560 34 572 46 580 56 600 70L690 96C716 106 722 140 716 166 710 194 668 192 668 224${SMALL_COIL}`,
  laptop: `M2 486${LOOP.repeat(11)}C316 486 360 496 416 480 516 448 546 400 636 360L796 260C856 222 896 200 976 150L1056 110C1086 88 1106 36 1166 26 1266 10 1344 50 1348 170 1351 260 1350 300 1336 332 1320 372 1254 384 1254 442${COIL}`,
}

const NEEDLE = "M0 0C45-2.6 90-3.6 118-4.2Q128-4 128 0 128 4 118 4.2C90 3.6 45 2.6 0 0Z"

/** The line of one craft, or the mark's own stitch for a craft with none, or for no one craft. */
export function MakersThread({ craft }: { craft: string | null }) {
  return SCENES.map(({ key, box, shown }) => (
    <svg
      key={key}
      viewBox={box}
      aria-hidden="true"
      focusable="false"
      className={`absolute inset-0 size-full overflow-visible fill-none stroke-neem stroke-3 lg:stroke-[3.5] ${shown}`}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {craft === "dokra" ? (
        <path d={WOUND[key]} vectorEffect="non-scaling-stroke" />
      ) : (
        <Stitched scene={key} needle={craft === "kantha"} />
      )}
    </svg>
  ))
}

function Stitched({ scene, needle }: { scene: Scene; needle: boolean }) {
  const line = STITCHED[scene]
  const knots = needle ? [line.start] : [line.start, line.end]
  return (
    <>
      <path
        d={line.way}
        vectorEffect="non-scaling-stroke"
        className="[stroke-dasharray:12_8] lg:[stroke-dasharray:15_10]"
      />
      {knots.map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="6" className="fill-neem stroke-none" />
      ))}
      {needle ? (
        <g transform={line.needle} className="stroke-none">
          <path d={NEEDLE} className="fill-kajal" />
          <ellipse cx="116" rx="6.5" ry="1.7" className="fill-cotton" />
        </g>
      ) : null}
    </>
  )
}
