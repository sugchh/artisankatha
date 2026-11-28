// No "use client": only app/error.tsx imports this, and that file's "use client" already brings
// it to the browser. A server page that imported it would fail the build on its useEffect.

import Link from "next/link"
import { useEffect } from "react"

// The page's one haldi button, and the quiet one beside it: 52 px tall, across a phone's column.
const BUTTON =
  "inline-flex min-h-13 w-full items-center justify-center rounded-pill border border-transparent bg-haldi px-8 py-2 font-bold text-kajal hover:bg-haldi-press active:bg-haldi-press md:w-auto"
const OUTLINE_BUTTON =
  "inline-flex min-h-13 w-full items-center justify-center rounded-pill border border-kajal px-8 py-2 font-bold text-kajal no-underline hover:bg-khadi active:bg-khadi md:w-auto"

/**
 * What a page shows when it couldn't load (05 §8.17): what happened in plain words, that it was
 * nothing the shopper did, then "Try again" and the way home. The page's one centred stack.
 */
export function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  // Next.js gives an error from the server a digest and no message. The digest is in the
  // server's log too, so it is the one thing logged here.
  const digest = error instanceof Error && "digest" in error ? error.digest : undefined
  useEffect(() => {
    console.error("storefront_render_error", { digest })
  }, [digest])

  return (
    <div className="mx-auto flex max-w-measure flex-col items-center py-12 text-center">
      <h1 className="text-h1">Something went wrong on our side</h1>
      <p className="mt-4 text-lead">
        This page didn&apos;t load, and it&apos;s nothing you did. Please try again in a moment.
      </p>
      <div className="mt-8 flex w-full flex-col gap-3 md:w-auto md:flex-row">
        <button type="button" className={BUTTON} onClick={retry}>
          Try again
        </button>
        <Link href="/" className={OUTLINE_BUTTON}>
          Go to the home page
        </Link>
      </div>
    </div>
  )
}
