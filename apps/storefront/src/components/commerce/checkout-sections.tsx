import type { PaymentProvider } from "@artisankatha/shared"
import { TriangleAlertIcon, TruckIcon } from "lucide-react"
import type { ReactNode } from "react"

import type { LookupRefusal } from "@/components/commerce/use-pin-lookup"
import { ActionFailure } from "@/components/feedback/action-failure"
import { CheckingDelivery } from "@/components/feedback/checking-delivery"
import { ChoiceCard } from "@/components/ui/choice"
import { Notice } from "@/components/ui/notice"
import type { CodChoice } from "@/lib/checkout"
import type { PinView } from "@/lib/pin-view"

// The checkout form's Delivery and Payment sections, inside its island.

// Every field's id starts with the form's.
const FORM = "checkout"
const IN_APP_LINE_ID = `${FORM}-in-app-line`

/** The way to deliver and its fee, as the Delivery panel names them. */
export type DeliveryWay = Readonly<{ name: string; fee: string }>

/**
 * The line under each way to pay, null for one the store's region doesn't offer, and cash's fee; and why
 * paying online is closed to the shopper just now, when it is (ADR 0195).
 */
export type PaymentChoices = Readonly<{
  online: string | null
  onlineClosed?: string | null
  cod: string | null
  codFee: string
}>

// The Delivery panel (DESIGN.md, Panels): neem-soft, padded 20 px, a 40 px neem disc holding a
// cotton truck, the way to deliver with its fee in neem, and the dated window. With the text
// enlarged its words go under the truck once they can't have 10rem beside it.
const DELIVERY_PANEL =
  "flex flex-wrap gap-4 rounded-md border border-transparent bg-neem-soft p-5 text-kajal"
// The panel's height with its window on three lines, as a phone's column and the 440 px column at
// 1440 px both set it: the edge, 20 px round, the way to deliver's line, 4 px, the window.
const PANEL_HEIGHT = "min-h-[calc(2px+2.5rem+1.5625rem+0.25rem+3*1.5625rem)]"

/**
 * The Delivery section: once the PIN code is answered as served, the Delivery panel (DESIGN.md,
 * Panels) with the way to deliver, its fee and the dated window; while it is checked, the delivery
 * check's waiting box, as tall as the panel, so Payment doesn't move when the answer lands; a
 * lookup that got no answer, its notice; and before any answer, what the PIN code does. A PIN code
 * nobody serves is refused once, at its field, and the section says when its dates show.
 */
export function DeliverySection({
  view,
  checking,
  delivery,
}: Readonly<{
  view: PinView<LookupRefusal>
  /** The PIN code being checked, or null. */
  checking: string | null
  delivery: DeliveryWay | null
}>) {
  const { answer, failure } = view
  return (
    <section aria-labelledby="delivery-heading">
      <h2 id="delivery-heading" className="text-h3">
        Delivery
      </h2>
      <div role="status" aria-atomic="true" className="mt-4">
        {answer && !view.unserved ? (
          <div className={DELIVERY_PANEL}>
            {/* The edge is transparent until forced colours draw it round the disc. */}
            <span className="flex size-10 shrink-0 items-center justify-center rounded-pill border border-transparent bg-neem text-cotton">
              <TruckIcon size={20} className="size-5" aria-hidden="true" focusable="false" />
            </span>
            <div className="min-w-0 grow basis-40">
              {delivery ? (
                <p className="flex flex-wrap items-baseline justify-between gap-x-4 font-bold">
                  <span>{delivery.name}</span>
                  {/* An amount under its label stays at the right. */}
                  <span className="ml-auto text-neem tabular-nums">{delivery.fee}</span>
                </p>
              ) : null}
              <p className="mt-1 first:mt-0">{answer.delivery.text}</p>
            </div>
          </div>
        ) : answer ? (
          <p className="text-dust">Delivery dates show once we can deliver to your PIN code.</p>
        ) : checking !== null ? (
          <CheckingDelivery pincode={checking} height={PANEL_HEIGHT} />
        ) : failure ? (
          // The lookup runs as the shopper types, so its failure leaves the focus in the field.
          <ActionFailure failure={failure} background />
        ) : (
          <p className="text-dust">Enter your PIN code above to see the delivery dates.</p>
        )}
      </div>
    </section>
  )
}

