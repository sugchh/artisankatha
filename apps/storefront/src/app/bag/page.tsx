import { pieces } from "@artisankatha/shared"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import {
  BagForms,
  BagLineForm,
  BagUpdate,
  BagUpdateFailure,
} from "@/components/commerce/bag-line-forms"
import { BuyBar } from "@/components/commerce/buy-bar"
import { CashCard } from "@/components/commerce/cash-card"
import { CheckoutLink } from "@/components/commerce/checkout-link"
import { OrderSummary } from "@/components/commerce/order-summary"
import { ChalkAside } from "@/components/editorial/chalk-aside"
import { JustInRow } from "@/components/editorial/just-in"
import { EmptyState } from "@/components/feedback/empty-state"
import { PAUSE_NOTICE_ID, PauseNotice } from "@/components/feedback/pause-notice"
import { CRAFTS_OF_INDIA, NEW_IN } from "@/components/layout/navigation"
import { Photograph, type PhotoFetch } from "@/components/piece/photograph"
import { ROW_PIECES } from "@/components/piece/piece-card"
import { StockMarkIcon } from "@/components/piece/stock-line"
import { FLUSH, buttonVariants, flushLink, rowButton } from "@/components/ui/button-variants"
import { FactTag } from "@/components/ui/fact-tag"
import { Notice } from "@/components/ui/notice"
import { checkoutPath, recheckSessionPath } from "@/lib/auth-return-path"
import {
  HOLD_NOTE,
  bagChange,
  bagPromises,
  cashRefusal,
  type Bag,
  type BagChange,
  type LineNotice,
  type LineView,
} from "@/lib/bag"
import { readBag } from "@/lib/data/bag"
import { readLines } from "@/lib/data/bag-lines"
import { readDelivery } from "@/lib/data/delivery"
import { readLastOrder, type LastOrder } from "@/lib/data/order"
import { readNewest } from "@/lib/data/pieces"
import { readSession } from "@/lib/data/session"
import { readPauseNotice } from "@/lib/data/storefront"
import { orderSums, orderTotal, type Delivery } from "@/lib/delivery"
import { isUnauthorized } from "@/lib/ended-session"
import {
  pageContainer,
  phoneInset8,
  summaryColumns,
  summaryMainColumn,
  summarySideColumn,
  tallSmallLink,
} from "@/lib/layout"
import { manyPieces } from "@/lib/pay-limits"
import type { Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

// A bag belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Your bag", robots: { index: false, follow: false } }

// The lines, with the changed bag's notice over them while it shows, take the summary's main column
// (summaryColumns in lib/layout.ts). Lines are rows of comparable data, so 1 px jute rules part
// them and nothing boxes them. The list is a container, so a line can give way to the room the
// list has (LINE).
const LINES = "@container divide-y-1 divide-jute border-y-1 border-jute"
// From 1,024 px the summary stays in view while a long bag's lines scroll, 24 px under the
// header's pinned row, on a screen tall enough to hold it (40rem). It keeps that place while the row
// is out of view (ADR 0158).
const SUMMARY = `${summarySideColumn} lg:self-start lg:top-[calc(var(--header-row-height)+--spacing(6))] lg:[@media(min-height:40rem)]:sticky`
// A line (DESIGN.md, Bag line): the photograph in a column of its own, 64 px wide, 144 px from
// 1,024 px, and the words beside it. Below 768 px the form takes the line's whole width under
// both; from 768 px it sits under the words, the photograph spanning both rows, and the words'
// row takes no more than its words, so the stepper keeps 16 px under them. 24 px between lines,
// 32 px from 1,024 px. When the list is narrower than 12rem, as with the text enlarged on a phone,
// the words go under the photograph (DESIGN.md, Panels), so a long word or amount keeps its room.
const LINE =
  "group/line grid grid-cols-[4rem_1fr] gap-x-4 py-6 md:grid-rows-[auto_1fr] lg:grid-cols-[9rem_1fr] lg:gap-x-6 lg:py-8 @max-[12rem]:grid-cols-1"
const WORDS = "min-w-0 @max-[12rem]:mt-3"
// While a line's press runs its form is busy, and the words its answer will change turn dust over
// 120 ms (DESIGN.md): the line's amount, and the bag's sums and sentence (ADR 0085).
const MUTED_WHILE_LINE_BUSY = "transition-colors group-has-[form[aria-busy=true]]/line:text-dust"
const MUTED_WHILE_BAG_BUSY = "transition-colors group-has-[form[aria-busy=true]]/bag:text-dust"
// A line's amount, at the right on the name's baseline. A changed line's turns dust while Update
// my bag runs too, since its answer moves it (ADR 0087).
const AMOUNT = `ml-auto text-right tabular-nums ${MUTED_WHILE_LINE_BUSY}`
const CHANGED_AMOUNT = `${AMOUNT} group-has-[form[data-bag-update][aria-busy=true]]/bag:text-dust`
/** The id of the changed bag's words, which Checkout names as its reason while it waits. */
const CHANGED_ID = "bag-changed"
/** The id of the words for a bag of more pieces than one online order can have (ADR 0195). */
const PIECES_ID = "bag-pieces"
/** The id of a line's notice of what changed, which a stopped plus names as its reason. */
const noticeId = (lineId: string) => `notice-${lineId}`
const LINE_FORM = "col-span-2 mt-4 md:col-span-1 md:col-start-2 @max-[12rem]:col-span-1"
// The name's row: the amount at the right on the name's baseline, the name wrapping in the rest.
// When 8rem of name and the amount don't fit, as with the text enlarged, the amount goes under
// the name, still at the right.
const NAME_ROW = "flex flex-wrap items-baseline gap-x-4"
const NAME_CELL = "min-w-0 flex-[1_1_8rem]"
// A line's name looks like a card's name: kajal, and underlined under the pointer. Its 4 px above
// and below make the link 32 px tall without moving the words.
const NAME = "-my-1 inline-block py-1 text-kajal no-underline hover:underline"
// The first line's photograph is fetched first: from 1,024 px it is the page's largest picture.
// The next two are on the first screen at every width, so they load at once at the browser's own
// priority; the rest wait until they near the screen.
const lineFetch = (index: number) => (index === 0 ? "high" : index < 3 ? "eager" : "lazy")

// The empty bag's row of the newest pieces sits on a phone's first screen, under the panel, so its
// first two photographs, the ones a phone shows there, are fetched first. The others wait.
const newestFetch = (index: number) => (index < 2 ? "high" : "lazy")

/**
 * What the empty bag says first to a shopper whose bag is an order by now (ADR 0203), as when the browser
 * was closed at the bank: that it is placed, and the way to its page. So nobody orders the pieces again.
 */
function LastOrderNotice({ order }: { order: LastOrder }) {
  return (
    <div className="mb-6">
      <Notice kind="success">
        <CircleCheckIcon aria-hidden="true" focusable="false" />
        <p>
          <span className="block font-bold">{order.sentence}</span>{" "}
          <Link href={{ pathname: order.href }} className={`${tallSmallLink} text-small`}>
            See your order
          </Link>
        </p>
      </Notice>
    </div>
  )
}

/**
 * What a shopper with nothing in the bag sees (DESIGN.md, "The loader and empty states"): their last
 * order for its day, over the empty state, with the chalk aside over the page's one h1, one sentence
 * and the way to the newest pieces, its one button, with the crafts beside it as a link; then those
 * pieces. A failed read of them leaves the row out, and the empty bag stays. With the text enlarged on
 * a phone, the button's side padding keeps its share of the screen.
 */
function EmptyBag({
  lastOrder,
  newest,
}: {
  lastOrder: LastOrder | null
  newest: readonly Piece[]
}) {
  return (
    <div className={`${pageContainer} py-12`}>
      {lastOrder ? <LastOrderNotice order={lastOrder} /> : null}
      <EmptyState
        as="h1"
        aside={<ChalkAside state="emptyBag" />}
        heading="Your bag is empty"
        sentence="Anything you add waits here while you look around."
        action={
          // With the text enlarged the two take a line each, and their words wrap inside the panel.
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link
              href={NEW_IN.href}
              className={cn(buttonVariants({ size: "lg" }), "shrink", phoneInset8)}
            >
              See the newest pieces
              <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
            </Link>
            <Link href={CRAFTS_OF_INDIA.href} className={cn(flushLink, "shrink")}>
              Browse the crafts of India
            </Link>
          </div>
        }
      />
      <JustInRow pieces={newest} photoFetch={newestFetch} className="mt-12 lg:mt-16 xl:mt-24" />
    </div>
  )
}

/** The icon of a line's notice: information, or the warning's triangle (DESIGN.md, Notices). */
const NOTICE_ICONS = { info: InfoIcon, warning: TriangleAlertIcon } as const

/**
 * What changed about a line, as DESIGN.md's notices put it: its lead as the title in Body 700, and
 * what follows it as the line in Small.
 */
function LineNoticeView({ notice }: { notice: LineNotice }) {
  const Icon = NOTICE_ICONS[notice.kind]
  return (
    <Notice kind={notice.kind}>
      <Icon aria-hidden="true" focusable="false" />
      <p>
        <span className="block font-bold">{notice.lead}</span>
        {notice.rest ? (
          <>
            {" "}
            <span className="block text-small">{notice.rest}</span>
          </>
        ) : null}
      </p>
    </Notice>
  )
}

/**
 * The stall's promises under the summary, each beside a neem tick in a box one line of its words
 * high, so the tick stays on the first line however the words wrap or grow.
 */
function Promises({ promises }: { promises: readonly string[] }) {
  return (
    // The list keeps its role where a list without markers would lose it, as the lines' list does.
    <ul role="list" className="mt-6 flex flex-col gap-3 text-small text-kajal">
      {promises.map((promise) => (
        <li key={promise} className="flex items-start gap-3">
          <span className="flex h-[1lh] shrink-0 items-center text-neem">
            <CheckIcon size={16} aria-hidden="true" focusable="false" />
          </span>
          {promise}
        </li>
      ))}
    </ul>
  )
}

/**
 * One line: its photograph, its name as the way back to the piece with Medusa's sum at the right,
 * the stock line's small form or what changed, and its form.
 */
function Line({ line, fetch }: { line: LineView; fetch: PhotoFetch }) {
  return (
    <li className={LINE}>
      <div className="md:row-span-2">
        {/* The name beside it says what it shows, so its alt is empty, as on a card. */}
        <Photograph
          src={line.photo}
          width={144}
          sizes="(min-width: 64rem) 144px, 64px"
          fetch={fetch}
          look="line"
        />
      </div>
      <div className={WORDS}>
        <div className={NAME_ROW}>
          <div className={NAME_CELL}>
            <h2 className="text-body font-medium text-kajal">
              {line.href ? (
                <Link href={line.href} prefetch={false} className={NAME}>
                  {line.title}
                </Link>
              ) : (
                line.title
              )}
            </h2>
            {line.option ? <p className="mt-1 text-small text-dust">{line.option}</p> : null}
            {line.about ? <p className="mt-1 text-small text-dust">{line.about}</p> : null}
          </div>
          <div className={line.fix === null ? AMOUNT : CHANGED_AMOUNT}>
            <p className="font-bold tabular-nums">{line.price}</p>
            {line.each || line.stepper ? (
              // Its room is kept while a press can change the quantity, so "₹950 each" arriving
              // after the press moves nothing under it.
              <p className="min-h-[1lh] text-small text-dust">{line.each}</p>
            ) : null}
          </div>
        </div>
        {line.tags.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {line.tags.map((tag) => (
              <FactTag key={tag}>{tag}</FactTag>
            ))}
          </div>
        ) : null}
        {line.stock || line.returns ? (
          <div className="mt-3 text-small">
            {line.stock ? (
              <p className="flex items-center gap-2 font-bold text-kajal">
                <StockMarkIcon mark={line.stock.mark} />
                {line.stock.lead}
              </p>
            ) : null}
            {line.returns ? <p className="text-dust">{line.returns}</p> : null}
          </div>
        ) : null}
        {line.notice ? (
          // A stopped plus names these words as its reason.
          <div id={noticeId(line.id)} className="mt-3">
            <LineNoticeView notice={line.notice} />
          </div>
        ) : null}
      </div>
      <BagLineForm
        line={{
          id: line.id,
          variant: line.variant,
          title: line.title,
          quantity: line.quantity,
          stepper: line.stepper,
          noticeId: line.notice ? noticeId(line.id) : null,
        }}
        className={LINE_FORM}
      />
    </li>
  )
}

