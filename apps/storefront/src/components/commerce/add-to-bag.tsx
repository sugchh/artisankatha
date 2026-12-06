"use client"

import { ShoppingBagIcon } from "lucide-react"
import Link from "next/link"

import { ActionFailure } from "@/components/feedback/action-failure"
import { rowButton } from "@/components/ui/button-variants"
import { Spinner } from "@/components/ui/spinner"
import { failedPress, useAnswerOfThisVisit, useGuardedActionState } from "@/lib/action-state"
import { addToBag } from "@/lib/actions/bag"

const ADD_BUTTON = rowButton()
const VIEW_BAG = rowButton("outline")

/**
 * Gives the focus to the View bag link as it takes the place of the button just pressed. The focus
 * fell to the page with that button, unless the shopper moved it while the stall answered.
 */
const takeFocus = (link: HTMLAnchorElement | null) => {
  if (document.activeElement === null || document.activeElement === document.body) link?.focus()
}

/**
 * The buy row of a piece's page: a form that posts the piece and the variant its page shows, then
 * what the bag holds. While the action runs the button says Adding, and a second press sends
 * nothing. Once the bag holds all the stall can sell, the server draws an outline View bag link in
 * the button's place (ADR 0076). A refusal shows under the button, in a status region that is
 * there before any answer.
 */
export function AddToBag({
  handle,
  variantId,
  inBag,
  holdsAll,
}: {
  handle: string
  variantId: string
  /** How many of the piece the bag holds, as the server read it. */
  inBag: number
  /** Whether the bag holds every piece of the variant that the stall can sell now. */
  holdsAll: boolean
}) {
  const [answer, formAction, pending] = useGuardedActionState(addToBag, null, failedPress)
  // A return to the page by Back starts without the refusal it showed.
  const state = useAnswerOfThisVisit(answer)
  const failure = state && !state.ok ? state : null

  return (
    <div className="mt-6 max-w-measure">
      {holdsAll ? (
        // When a press of this visit brought the link, the focus moves to it from the button that
        // is gone. A page that opens with the link takes no focus.
        <Link href="/bag" ref={state ? takeFocus : undefined} className={VIEW_BAG}>
          View bag
        </Link>
      ) : (
        <form
          action={formAction}
          onSubmit={(event) => {
            // React would queue a second press and send it after the first.
            if (pending) event.preventDefault()
          }}
        >
          <input type="hidden" name="handle" value={handle} />
          <input type="hidden" name="variant" value={variantId} />
          <button type="submit" aria-busy={pending || undefined} className={ADD_BUTTON}>
            {pending ? (
              <Spinner />
            ) : (
              <ShoppingBagIcon size={20} aria-hidden="true" focusable="false" />
            )}
            {pending ? "Adding" : "Add to bag"}
          </button>
        </form>
      )}
      <div role="status" aria-atomic="true" className="mt-3 empty:mt-0">
        {failure ? <ActionFailure failure={failure} /> : null}
      </div>
      <p role="status" className="mt-3 min-h-lh font-medium">
        {inBag > 0 ? `${inBag} in your bag` : null}
      </p>
    </div>
  )
}
