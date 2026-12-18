import {
  formatINR,
  pieces as piecesWord,
  type PaymentAttemptDTO,
  type SearchParams,
} from "@artisankatha/shared"
import { InfoIcon, MailIcon } from "lucide-react"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Suspense, type ReactNode } from "react"

import { OrderSummary } from "@/components/commerce/order-summary"
import { HELP_AND_CONTACT } from "@/components/layout/navigation"
import { ConfirmingPoll, ConfirmingView, OutcomeHeading } from "@/components/order/confirming-poll"
import { OrderNote } from "@/components/order/order-note"
import { OrderTimeline } from "@/components/order/order-timeline"
import { Photograph } from "@/components/piece/photograph"
import { buttonVariants } from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"
import { Skeleton, SkeletonLine } from "@/components/ui/skeleton"
import { recheckSessionPath } from "@/lib/auth-return-path"
import type { Bag } from "@/lib/bag"
import {
  ATTEMPT_PARAM,
  CONFIRMING_HEADING,
  CONFIRMING_NOW,
  CONFIRMING_POLL,
  CONFIRMING_WORDS,
  HELP_LINE,
  MISSING_SENTENCE,
  PENDING_PAGE_PATH,
  PLACED_WORDS,
  attemptOutcome,
  confirmingLead,
  confirmingPagePath,
  confirmingPollPath,
  confirmingSteps,
  emailNote,
  endedNotice,
  headingOf,
} from "@/lib/confirming"
import { readAccountEmail } from "@/lib/data/account"
import { readAttempt } from "@/lib/data/attempt"
import { readBagOrNone } from "@/lib/data/bag"
import { handlesOf, readPiecesByHandle } from "@/lib/data/bag-lines"
import { readDelivery } from "@/lib/data/delivery"
import { readSession } from "@/lib/data/session"
import { orderSums, type Delivery } from "@/lib/delivery"
import {
  pageContainer,
  summaryColumns,
  summaryMainColumn,
  summarySideColumn,
  tallLink,
} from "@/lib/layout"
import { isUnauthorized } from "@/lib/medusa/request"
import type { PieceDetail } from "@/lib/piece"
import { reportFailure } from "@/lib/report"

// The payment-confirming page (ADR 0138), reached as /order/confirmed/pending?attempt=<id> from the
// checkout while the store confirms a payment. "pending" is no order's id, so this static route
// stands in front of /order/confirmed/[id], and its heading, "We're confirming your payment",
// stands in the static shell, over the confirming page's shape, while the request-time section is
// read. That section needs the shopper: without a session the backend takes, Sign in looks at the
// session again and comes back here (ADR 0094). It says where the attempt stands for the shopper
// whose attempt it is (lib/confirming.ts), its one h1 following the outcome. Being confirmed:
// "Confirming now" with its three neem dots fading in turn, which stop once the poll stops asking,
// the amount that reached the store and that an email follows either way, on a phone the three-step
// tracker, the poll island that moves to the order by itself, from 768 px the note naming where the
// email goes, and the way to help; and the bag the payment was for, "Your bag", beside the words
// from 1,024 px and under them below. The email goes to the shopper's account (ADR 0139): its
// address comes from the account read the header makes when the page loads, which React's cache
// shares in the render, so the page asks Medusa nothing more for it. Without it the tracker says
// "by email" and the note is left out. Placed meanwhile: the island moves at once, and the way to
// the order stands for a browser without scripts. Ended without an order, being refunded, refunded,
// or didn't complete: each says so in its heading, and the notice under it says what happens to the
// money, with the amount, and the way back to the bag. No button but the way back, no countdown,
// and never that the payment failed. Every word is lib/confirming.ts's.

/** The dots' turns: each fades out and back over 1.2 s, a third of a turn behind the one before. */
const DOT_DELAYS = ["[animation-delay:0ms]", "[animation-delay:-800ms]", "[animation-delay:-400ms]"]

// The dots stop once the poll's line says the minute is over (confirming-poll.tsx). Forced colours
// paint every background the page's own colour, so there a dot keeps the text's colour.
const DOT =
  "size-2 animate-confirming-dot rounded-pill bg-neem group-has-[[data-phase=timedOut]]/pending:animate-none forced-colors:bg-[CanvasText] forced-colors:forced-color-adjust-none"

/** "Confirming now" over the heading (DESIGN.md, Confirming now), with an edge forced colours paint. */
function ConfirmingPill() {
  return (
    <p className="inline-flex min-h-10 items-center gap-2.5 rounded-pill border border-transparent bg-neem-soft px-4 text-small font-bold text-neem">
      <span aria-hidden="true" className="flex gap-1.5">
        {DOT_DELAYS.map((delay) => (
          <span key={delay} className={`${DOT} ${delay}`} />
        ))}
      </span>
      {CONFIRMING_NOW}
    </p>
  )
}

