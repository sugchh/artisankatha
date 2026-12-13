// A fact tag (DESIGN.md, "Filter pills and fact tags"): a fact about a piece on a bag line, at least
// 28 px tall, 12 px inline padding, the 8 px corner, Small at 500, no icon. Made to order is cotton
// in a 1.5 px jute edge with dust words ("Made to order, 21 to 28 days"). Filters are pills; facts
// are tags. The craft and place's khadi tag joins it with slice 41.
export function FactTag({ children }: { children: string }) {
  return (
    <span className="inline-flex min-h-7 items-center rounded-sm border px-3 text-small font-medium border-jute bg-cotton text-dust">
      {children}
    </span>
  )
}