/**
 * The changed bag's notice (DESIGN.md, A changed bag): a warning over the lines that says once how
 * many pieces changed and what to do, with Update my bag, and its failure under it. Its words,
 * without the button, are Checkout's reason while it waits.
 */
function ChangedBag({ change }: { change: BagChange }) {
  return (
    <div className="mb-6 lg:mb-8">
      <Notice kind="warning">
        <TriangleAlertIcon aria-hidden="true" focusable="false" />
        <div className="min-w-0 flex-1">
          <p id={CHANGED_ID}>
            <span className="block font-bold">{change.lead}</span>{" "}
            <span className="block text-small">{change.rest}</span>
          </p>
          <BagUpdate fixes={change.fixes} />
        </div>
      </Notice>
      <BagUpdateFailure />
    </div>
  )
}

/**
 * What a bag of more pieces than one online order can have does next (ADR 0195), over the lines as the
 * changed bag's notice is. Its words are Checkout's reason when cash can't pay for the bag either.
 */
function ManyPieces({ lead, rest }: { lead: string; rest: string }) {
  return (
    <div className="mb-6 lg:mb-8">
      <Notice kind="warning">
        <TriangleAlertIcon aria-hidden="true" focusable="false" />
        <p id={PIECES_ID}>
          <span className="block font-bold">{lead}</span>{" "}
          <span className="block text-small">{rest}</span>
        </p>
      </Notice>
    </div>
  )
}

