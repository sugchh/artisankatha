// "Skip to content" is the first focusable element on every page: hidden until it has focus, then
// a kajal block with cotton words at the page's top left, its focus line cotton. It leads to the
// main landmark, past the header's links.
export function SkipLink() {
  return (
    <a
      href="#content"
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-sm focus:bg-kajal focus:px-4 focus:py-2 focus:text-body focus:text-cotton focus:outline-cotton"
    >
      Skip to content
    </a>
  )
}