/**
 * The Payment section: the total the page adds, the line for a shopper inside Instagram or Facebook
 * (ADR 0212), then a card for each way to pay that the store's region offers. Cash on delivery waits for
 * the PIN code's answer, and says why while it isn't offered, as paying online does while it is closed. A
 * choice says which way the shopper chose; the island keeps it. Once cash on delivery is chosen and offered,
 * its security check runs inside its card, under its words (ADR 0135).
 */
export function PaymentSection({
  choices,
  cod,
  way,
  onChoose,
  inAppLine = null,
  codCheck,
  children,
}: Readonly<{
  choices: PaymentChoices
  cod: CodChoice
  way: PaymentProvider
  onChoose: (provider: PaymentProvider) => void
  /** Inside Instagram or Facebook: that paying online may not open there, and what to do (ADR 0212). */
  inAppLine?: string | null
  /** Cash on delivery's security check, drawn in its card while it is offered and chosen. */
  codCheck?: ReactNode
  children?: ReactNode
}>) {
  return (
    <section aria-labelledby="payment-heading">
      <h2 id="payment-heading" className="text-h3">
        Payment
      </h2>
      {children}
      {inAppLine === null ? null : (
        <div className="mt-4">
          {/* No live region: a screen reader reads it with Pay online, and not at every PIN code's answer. */}
          <Notice kind="warning" role={undefined} id={IN_APP_LINE_ID}>
            <TriangleAlertIcon aria-hidden="true" focusable="false" />
            <p>{inAppLine}</p>
          </Notice>
        </div>
      )}
      <fieldset className="mt-4 flex min-w-0 flex-col gap-3">
        <legend className="sr-only">How would you like to pay?</legend>
        {choices.online !== null ? (
          <ChoiceCard
            name="payment_mode"
            value="razorpay"
            checked={way === "razorpay"}
            // Closed, it stays focusable, so its reason is read, and a press chooses nothing.
            aria-disabled={Boolean(choices.onlineClosed) || undefined}
            aria-labelledby={`${FORM}-online`}
            aria-describedby={
              inAppLine === null ? `${FORM}-online-line` : `${FORM}-online-line ${IN_APP_LINE_ID}`
            }
            // The button's words follow the way to pay chosen, with or without a script.
            data-online=""
            onChange={() => {
              if (!choices.onlineClosed) onChoose("razorpay")
            }}
          >
            <span className="min-w-0">
              <span
                id={`${FORM}-online`}
                className={choices.onlineClosed ? "block font-bold text-dust" : "block font-bold"}
              >
                Pay online
              </span>
              <span id={`${FORM}-online-line`} className="mt-1 block text-small text-dust">
                {choices.onlineClosed ?? choices.online}
              </span>
            </span>
          </ChoiceCard>
        ) : null}
        {choices.cod !== null ? (
          <ChoiceCard
            name="payment_mode"
            value="cod"
            checked={way === "cod"}
            // Not offered, it stays focusable, so its reason is read, and a press chooses nothing.
            aria-disabled={!cod.offered || undefined}
            aria-labelledby={`${FORM}-cod`}
            aria-describedby={cod.offered ? `${FORM}-cod-line` : `${FORM}-cod-reason`}
            onChange={() => {
              if (cod.offered) onChoose("cod")
            }}
            below={way === "cod" && cod.offered ? codCheck : undefined}
          >
            <span className="min-w-0 grow">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span
                  id={`${FORM}-cod`}
                  className={cod.offered ? "font-bold" : "font-bold text-dust"}
                >
                  Cash on delivery
                </span>
                {cod.offered ? (
                  <span className="text-small font-bold text-neem">{choices.codFee}</span>
                ) : null}
              </span>
              <span
                id={cod.offered ? `${FORM}-cod-line` : `${FORM}-cod-reason`}
                className="mt-1 block text-small text-dust"
              >
                {cod.offered ? choices.cod : cod.reason}
              </span>
            </span>
          </ChoiceCard>
        ) : null}
      </fieldset>
    </section>
  )
}