/** The way back to the shop, in a link's look with its arrow. */
function KeepBrowsing({ className }: { className: string }) {
  return (
    <Link href="/shop" className={`${buttonVariants({ variant: "link" })} ${className}`}>
      <ArrowLeftIcon size={20} aria-hidden="true" focusable="false" />
      Keep browsing
    </Link>
  )
}

/**
 * The bag page: the count and the way back to the shop, each line with its photograph, its stock
 * and its form (ADR 0083), and beside them from 1,024 px the order summary with Checkout, in view
 * while the lines scroll. Below 768 px the summary's Checkout gives way to the phone's buy bar,
 * which holds the total over its own (ADR 0081). A press on a line answers in place: the line
 * shows the press running and any failure, and the status region says what changed (ADR 0085). A
 * removal or a failure shows in the toast, whose Undo puts a removed piece back (ADR 0086). While a
 * line can't be bought as it stands, the changed bag's notice says so over the lines, and both
 * Checkouts wait for its Update my bag (ADR 0087). A bag of more pieces than one online order can have
 * says so there too (ADR 0195). They wait too while ordering is paused, with the
 * pause notice in the summary (ADR 0126). Under the summary's Checkout the note says a bag holds
 * nothing until Pay (ADR 0137); then the card while cash on delivery isn't offered, and the stall's
 * promises, cash on delivery's left out while the card shows.
 */
