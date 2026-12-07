"use client"

import { MinusIcon, PlusIcon, ShoppingBagIcon } from "lucide-react"
import Link from "next/link"
import { useId, useRef, useState } from "react"

import { ActionFailure } from "@/components/feedback/action-failure"
import { rowButton, stepButton, stepperFrame } from "@/components/ui/button-variants"
import { Spinner } from "@/components/ui/spinner"
import { failedPress, useAnswerOfThisVisit, useGuardedActionState } from "@/lib/action-state"
import { addToBag, type AddToBagState } from "@/lib/actions/bag"
import type { QuantityChoice } from "@/lib/bag"

const ADD_BUTTON = rowButton()
const VIEW_BAG = rowButton("outline")

const loadDrawer = () => import("@/components/commerce/bag-drawer")

/**
 * Gives the focus to the View bag link as it takes the place of the button just pressed. The focus
 * fell to the page with that button, unless the shopper moved it while the stall answered.
 */
const takeFocus = (link: HTMLAnchorElement | null) => {
  if (document.activeElement === null || document.activeElement === document.body) link?.focus()
}

/**
 * The buy row of a piece's page: a form that posts the piece and the variant its page shows, then
 * the words of the drawer that confirms the add. While the action runs the button says Adding, and
 * a second press sends nothing. Once the bag holds all the stall can sell, the server draws an
 * outline View bag link in the button's place (ADR 0076). A refusal shows under the button, in a
 * status region that is there before any answer.
 *
 * Each add opens the bag drawer (ADR 0079), and nothing under the button repeats what it says. The
 * drawer's module, with Base UI behind it, isn't in the page's first load: it is fetched when a
 * shopper points at the button, focuses it or presses it, and drawn closed until an add answers.
 * A fetch that fails leaves the page as it is, so the add's own answer still shows. The drawer
 * opens for each add and stays closed once the shopper closes it, until the next. As it closes, the
 * focus goes back to the row's control as the add redrew it: Add to bag, or View bag.
 *
 * A piece that can go in more than once takes a quantity first (ADR 0078): minus and plus in the
 * stepper's pill, with the quantity between them, which the form posts. It stops at one and at
 * what the server says can still go in. A stopped button stays in the tab order, its sign in dust,
 * tied to the reason it stops: the quantity for minus, the words beside the pill for plus. Both
 * stop while an add is on its way, and the quantity starts at one again after each add. With scripts off the pill isn't shown, and the row
 * adds one, as for a piece that goes in once.
 */
export function AddToBag({
  handle,
  variantId,
  holdsAll,
  choice,
}: {
  handle: string
  variantId: string
  /** Whether the bag holds every piece of the variant that the stall can sell now. */
  holdsAll: boolean
  /** The quantity a piece that can go in more than once offers, or null. */
  choice: QuantityChoice | null
}) {
  const [answer, formAction, pending] = useGuardedActionState(addToBag, null, failedPress)
  // A return to the page by Back starts without the drawer it opened or the refusal it showed.
  const state = useAnswerOfThisVisit(answer)
  const failure = state && !state.ok ? state : null
  const added = state?.ok ? state : null
  // The add whose drawer the shopper closed. A later add is a new answer, and opens it again.
  const [closed, setClosed] = useState<AddToBagState>(null)
  const [drawer, setDrawer] = useState<Awaited<ReturnType<typeof loadDrawer>>>()
  const fetchDrawer = () => void loadDrawer().then(setDrawer, () => undefined)
  const row = useRef<HTMLDivElement>(null)
  // The quantity stepped to since the action last answered. Each answer starts it at one again.
  const [stepped, setStepped] = useState<{ since: AddToBagState; quantity: number } | null>(null)
  const id = useId()

  const max = choice?.max ?? 1
  // The server may lower the stop as the bag fills, so the quantity never shows more than it.
  const quantity = Math.min(stepped?.since === answer ? stepped.quantity : 1, max)
  const atMost = quantity >= max
  const stepBy = (change: 1 | -1) => {
    const next = quantity + change
    if (!pending && next >= 1 && next <= max) setStepped({ since: answer, quantity: next })
  }

  return (
    <div ref={row} className="mt-6 max-w-measure">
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
            else fetchDrawer()
          }}
        >
          <input type="hidden" name="handle" value={handle} />
          <input type="hidden" name="variant" value={variantId} />
          {choice ? (
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 [@media(scripting:none)]:hidden">
              <div role="group" aria-label="Quantity" className={stepperFrame}>
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  aria-disabled={pending || quantity <= 1 || undefined}
                  aria-describedby={quantity <= 1 ? `${id}-quantity` : undefined}
                  onClick={() => stepBy(-1)}
                  className={stepButton}
                >
                  <MinusIcon size={16} aria-hidden="true" focusable="false" />
                </button>
                <span
                  id={`${id}-quantity`}
                  role="status"
                  aria-atomic="true"
                  className="w-8 text-center text-body font-bold text-kajal tabular-nums"
                >
                  <span className="sr-only">Quantity </span>
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  aria-disabled={pending || atMost || undefined}
                  aria-describedby={atMost ? `${id}-note` : undefined}
                  onClick={() => stepBy(1)}
                  className={stepButton}
                >
                  <PlusIcon size={16} aria-hidden="true" focusable="false" />
                </button>
              </div>
              {atMost ? (
                <p id={`${id}-note`} className="text-small font-medium text-kajal">
                  {choice.limit}
                </p>
              ) : choice.note ? (
                <p id={`${id}-note`} className="text-small text-dust">
                  {choice.note}
                </p>
              ) : null}
              <input type="hidden" name="quantity" value={quantity} />
            </div>
          ) : null}
          <button
            type="submit"
            aria-busy={pending || undefined}
            onPointerEnter={fetchDrawer}
            onFocus={fetchDrawer}
            className={ADD_BUTTON}
          >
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
      {drawer ? (
        <drawer.BagDrawer
          view={added?.drawer ?? null}
          open={added !== null && added !== closed}
          onOpenChange={(open) => {
            if (!open) setClosed(added)
          }}
          returnFocus={() =>
            row.current?.querySelector<HTMLElement>("a, button[type=submit]") ?? null
          }
        />
      ) : null}
    </div>
  )
}
