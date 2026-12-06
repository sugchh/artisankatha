// shadcn's Spinner, rewired to 05 §7.1 and §5.4: lucide's loader-circle arc
// turning over its own track, the label's colour at 25 % (05 §2.1), so it
// adds no colour. It leads a waiting button's progressive label ("Adding",
// "Placing order"), and the delivery check's "Checking delivery to 700019",
// and the button's [&_svg] rules size it as any icon (20px); it is hidden
// from assistive technology, because the words beside it and the button's
// aria-busy already say what is happening, where the kit's role="status"
// would say it twice. It keeps turning under reduced
// motion, the one loop that does (05 §5.4). It takes no className and no
// merge, so an island renders it (04 E.8).
function Spinner() {
  return (
    <svg
      data-slot="spinner"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="animate-spin"
    >
      <circle cx="12" cy="12" r="9" opacity="0.25" />
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  )
}

export { Spinner }
