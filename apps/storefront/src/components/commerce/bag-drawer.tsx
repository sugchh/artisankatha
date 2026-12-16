import { CheckIcon, TruckIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState, type RefObject } from "react"

import { CheckoutLink } from "@/components/commerce/checkout-link"
import { PauseNotice } from "@/components/feedback/pause-notice"
import { Photograph } from "@/components/piece/photograph"
import { buttonVariants, rowButton } from "@/components/ui/button-variants"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import type { DrawerView } from "@/lib/bag"
import { closeOnLink } from "@/lib/close-on-link"
import { useMediaQuery, WIDE } from "@/lib/media-query"

// The bag drawer (ADR 0079), as in the old store: it opens after each add and confirms it, and
// nothing in it changes the bag. From 768 px it is a drawer from the right, and below it a sheet
// from the foot with its grabber, both over the scrim. The width is read as it mounts and followed
// while it is open, so a phone turned on its side gets the drawer. Both say "Added to your bag"
// beside a neem check, show the line just added, the bag's subtotal with its count and its two
// notes, on free delivery and on cash on delivery, then Checkout, View bag and Keep browsing, which
// closes it. While ordering is paused Checkout is turned off, with the pause notice over it as its
// reason (ADR 0126). The drawer sets the line in a khadi panel, the free-delivery note in a band,
// haldi-soft while it says what is left and neem-soft once delivery is free, and the actions one
// under another, with "Change quantities on the bag page." at its foot. The sheet sets the line as
// a row, one dust line of both notes under the subtotal, and View bag beside Checkout. The drawer
// or the sheet is the one scroll container, so on a short screen or with enlarged text Keep
// browsing stays in reach. The heading takes the focus as it opens, and the buy row's control takes
// it back as it closes. Once it has opened, one polite status region says the whole phrase, after
// the dialog's own name. The buy row fetches this module on demand, so it runs in the browser
// without a directive of its own, and every word in it arrives written from the add's answer.

// Keep browsing closes the drawer: a button in a link's look, centred under the actions, as tall
// as every action in the drawer.
const KEEP_BROWSING = `${buttonVariants({ variant: "link", size: "lg" })} self-center`

// The page under the drawer shows a pause too, so the drawer's notice has an id of its own.
const PAUSE_ID = "drawer-pause-notice"

/** Why the drawer's Checkout waits: the ids of the words that say so. */
const waitingFor = (view: DrawerView) => (view.pauseNotice ? [PAUSE_ID] : [])

type Parts = Readonly<{
  view: DrawerView
  heading: RefObject<HTMLHeadingElement | null>
  checkoutHref: string
}>

export function BagDrawer({
  view,
  checkoutHref,
  open,
  onOpenChange,
  returnFocus,
}: {
  /** The words of the last add, or null before the first. */
  view: DrawerView | null
  /** The add's Checkout: the checkout, or Sign in returning to it (ADR 0092). */
  checkoutHref: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The control that takes the focus back as the drawer closes, as the add redrew it. */
  returnFocus: () => HTMLElement | null
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  // Whether the drawer has finished opening, so the status region speaks after the dialog's name.
  const [opened, setOpened] = useState(false)
  // This module is drawn in the browser alone, so the window is there to ask.
  const wide = useMediaQuery(WIDE) ?? true
  // A turn across 768 px while it is open swaps the drawer's parts for the sheet's: the focus goes
  // to the new heading rather than to the page.
  const side = useRef(wide)
  useEffect(() => {
    if (side.current !== wide && open) heading.current?.focus()
    side.current = wide
  }, [wide, open])

  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={setOpened}>
      <SheetContent
        side={wide ? "right" : "bottom"}
        initialFocus={heading}
        finalFocus={returnFocus}
        // View bag and Checkout close it as they navigate.
        onClick={closeOnLink(onOpenChange)}
        className={
          wide
            ? "gap-6 overflow-y-auto overscroll-contain p-8"
            : "gap-4 overflow-y-auto overscroll-contain px-5 pb-[max(2rem,env(safe-area-inset-bottom))]"
        }
      >
        {view && wide ? (
          <DrawerParts view={view} heading={heading} checkoutHref={checkoutHref} />
        ) : null}
        {view && !wide ? (
          <SheetParts view={view} heading={heading} checkoutHref={checkoutHref} />
        ) : null}
        <p role="status" aria-atomic="true" className="sr-only">
          {opened && view ? view.announcement : null}
        </p>
      </SheetContent>
    </Sheet>
  )
}

/**
 * From 768 px: the khadi panel, the subtotal and its notes, the actions one under another and the
 * footnote.
 */
