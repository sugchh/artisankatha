// A pill of the listing's toolbar (DESIGN.md, Sort and Filters): Sort, and Filters beside it, so
// the two match. An outline pill at least 44 px tall and 20 px in, with a 1.5 px edge on cotton,
// its words in Body kajal, and khadi under the pointer. Each caller adds its edge's colour.
// - `w-full md:w-auto`: on a phone a pill fills its place in the toolbar's row: half the row
//   beside the other pill, or the whole row on its own (ADR 0062). Alone, Sort's place is as wide
//   as its words, so the pill is too. From 768 px a pill is as wide as its words.
// - `max-w-full flex-wrap`: a pill is never wider than its row. Its words wrap only when the pill
//   alone would be wider than the row, with the text enlarged, and then the pill grows taller.
// - `list-none` and the `-webkit-details-marker` rule take away the triangle a browser draws
//   before a summary: the pill draws a chevron of its own.
export const toolbarPillStyles =
  "inline-flex min-h-11 w-full max-w-full cursor-pointer list-none flex-wrap items-center justify-center gap-2 rounded-pill border bg-cotton px-5 py-2 text-body text-kajal transition-[color,background-color,border-color] select-none hover:bg-khadi md:w-auto [&::-webkit-details-marker]:hidden"
