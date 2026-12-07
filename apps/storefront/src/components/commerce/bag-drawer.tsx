import { ArrowRightIcon, CheckIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react"

import { Photograph } from "@/components/piece/photograph"
import { buttonVariants, rowButton } from "@/components/ui/button-variants"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import type { DrawerView } from "@/lib/bag"
import { useMediaQuery } from "@/lib/media-query"

// The bag drawer (ADR 0079), as in the old store: it opens after each add and confirms it, and
// nothing in it changes the bag. From 768 px it is a drawer from the right, and below it a sheet
// from the foot with its grabber, both over the scrim. The width is read as it mounts and followed
// while it is open, so a phone turned on its side gets the drawer. Both say "Added to your bag"
// beside a neem check, show the line just added and the bag's subtotal with its count, then
// Checkout, View bag and Keep browsing, which closes it. The drawer sets the line in a khadi panel
// and the actions one under another, with "Change quantities on the bag page." at its foot. The
// sheet sets the line as a row, and View bag beside Checkout. The drawer or the sheet is the one
// scroll container, so on a short screen or with enlarged text Keep browsing stays in reach. The
// heading takes the focus as it opens, and the buy row's control takes it back as it closes. Once
// it has opened, one polite status region says the whole phrase, after the dialog's own name. The
// buy row fetches this module on demand, so it runs in the browser without a directive of its own,
// and every word in it arrives written from the add's answer.

/** theme.css's md: from here the bag opens as a drawer from the right. */
const WIDE = "(width >= 48rem)"
// Keep browsing closes the drawer: a button in a link's look, centred under the actions, as tall
// as every action in the drawer.
const KEEP_BROWSING = `${buttonVariants({ variant: "link", size: "lg" })} self-center`

type Parts = Readonly<{ view: DrawerView; heading: RefObject<HTMLHeadingElement | null> }>

export function BagDrawer({
  view,
  open,
  onOpenChange,
  returnFocus,
}: {
  /** The words of the last add, or null before the first. */
  view: DrawerView | null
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
  // Next.js keeps a page the shopper left in the document, hidden (ADR 0048). A drawer still open
  // there would hold the focus and hide the next page from a screen reader, so View bag and
  // Checkout close it as they navigate.
  const closeOnLink = (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest("a")) onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={setOpened}>
      <SheetContent
        side={wide ? "right" : "bottom"}
        initialFocus={heading}
        finalFocus={returnFocus}
        onClick={closeOnLink}
        className={
          wide
            ? "gap-6 overflow-y-auto overscroll-contain p-8"
            : "gap-4 overflow-y-auto overscroll-contain px-5 pb-[max(2rem,env(safe-area-inset-bottom))]"
        }
      >
        {view && wide ? <DrawerParts view={view} heading={heading} /> : null}
        {view && !wide ? <SheetParts view={view} heading={heading} /> : null}
        <p role="status" aria-atomic="true" className="sr-only">
          {opened && view ? view.announcement : null}
        </p>
      </SheetContent>
    </Sheet>
  )
}

/** From 768 px: the khadi panel, the subtotal, the actions one under another and the footnote. */
function DrawerParts({ view, heading }: Parts) {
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
          <p className="text-small text-dust">{line.quantity}</p>
          <p className="pt-1 text-body font-bold text-kajal tabular-nums">{line.price}</p>
        </div>
      </div>

      <Subtotal view={view} />

      <div className="flex flex-col gap-3">
        <Checkout className={rowButton()} />
        <Link href="/bag" className={rowButton("outline")}>
          View bag
        </Link>
        <SheetClose className={KEEP_BROWSING}>Keep browsing</SheetClose>
      </div>

      <p className="mt-auto text-small text-dust">Change quantities on the bag page.</p>
    </>
  )
}

/** Below 768 px: the line as a row, the subtotal under a jute rule, and View bag beside Checkout. */
function SheetParts({ view, heading }: Parts) {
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
          <p className="text-small text-dust">{line.quantity}</p>
        </div>
        <p className="shrink-0 text-body font-bold text-kajal tabular-nums">{line.price}</p>
      </div>

      <div className="border-t-1 border-jute pt-4">
        <Subtotal view={view} />
      </div>

      {/* Each takes the width of its words and shares what is left two to three. Where both don't
          fit on one line, a narrow phone or enlarged text, each takes a row. */}
      <div className="flex flex-wrap gap-3">
        <Link
          href="/bag"
          className={`${buttonVariants({ variant: "outline", size: "lg" })} grow-2`}
        >
          View bag
        </Link>
        <Checkout className={`${buttonVariants({ size: "lg" })} grow-3`} />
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

function Subtotal({ view }: { view: DrawerView }) {
  return (
    <dl className="flex items-baseline justify-between gap-4 text-kajal">
      <dt className="text-body">{view.subtotalLabel}</dt>
      <dd className="text-lead font-bold tabular-nums">{view.subtotal}</dd>
    </dl>
  )
}

/** Checkout with its arrow. The checkout sends a shopper who isn't signed in to Sign in. */
function Checkout({ className }: { className: string }) {
  return (
    <Link href="/checkout" prefetch={false} className={className}>
      Checkout
      <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
    </Link>
  )
}
