import { Suspense, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { prerender } from "react-dom/static"

import { PageLoader } from "./page-loader"

/** The loader alone, as its page draws it. */
export const LOADER = renderToStaticMarkup(<PageLoader />)

/** What a shopper sees of a page before its reads answer, inside its folder's loading.tsx. */
export const whileItWaits = (page: ReactNode) =>
  renderToStaticMarkup(<Suspense fallback={<PageLoader />}>{page}</Suspense>)

/** A page whole, once its reads have answered, without the marks React leaves between two texts. */
export async function onceReady(page: ReactNode): Promise<string> {
  const { prelude } = await prerender(page)
  return (await new Response(prelude).text()).replaceAll("<!-- -->", "")
}
