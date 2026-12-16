"use client"

import { MinusIcon, PlusIcon, ShoppingBagIcon } from "lucide-react"
import Link from "next/link"
import { useId, useRef, useState } from "react"

import { BuyBar } from "@/components/commerce/buy-bar"
import { ActionFailure } from "@/components/feedback/action-failure"
import { PauseNotice } from "@/components/feedback/pause-notice"
import { rowButton, stepButton, stepperFrame } from "@/components/ui/button-variants"
import { Spinner } from "@/components/ui/spinner"
import { failedPress, useAnswerOfThisVisit, useGuardedActionState } from "@/lib/action-state"
import { checkoutPath } from "@/lib/auth-return-path"
import { addToBag, type AddToBagState } from "@/lib/actions/bag"
import type { QuantityChoice } from "@/lib/bag"
import type { TonedLine } from "@/lib/product"

const ADD_BUTTON = rowButton()
const VIEW_BAG = rowButton("outline")

const loadDrawer = () => import("@/components/commerce/bag-drawer")

/** A toned line's words: in ink, or muted. */
const TONE = { ink: "text-kajal", muted: "text-dust" } as const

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
 *
 * Below 768 px the phone's buy bar holds the same action at the foot of the screen (ADR 0080):
 * "Add to bag" with the price, inside the row's form, so it posts the same quantity, or View bag.
 * While an add is on its way both buttons say Adding. When the bar sent the add, the bar's control
 * takes the focus back as the drawer closes.
 */
export function AddToBag({
  handle,
  variantId,
  price,
  holdsAll,
  choice,
  barLine,
  terms,
  oneAtATime,
  pauseNotice,
}: {
  handle: string
  variantId: string
  /** The piece's price as its page writes it, which the bar's button names. */
  price: string
  /** Whether the bag holds every piece of the variant that the stall can sell now. */
  holdsAll: boolean
  /** The quantity a piece that can go in more than once offers, or null. */
  choice: QuantityChoice | null
  /**
   * The line 12 px over the bar's Add to bag: a made-to-order piece's terms in ink, or the chosen
   * option, muted, so what goes in is named a screen or two below the picker (ADR 0114).
   */
  barLine: TonedLine | null
  /**
   * The service line under the row's button: a made-to-order piece's terms in ink, or its cash and
   * returns, muted. It comes before the bar in the page, so a page's first copy of the terms is
   * the one shown at every width.
   */
  terms: TonedLine
  /** A made-to-order piece goes in one at a time: the row states "Quantity 1" and offers no choice. */
  oneAtATime: boolean
  /** Ordering is paused: the row still adds, and says so under its terms (ADR 0126). */
  pauseNotice: string | null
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
  // Either button fetches it as a shopper reaches for it.
  const reachFor = { onPointerEnter: fetchDrawer, onFocus: fetchDrawer }
  const row = useRef<HTMLDivElement>(null)
  // The button that sent the last add, the row's or the bar's, takes the focus back: as the drawer
  // closes, or as View bag takes its place.
  const [sentFrom, setSentFrom] = useState<"row" | "bar">("row")
  const focusTo = state ? sentFrom : null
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
  // The bar's control if the bar sent the add and is shown at this width, or else the row's. A bar
  // hidden from 768 px, as on a phone turned on its side while the drawer is open, has no boxes.
  const returnFocus = () => {
    if (sentFrom === "bar") {
      const bar = row.current?.querySelector<HTMLElement>("[data-buy-bar] :is(a, button)")
      if (bar && bar.getClientRects().length > 0) return bar
    }
    return row.current?.querySelector<HTMLElement>("a, button[type=submit]") ?? null
  }

  const termsLine = (
    <>
      <p className={`mt-3 text-small ${TONE[terms.tone]}`}>{terms.text}</p>
      {pauseNotice ? (
        <div className="mt-4">
          <PauseNotice notice={pauseNotice} />
        </div>
      ) : null}
    </>
  )

  return (
    <div ref={row} className="mt-6 max-w-measure">
      {holdsAll ? (
        // When a press of this visit brought the link, the focus moves to it from the button that
        // is gone. A page that opens with the link takes no focus.
        <>
          <Link href="/bag" ref={focusTo === "row" ? takeFocus : undefined} className={VIEW_BAG}>
            View bag
          </Link>
          {termsLine}
          <BuyBar>
            <Link href="/bag" ref={focusTo === "bar" ? takeFocus : undefined} className={VIEW_BAG}>
              View bag
            </Link>
          </BuyBar>
        </>
      ) : (
        <form
          action={formAction}
          onSubmit={(event) => {
            // React would queue a second press and send it after the first.
            if (pending) {
              event.preventDefault()
              return
            }
            fetchDrawer()
            setSentFrom(event.nativeEvent.submitter?.closest("[data-buy-bar]") ? "bar" : "row")
          }}
        >
          <input type="hidden" name="handle" value={handle} />
          <input type="hidden" name="variant" value={variantId} />
          {oneAtATime ? <p className="mb-3 text-small text-dust">Quantity 1</p> : null}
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
            {...reachFor}
            className={ADD_BUTTON}
          >
            {pending ? (
              <Spinner />
            ) : (
              <ShoppingBagIcon size={20} aria-hidden="true" focusable="false" />
            )}
            {pending ? "Adding" : "Add to bag"}
          </button>
          {termsLine}
          <BuyBar kind={barLine ? "piece-line" : "piece"}>
            {barLine ? (
              // One line: its words in full reach a screen reader through the button's description.
              <p id={`${id}-bar-line`} className={`mb-3 truncate text-small ${TONE[barLine.tone]}`}>
                {barLine.text}
              </p>
            ) : null}
            <button
              type="submit"
              aria-busy={pending || undefined}
              aria-describedby={barLine ? `${id}-bar-line` : undefined}
              {...reachFor}
              className={`${ADD_BUTTON} tabular-nums`}
            >
              {pending ? (
                <Spinner />
              ) : (
                <ShoppingBagIcon size={20} aria-hidden="true" focusable="false" />
              )}
              {/* A price longer than the pill breaks inside it, not past its ends. */}
              <span className="min-w-0 wrap-anywhere">
                {pending ? "Adding" : `Add to bag, ${price}`}
              </span>
            </button>
          </BuyBar>
        </form>
      )}
      <div role="status" aria-atomic="true" className="mt-3 empty:mt-0">
        {failure ? <ActionFailure failure={failure} /> : null}
      </div>
      {drawer ? (
        <drawer.BagDrawer
          view={added?.drawer ?? null}
          checkoutHref={added?.checkoutHref ?? checkoutPath(false)}
          open={added !== null && added !== closed}
          onOpenChange={(open) => {
            if (!open) setClosed(added)
          }}
          returnFocus={returnFocus}
        />
      ) : null}
    </div>
  )
}