function DrawerParts({ view, heading, checkoutHref }: Parts) {
  const { line } = view
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <Added heading={heading} disc="size-7" />
        <SheetClose
          aria-label="Close bag"
          className={buttonVariants({ variant: "ringed", size: "icon" })}
        >
          <XIcon size={20} focusable="false" />
        </SheetClose>
      </div>

      <div className="flex gap-4 rounded-md bg-khadi p-4">
        <Thumbnail src={line.photo} />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-body font-medium text-kajal">{line.title}</p>
          {line.option ? <p className="text-small text-dust">{line.option}</p> : null}
          <p className="text-small text-dust">{line.craftLine}</p>
          <p className="text-small text-dust">{line.quantity}</p>
          <p className="pt-1 text-body font-bold text-kajal tabular-nums">{line.price}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Subtotal view={view} />
        {view.notes?.free ? (
          // A note's 16 px truck on its first line, at a notice's corner, with an edge forced
          // colours paint. Good news is neem, and what is left a heads-up in haldi.
          <p
            className={`flex items-start gap-2 rounded-sm border border-transparent px-4 py-3 text-small font-medium ${
              view.notes.free.met ? "bg-neem-soft text-neem" : "bg-haldi-soft text-kajal"
            }`}
          >
            <TruckIcon
              size={16}
              strokeWidth={2.25}
              className="mt-0.5 shrink-0"
              aria-hidden="true"
              focusable="false"
            />
            {view.notes.free.text}
          </p>
        ) : null}
        {view.notes ? <p className="text-small text-dust">{view.notes.cash}</p> : null}
      </div>

      <div className="flex flex-col gap-3">
        {view.pauseNotice ? <PauseNotice id={PAUSE_ID} notice={view.pauseNotice} /> : null}
        <CheckoutLink href={checkoutHref} className={rowButton()} reasons={waitingFor(view)} />
        <Link href="/bag" className={rowButton("outline")}>
          View bag
        </Link>
        <SheetClose className={KEEP_BROWSING}>Keep browsing</SheetClose>
      </div>

      <p className="mt-auto text-small text-dust">Change quantities on the bag page.</p>
    </>
  )
}

/**
 * Below 768 px: the line as a row, the subtotal over its notes under a jute rule, and View bag
 * beside Checkout.
 */
function SheetParts({ view, heading, checkoutHref }: Parts) {
  const { line } = view
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <Added heading={heading} disc="size-6" />
        <SheetClose
          aria-label="Close bag"
          className={buttonVariants({ variant: "plain", size: "icon" })}
        >
          <XIcon size={20} focusable="false" />
        </SheetClose>
      </div>

      <div className="flex items-center gap-4">
        <Thumbnail src={line.photo} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-body font-medium text-kajal">{line.title}</p>
          {line.option ? <p className="text-small text-dust">{line.option}</p> : null}
          <p className="text-small text-dust">{line.craftLine}</p>
          <p className="text-small text-dust">{line.quantity}</p>
        </div>
        <p className="shrink-0 text-body font-bold text-kajal tabular-nums">{line.price}</p>
      </div>

      <div className="flex flex-col gap-2 border-t-1 border-jute pt-4">
        <Subtotal view={view} />
        {view.notes ? <p className="text-small text-dust">{view.notes.line}</p> : null}
      </div>

      {view.pauseNotice ? <PauseNotice id={PAUSE_ID} notice={view.pauseNotice} /> : null}
      {/* Each takes the width of its words and shares what is left two to three. Where both don't
          fit on one line, a narrow phone or enlarged text, each takes a row. */}
      <div className="flex flex-wrap gap-3">
        <Link
          href="/bag"
          className={`${buttonVariants({ variant: "outline", size: "lg" })} grow-2`}
        >
          View bag
        </Link>
        <CheckoutLink
          href={checkoutHref}
          className={`${buttonVariants({ size: "lg" })} grow-3`}
          reasons={waitingFor(view)}
        />
      </div>
      <SheetClose className={KEEP_BROWSING}>Keep browsing</SheetClose>
    </>
  )
}

/** The heading the drawer opens on, after a neem disc that holds a cotton check. */
function Added({
  heading,
  disc,
}: {
  heading: RefObject<HTMLHeadingElement | null>
  /** 28 px in the drawer, 24 px in the sheet. */
  disc: "size-7" | "size-6"
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`flex ${disc} shrink-0 items-center justify-center rounded-pill bg-neem text-cotton`}
      >
        <CheckIcon size={16} aria-hidden="true" focusable="false" />
      </span>
      <SheetTitle ref={heading} tabIndex={-1}>
        Added to your bag
      </SheetTitle>
    </div>
  )
}

/** The piece's first photograph at 64 by 80 px. Its name stands beside it, so its alt is empty. */
function Thumbnail({ src }: { src: string | null }) {
  return (
    <div className="w-16 shrink-0">
      <Photograph src={src} width={64} fetch="eager" look="thumbnail" />
    </div>
  )
}

/** The subtotal at the right of its label, or under it at the right when both don't fit. */
function Subtotal({ view }: { view: DrawerView }) {
  return (
    <dl className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-kajal">
      <dt className="text-body">{view.subtotalLabel}</dt>
      <dd className="ml-auto text-lead font-bold tabular-nums">{view.subtotal}</dd>
    </dl>
  )
}
