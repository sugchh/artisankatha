// No "use client": only app/error.tsx imports this, and that file's "use client" already brings
// it to the browser. A server page that imported it would fail the build on its useEffect.

import { SUPPORT_HOURS_LINE } from "@artisankatha/shared"
import { InfoIcon } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

import { HELP_AND_CONTACT } from "@/components/layout/navigation"
import { buttonVariants } from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"

// The page's one haldi button, and the outline one beside it: large, across a phone's column.
const WIDE = "w-full md:w-auto"

/**
 * What a page shows when it couldn't load (05 §8.17): what happened in plain words, that it was
 * nothing the shopper did, then "Try again" and the way home. An information notice asks "Were you
 * paying?" and points to the email that follows a payment, before anyone pays twice: on a laptop as on a
 * phone, since the store can stop answering in the middle of either's payment (ADR 0204). Then when
 * someone answers, with Help. The page's one centred stack. Its marker takes the announcement bar off the
 * page (lib/layout.ts).
 */
export function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  // Next.js gives an error from the server a digest and no message. The digest is in the
  // server's log too, so it is the one thing logged here.
  const digest = error instanceof Error && "digest" in error ? error.digest : undefined
  useEffect(() => {
    console.error("storefront_render_error", { digest })
  }, [digest])

  return (
    <div
      data-route-error
      className="mx-auto flex max-w-measure flex-col items-center py-12 text-center"
    >
      <h1 className="text-h1">Something went wrong on our side</h1>
      <p className="mt-4 text-lead">
        This page didn&apos;t load, and it&apos;s nothing you did. Please try again in a moment.
      </p>
      <div className="mt-8 flex w-full flex-col gap-3 md:w-auto md:flex-row">
        <button
          type="button"
          className={`${buttonVariants({ size: "lg" })} ${WIDE}`}
          onClick={retry}
        >
          Try again
        </button>
        <Link href="/" className={`${buttonVariants({ variant: "outline", size: "lg" })} ${WIDE}`}>
          Go to the home page
        </Link>
      </div>
      <div className="mt-8 w-full text-left">
        <Notice kind="info">
          <InfoIcon size={20} aria-hidden="true" focusable="false" />
          <p>
            <span className="font-bold">Were you paying?</span> Check your email before you pay
            again. If your payment reached us, we&apos;ll email you about it.
          </p>
        </Notice>
      </div>
      <p className="mt-8">{SUPPORT_HOURS_LINE}</p>
      <Link href={HELP_AND_CONTACT.href} className={buttonVariants({ variant: "link" })}>
        {HELP_AND_CONTACT.label}
      </Link>
    </div>
  )
}