export function PendingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <div className={`${pageContainer} py-12`}>
      <Suspense fallback={<PendingSkeleton />}>
        <PendingContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

/**
 * The page's shape while the attempt is read, at the confirming page's sizes: the pill, the
 * heading, which no read decides, the lead (three lines below 768 px, two from it), a phone's
 * tracker, its last step two lines, the poll's line, from 768 px the email's note, the help line,
 * and from 1,024 px the bag's panel.
 */
function PendingSkeleton() {
  return (
    <div aria-busy="true" className={summaryColumns}>
      <span className="sr-only">Loading your payment</span>
      <div className={summaryMainColumn}>
        <Skeleton className="mb-6 h-10 w-40 rounded-pill" />
        <h1 className="max-w-measure text-h1 text-kajal">{CONFIRMING_HEADING}</h1>
        <SkeletonLine text="text-lead" width="w-full max-w-measure" className="mt-6" />
        <SkeletonLine text="text-lead" width="w-full md:w-1/2" />
        <SkeletonLine text="text-lead" width="w-2/3" className="md:hidden" />
        <div className="mt-8 flex flex-col gap-4 md:hidden">
          {confirmingSteps(null).map((step, index, steps) => (
            <div key={step.key} className="flex gap-4">
              <Skeleton className="size-7 shrink-0 rounded-pill" />
              <div className="grow">
                <SkeletonLine text="text-body" width="w-40" />
                <SkeletonLine text="text-small" width="w-28" className="mt-1" />
                {index === steps.length - 1 ? (
                  <SkeletonLine text="text-small" width="w-36" />
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <ConfirmingView phase={null} words={CONFIRMING_WORDS} />
        <Skeleton className="mt-8 h-20 w-full rounded-md max-md:hidden" />
        <SkeletonLine text="text-body" width="w-64" className="mt-6" />
      </div>
      <div className={`${summarySideColumn} max-lg:hidden`}>
        <Skeleton className="h-80 w-full rounded-md" />
      </div>
    </div>
  )
}

/** The outcome's heading, the words under it, what stands over it, and the bag beside them from 1,024 px. */
function PendingFrame({
  heading,
  above = null,
  aside = null,
  children,
}: {
  heading: string
  above?: ReactNode
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <div className={summaryColumns}>
      <div className={`group/pending ${summaryMainColumn}`}>
        {above ? <div className="mb-6">{above}</div> : null}
        {/* A new heading is a new element, so one drawn after the poll takes the focus. */}
        <OutcomeHeading key={heading}>{heading}</OutcomeHeading>
        {children}
        <HelpLine />
      </div>
      {aside ? <div className={summarySideColumn}>{aside}</div> : null}
    </div>
  )
}

function HelpLine() {
  return (
    <p className="mt-6 text-body text-dust">
      {HELP_LINE.lead}{" "}
      <Link href={HELP_AND_CONTACT.href} className={`${tallLink} font-bold`}>
        {HELP_LINE.link}
      </Link>
    </p>
  )
}

/** The attempt's id the address names, or null for none. */
export function attemptIdOf(params: SearchParams): string | null {
  const id = params[ATTEMPT_PARAM]
  return typeof id === "string" && id ? id : null
}

/** The bag beside the words: its lines with their pieces, and how it is delivered. */
type BagAside = Readonly<{
  bag: Bag
  pieces: ReadonlyMap<string, PieceDetail | null>
  delivery: Delivery | null
}>

/**
 * The bag the payment was for, while the cart is still a bag: a cart that became an order is none.
 * A piece or the delivery that can't be read is reported, and the panel shows the cart's own words.
 */
async function readBagAside(): Promise<BagAside | null> {
  const bag = await readBagOrNone()
  if (!bag || bag.lines.length === 0) return null
  const [pieces, delivery] = await Promise.all([
    readPiecesByHandle(handlesOf(bag), (error) => {
      reportFailure("pending_piece_read_failed", error)
      return null
    }),
    readDelivery().catch((error: unknown) => {
      reportFailure("pending_delivery_read_failed", error)
      return null
    }),
  ])
  return { bag, pieces, delivery }
}

/**
 * The bag's pieces above the sums, each with its photograph on a cotton well, 64 by 80, its place,
 * how many and its amount, parted by 1 px jute rules. A piece's words go under its photograph when
 * they can't have 8rem beside it, and its amount under its name when the name can't have 5rem.
 */
function BagLines({ aside }: { aside: BagAside }) {
  return (
    <ul role="list" className="mt-4 divide-y-1 divide-jute border-b-1 border-jute">
      {aside.bag.lines.map((line) => {
        const piece = line.handle ? (aside.pieces.get(line.handle) ?? null) : null
        return (
          <li key={line.id} className="flex flex-wrap gap-3 py-3">
            <span className="block h-20 w-16 shrink-0 overflow-hidden rounded-thumb bg-cotton">
              {piece?.photo ? (
                <Photograph
                  src={piece.photo.url}
                  alt={piece.photo.alt}
                  width={64}
                  fetch="lazy"
                  look="fill"
                />
              ) : null}
            </span>
            <span className="flex min-w-0 grow basis-32 flex-wrap gap-x-3">
              <span className="min-w-0 grow basis-20">
                <span className="block font-medium wrap-break-word">{line.title}</span>
                {piece ? (
                  <span className="block text-small text-dust">{piece.craftLine}</span>
                ) : null}
                <span className="block text-small text-dust">{piecesWord(line.quantity)}</span>
              </span>
              <span className="ml-auto font-bold tabular-nums">{formatINR(line.total)}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** "Your bag" beside the words, with its pieces and its sums. */
function YourBag({ aside }: { aside: BagAside }) {
  const { rows, total } = orderSums(aside.bag.subtotal, aside.delivery)
  return (
    <OrderSummary title="Your bag" lines={<BagLines aside={aside} />} rows={rows} total={total} />
  )
}

/**
 * The attempt as its own shopper may read it, or null without one. A session Medusa no longer
 * takes goes to Sign in, which comes back to this page.
 */
async function readOwnAttempt(
  attemptId: string | null,
  here: string
): Promise<PaymentAttemptDTO | null> {
  if (!attemptId) return null
  try {
    return await readAttempt(attemptId)
  } catch (error) {
    if (isUnauthorized(error)) redirect(recheckSessionPath(here))
    throw error
  }
}

/** The page's content: exported for the component test, which calls it as the server does. */
export async function PendingContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const attemptId = attemptIdOf(await searchParams)
  const here = attemptId ? confirmingPagePath(attemptId) : PENDING_PAGE_PATH
  if (!(await readSession())) redirect(recheckSessionPath(here))
  // The attempt, the bag with its pieces, and the account's address, read side by side.
  const [attempt, bag, email] = await Promise.all([
    readOwnAttempt(attemptId, here),
    readBagAside(),
    readAccountEmail(),
  ])
  const outcome = attemptOutcome(attempt)
  const heading = headingOf(outcome)
  if (outcome.kind === "missing" || !attempt) {
    return (
      <PendingFrame heading={heading}>
        <p className="mt-6 max-w-measure text-body text-kajal">{MISSING_SENTENCE}</p>
      </PendingFrame>
    )
  }

  const poll = (first: "waiting" | "opening") => (
    <ConfirmingPoll
      path={confirmingPollPath(attempt.attempt_id)}
      intervalMs={CONFIRMING_POLL.intervalMs}
      windowMs={CONFIRMING_POLL.windowMs}
      words={CONFIRMING_WORDS}
      first={first}
    />
  )

  switch (outcome.kind) {
    case "confirming": {
      const note = email ? emailNote(email) : null
      return (
        <PendingFrame
          heading={heading}
          above={<ConfirmingPill />}
          aside={bag ? <YourBag aside={bag} /> : null}
        >
          <p className="mt-6 max-w-measure text-lead text-kajal">{confirmingLead(attempt)}</p>
          <div className="mt-8 md:hidden">
            <OrderTimeline steps={confirmingSteps(email)} label="Your payment's progress" />
          </div>
          {poll("waiting")}
          {/* On a phone the tracker's last step names the address already. */}
          {note ? (
            <div className="mt-8 hidden md:block">
              <OrderNote
                icon={<MailIcon size={20} aria-hidden="true" focusable="false" />}
                title={note.title}
              >
                {note.body}
              </OrderNote>
            </div>
          ) : null}
        </PendingFrame>
      )
    }
    case "placed":
      return (
        <PendingFrame heading={heading}>
          <p className="mt-6 max-w-measure text-lead text-kajal">
            {PLACED_WORDS.sentence}{" "}
            <Link href={{ pathname: outcome.orderPath }} className={`${tallLink} font-bold`}>
              {PLACED_WORDS.link}
            </Link>
          </p>
          {poll("opening")}
        </PendingFrame>
      )
    default:
      return (
        <PendingFrame heading={heading}>
          <div className="mt-8 max-w-measure">
            <Notice kind="info">
              <InfoIcon aria-hidden="true" focusable="false" />
              <p>{endedNotice(outcome.kind, attempt)}</p>
            </Notice>
            <Link
              href={{ pathname: "/bag" }}
              className={`${buttonVariants({ variant: "outline" })} mt-6`}
            >
              Back to bag
            </Link>
          </div>
        </PendingFrame>
      )
  }
}