export default async function BagPage() {
  // The line forms' state, the status region and the toast hold the page whichever the bag shows,
  // so they stay in place as the last line goes, and a removal that empties the bag is said. The
  // toast takes the focus when the line pressed for it is no longer among the lines drawn.
  // At today's prices, so the delivery and the lines are read after it (ADR 0194).
  const bag = await readBag("today").catch((error: unknown) => {
    // A bag that was the shopper's, and a session that is over (ADR 0094).
    if (isUnauthorized(error)) redirect(recheckSessionPath("/bag"))
    throw error
  })
  if (!bag || bag.count === 0) {
    // An open bag that is empty was begun after any order, so the store isn't asked about one.
    const [newest, lastOrder] = await Promise.all([
      readNewest(ROW_PIECES),
      bag ? null : readLastOrder(),
    ])
    return (
      <BagForms lineIds={[]}>
        <EmptyBag lastOrder={lastOrder} newest={newest} />
      </BagForms>
    )
  }
  // Only a bag with pieces asks Medusa what delivering it costs, and for the pieces and their stock.
  const [delivery, lines, session, pauseNotice] = await Promise.all([
    readDelivery(),
    readLines(bag),
    readSession(),
    readPauseNotice(),
  ])
  return (
    <BagForms lineIds={bag.lines.map((line) => line.id)}>
      <BagWithLines
        bag={bag}
        lines={lines}
        change={bagChange(lines)}
        delivery={delivery}
        checkoutHref={checkoutPath(session !== null)}
        pauseNotice={pauseNotice}
      />
    </BagForms>
  )
}

