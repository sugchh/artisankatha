import { istDate, type OrderViewDTO } from "@artisankatha/shared"
import {
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  ClockIcon,
  ExternalLinkIcon,
  TruckIcon,
} from "lucide-react"

import {
  ContactButtons,
  OrderCards,
  OrderLines,
  RecordHeading,
} from "@/components/order/order-record"
import { OrderTimeline } from "@/components/order/order-timeline"
import { formButton } from "@/components/ui/button-variants"
import { Skeleton, SkeletonLine } from "@/components/ui/skeleton"
import { phoneInset5, phoneInset8 } from "@/lib/layout"
import {
  ORDER_PIECES_ID,
  everySteps,
  helpWords,
  nextStep,
  orderPlacedLine,
  type NextStepAction,
  type NextStepView,
  type StageView,
  type TimelineStepView,
} from "@/lib/order"

// An order's page (DESIGN.md "An order's page"; ADR 0136), the account's in its frame and, from
// slice 68, the order link's. The head: the order's number in H1, one line in Small dust saying
// when it was placed, how it is paid, its pieces and its total; then the next step, a khadi card
// saying where the order stands and the one thing the buyer can do now, if anything. No status
// pill and no aside. Under it the timeline folds as "Every step", a native disclosure closed by
// default; a cancelled order has none. The record, one column, its parts 48 px apart: "What you
// ordered", Delivery, Payment and Invoice as three cards, and last "Need help with this order?",
// which says how to ask for a cancellation or a return as the order stands, each rule said once on
// the page, with the two ways to write. Every word is lib/order.ts's.

const STAGE_ICONS: Record<StageView["icon"], typeof ClockIcon> = {
  clock: ClockIcon,
  check: CheckIcon,
  truck: TruckIcon,
  "circle-check": CircleCheckIcon,
  ban: BanIcon,
}

/** A stage's icon: 20 px on Your orders' cards, 24 px in the next step's disc. */
export function StageIcon({
  icon,
  size = 20,
}: Readonly<{ icon: StageView["icon"]; size?: 20 | 24 }>) {
  const Icon = STAGE_ICONS[icon]
  return <Icon size={size} aria-hidden="true" focusable="false" />
}

// Across the card on a phone and its own width from 768 px, as a form's main button.
const NEXT_STEP_BUTTON = `${formButton("primary", "lg")} ${phoneInset8}`

/**
 * The next step's one action, the large haldi button: the courier's page in a new tab, said so for
 * a screen reader, or a place on this page.
 */
function NextStepLink({ action }: Readonly<{ action: NextStepAction }>) {
  if (!action.external) {
    return (
      <a href={action.href} className={NEXT_STEP_BUTTON}>
        {action.words}
      </a>
    )
  }
  return (
    <a href={action.href} target="_blank" rel="noopener noreferrer" className={NEXT_STEP_BUTTON}>
      {action.words}
      <span className="sr-only">, on the courier&apos;s site</span>
      <ExternalLinkIcon size={20} aria-hidden="true" focusable="false" />
    </a>
  )
}

/**
 * The next step: a khadi card named by its title, the stage's icon in a cotton disc, the title and
 * its line or two, and at most one action. On a phone they stand one under another, the action
 * across the card; from 768 px they share a row while the words keep 15rem, the action going under
 * them when they can't.
 */
function NextStep({ step }: Readonly<{ step: NextStepView }>) {
  return (
    <section
      aria-labelledby="next-step"
      className={`flex flex-col gap-5 rounded-lg bg-khadi p-5 md:flex-row md:flex-wrap md:items-center md:gap-6 md:p-8 ${phoneInset5}`}
    >
      <span className="flex size-14 shrink-0 items-center justify-center rounded-pill bg-cotton text-kajal">
        <StageIcon icon={step.icon} size={24} />
      </span>
      <div className="min-w-0 md:grow md:basis-60">
        <h2 id="next-step" className="text-h2 break-words text-kajal">
          {step.title}
        </h2>
        {step.body ? <p className="mt-1 max-w-measure text-body text-kajal">{step.body}</p> : null}
      </div>
      {step.action ? <NextStepLink action={step.action} /> : null}
    </section>
  )
}

/**
 * The timeline folded under the next step: a native disclosure, closed until the buyer opens "Every
 * step".
 */
function EveryStep({ steps }: Readonly<{ steps: readonly TimelineStepView[] }>) {
  return (
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 text-body font-bold text-neem [&::-webkit-details-marker]:hidden">
        Every step
        <ChevronDownIcon
          size={20}
          className="size-5 shrink-0 group-open:rotate-180"
          aria-hidden="true"
          focusable="false"
        />
      </summary>
      <div className="mt-3">
        <OrderTimeline steps={steps} label="Your order's progress" />
      </div>
    </details>
  )
}

/**
 * An order as its page shows it, its invoice behind the page's own route, which comes back with
 * `invoiceFailed` when the backend couldn't serve it. The order link's note (slice 68) and a
 * delivered line's review (slice 73) come with their slices.
 */
export function OrderView({
  order,
  invoiceHref,
  invoiceFailed,
}: Readonly<{ order: OrderViewDTO; invoiceHref: string; invoiceFailed: boolean }>) {
  const today = istDate(new Date())
  const help = helpWords(order, today)
  const steps = everySteps(order)
  return (
    <>
      <div className="flex flex-col gap-4 lg:pt-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-kajal">Order {order.display_id}</h1>
          <p className="max-w-measure text-small text-dust">{orderPlacedLine(order)}</p>
        </div>
        <NextStep step={nextStep(order, today)} />
        {steps ? <EveryStep steps={steps} /> : null}
      </div>

      <div className="mt-12 flex flex-col gap-12">
        <div id={ORDER_PIECES_ID} className="max-w-measure scroll-mt-6">
          <RecordHeading>What you ordered</RecordHeading>
          <OrderLines items={order.items} />
        </div>
        <OrderCards order={order} invoiceHref={invoiceHref} invoiceFailed={invoiceFailed} />
        <div>
          <RecordHeading>Need help with this order?</RecordHeading>
          <div className="mt-3 flex max-w-measure flex-col gap-3 text-body text-kajal">
            {help.rules.map((rule) => (
              <p key={rule}>{rule}</p>
            ))}
            <p>{help.write}</p>
          </div>
          <ContactButtons displayId={order.display_id} />
        </div>
      </div>
    </>
  )
}

/**
 * The order view's skeleton: the head's shape (the number, the placed line, the next step and
 * "Every step") and the record's (the pieces and the three cards).
 */
export function OrderViewSkeleton() {
  return (
    <div aria-busy="true" className="lg:pt-6">
      <span className="sr-only">Loading your order</span>
      <SkeletonLine text="text-h1" width="w-56" height="h-[0.8em]" />
      <SkeletonLine text="text-small" width="w-full max-w-measure" className="mt-1" />
      <Skeleton className="mt-4 h-56 w-full rounded-lg md:h-36" />
      <SkeletonLine text="text-body" width="w-28" className="mt-4 h-11" />
      <div className="mt-12 max-w-measure">
        <SkeletonLine text="text-h3" width="w-56" />
        <Skeleton className="mt-4 h-20 w-full" />
      </div>
      <div className="mt-12 grid gap-4 md:grid-cols-3">
        <Skeleton className="h-40 w-full rounded-md" />
        <Skeleton className="h-40 w-full rounded-md" />
        <Skeleton className="h-40 w-full rounded-md" />
      </div>
    </div>
  )
}
