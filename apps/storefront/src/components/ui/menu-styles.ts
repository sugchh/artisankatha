// The look of a list of sort orders (DESIGN.md, Sort): a cotton list 240 px wide inside a jute
// edge at the 12 px radius, its rows 2 px apart and 4 px inside. Each row is 44 px tall at the
// 8 px radius, 12 px in, in Body kajal. A caller adds how its rows show the chosen sort order and
// the one under the pointer. Two plain strings, so the server's list takes them today and the
// sort menu takes the same ones when it comes.
export const menuListStyles =
  "flex w-60 flex-col gap-0.5 rounded-thumb border border-jute bg-cotton p-1"

export const menuRowStyles = "flex min-h-11 items-center gap-3 rounded-sm px-3 text-body text-kajal"
