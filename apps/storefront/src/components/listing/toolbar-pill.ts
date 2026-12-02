// A pill of the listing's toolbar (DESIGN.md, Sort): Sort today, and Filters beside it when the
// filters come, so the two match. An outline pill at least 44 px tall and 20 px in, with a 1.5 px
// edge on cotton, its words in Body kajal, and khadi under the pointer. Each caller adds its edge's
// colour.
// - `max-w-full flex-wrap`: a pill is never wider than its row. With the text enlarged its words
//   go onto a second line, and the pill grows taller.
// - `list-none` and the `-webkit-details-marker` rule take away the triangle a browser draws
//   before a summary: the pill draws a chevron of its own.
export const toolbarPillStyles =
  "inline-flex min-h-11 max-w-full cursor-pointer list-none flex-wrap items-center justify-center gap-2 rounded-pill border bg-cotton px-5 py-2 text-body text-kajal transition-[color,background-color,border-color] select-none hover:bg-khadi [&::-webkit-details-marker]:hidden"