/**
 * A bag with pieces: the count and the way back to the shop, the changed bag's notice while it
 * shows, each line, and the summary. The h1 takes the focus when an answer takes away the button
 * that held it, or when the toast closes while holding it.
 */
function BagWithLines({
  bag,
  lines,
  change,
  delivery,
  checkoutHref,
  pauseNotice,
}: {
  bag: Bag
  lines: readonly LineView[]
  change: BagChange | null
  delivery: Delivery | null
  /** The checkout, or Sign in returning to it for a shopper who isn't signed in. */
  checkoutHref: string
  /** Why nobody can check out just now, or null while ordering is open (ADR 0126). */
  pauseNotice: string | null
}) {
  const { rows, total, note } = orderSums(bag.subtotal, delivery)
  // What the order comes to: the pieces and Medusa's delivery, or the pieces alone without it.
  const noCash = cashRefusal(
    lines,
    delivery ? orderTotal(bag.subtotal, delivery.fee) : bag.subtotal
  )
  const many = manyPieces(bag.count, noCash === null)
  // Checkout waits while ordering is paused, while the bag has changed, and while neither way to pay
  // takes this many pieces, tied to the words of each.
  const reasons = [
    ...(pauseNotice ? [PAUSE_NOTICE_ID] : []),
    ...(change ? [CHANGED_ID] : []),
    ...(many && noCash ? [PIECES_ID] : []),
  ]
  // The bar shows what the order comes to: the total, or the subtotal while there is none.
  const due = total ?? rows[0]
  return (
    <div className={`group/bag ${pageContainer} py-12`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <h1 tabIndex={-1} className="text-h1">
          Your bag
        </h1>
        <p className="text-lead text-dust">{pieces(bag.count)}</p>
        <KeepBrowsing className="-mr-2 ml-auto max-md:hidden" />
      </div>
      <div className={`${summaryColumns} mt-8`}>
        <div className={summaryMainColumn}>
          {change ? <ChangedBag change={change} /> : null}
          {many ? <ManyPieces {...many} /> : null}
          <ul role="list" className={LINES}>
            {lines.map((line, index) => (
              <Line key={line.id} line={line} fetch={lineFetch(index)} />
            ))}
          </ul>
        </div>
        <div className={SUMMARY}>
          <OrderSummary rows={rows} total={total}>
            {note ? <p className={`mt-3 text-small ${MUTED_WHILE_BAG_BUSY}`}>{note}</p> : null}
            {pauseNotice ? (
              <div className="mt-4">
                <PauseNotice id={PAUSE_NOTICE_ID} notice={pauseNotice} />
              </div>
            ) : null}
            <CheckoutLink
              href={checkoutHref}
              className={`mt-4 ${rowButton()} max-md:hidden`}
              reasons={reasons}
            />
            <p className="mt-3 text-small text-dust">{HOLD_NOTE}</p>
          </OrderSummary>
          {noCash ? <CashCard reason={noCash} /> : null}
          <Promises promises={bagPromises(delivery, noCash === null)} />
          {/* On a phone the way back follows the summary. */}
          <KeepBrowsing className={`mt-6 md:hidden ${FLUSH}`} />
        </div>
      </div>
      <BuyBar kind="total">
        <dl
          className={`mb-1 flex min-h-7 flex-wrap items-baseline gap-x-4 ${MUTED_WHILE_BAG_BUSY}`}
        >
          <dt className="text-small text-dust">{due.label}</dt>
          <dd className="ml-auto text-lead font-bold tabular-nums">{due.amount}</dd>
        </dl>
        <CheckoutLink href={checkoutHref} className={rowButton()} reasons={reasons} />
      </BuyBar>
    </div>
  )
}
