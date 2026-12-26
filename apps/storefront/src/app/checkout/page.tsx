import {
  CASH_ON_DELIVERY,
  COD_TURNSTILE_ACTION,
  STATE_CHOICES,
  RAZORPAY,
  cashRefusedAlone,
  customerMessage,
  formatINR,
  isPayable,
  pieces,
} from "@artisankatha/shared"
import type { Metadata } from "next"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CheckoutForm } from "@/components/commerce/checkout-form"
import { POLICY_LINKS } from "@/components/layout/navigation"
import { recheckSessionPath } from "@/lib/auth-return-path"
import { bagCashOffer, waysToPay } from "@/lib/cash"
import { checkoutChoice, codBeforePin, finishedSections } from "@/lib/checkout"
import { confirmingPagePath } from "@/lib/confirming"
import { readBagFacts, readCheckout, readPayments } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { readOnlineClosed } from "@/lib/data/online-payment"
import { readSavedPinAnswer } from "@/lib/data/saved-pin"
import { readPauseNotice } from "@/lib/data/storefront"
import { formatFee, orderTotal } from "@/lib/delivery"
import { noneOnceEnded } from "@/lib/ended-session"
import { env } from "@/lib/env"
import { payingInside } from "@/lib/in-app-browser"
import { pageContainer, tallSmallLink } from "@/lib/layout"
import { onlineClosedWords } from "@/lib/pay-limits"

// A checkout belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Check out", robots: { index: false, follow: false } }

// A row of the order's sums: its name at the left, and its amount at the right.
const SUM = "flex flex-wrap items-baseline justify-between gap-x-4 py-3"

/**
 * The checkout: who is signed in, what the bag holds, a form for the address, the delivery to its
 * PIN code, and how to pay. The PIN code it opens with is answered before the first paint, with
 * the bag's pieces for what cash on delivery says before any answer.
 */
export default async function CheckoutPage() {
  // Five reads. The delivery's alone waits for another: the bag comes to today's prices as it is read,
  // and the delivery's price follows from them (ADR 0194).
  const opened = readCheckout("today")
  const deliveryAfter = opened.then(() => readDelivery()).catch(noneOnceEnded)
  const reads = [opened, deliveryAfter, readPayments(), readPauseNotice()] as const
  const [checkout, delivery, payments, pauseNotice, closed] = await Promise.all([
    ...reads,
    readOnlineClosed(),
  ])
  // Checking out needs an account, and something to buy.
  if (!checkout) redirect(recheckSessionPath("/checkout"))
  // Paid for already, as when the browser closed at the bank: that page opens the order (ADR 0196).
  if (checkout.paidAttempt) redirect(confirmingPagePath(checkout.paidAttempt))
  const { customer, bag, address, saved } = checkout
  if (!bag || bag.count === 0) redirect("/bag")
  const { account, defaults, pincode } = checkoutChoice(address, customer, saved)
  // Two reads that don't wait for each other, each from what the first three answered.
  const [initialLookup, facts] = await Promise.all([
    readSavedPinAnswer(
      pincode,
      { kind: "bag", cartId: bag.id, mode: "prepaid" },
      "checkout_pin_prefill_failed"
    ),
    readBagFacts(bag),
  ])

  // What the order comes to, or null when Medusa offers no way to deliver it.
  const due = delivery ? orderTotal(bag.subtotal, delivery.fee) : null
  const total = due === null ? null : formatINR(due)
  // Two promotions together can leave nothing to pay, which neither way to pay takes (ADR 0194).
  const isFree = due !== null && !isPayable(due)
  // A way to pay this total: cash only while it is within cash's limit.
  const canPay = due !== null && !isFree && waysToPay(payments, due).length > 0
  const offers = (id: string) => payments.some((payment) => payment.id === id)
  const cash = bagCashOffer(due ?? bag.subtotal, facts)
  // Why the shopper can't pay online just now (ADR 0195). Without cash too, the bag can't be ordered, and
  // the page says why for each way to pay (ADR 0204).
  const onlineClosed = offers(RAZORPAY) ? onlineClosedWords(bag.count, closed, new Date()) : null
  const noOrder = offers(CASH_ON_DELIVERY) && cash.eligible ? null : onlineClosed
  const noCash =
    noOrder && offers(CASH_ON_DELIVERY) && !cash.eligible ? cashRefusedAlone(cash.reason) : null
  const paymentOpen = closed?.reason === "payment_open"
  // Instagram or Facebook, where Razorpay's window may not open (ADR 0212). The page is drawn for each
  // request anyway, since it holds the shopper's bag, so nothing leaves the cache for this read.
  const payingIn = payingInside((await headers()).get("user-agent"))
  // Cash on delivery's security check, where the store has a site key (ADR 0135).
  const siteKey = env().public.turnstileSiteKey
  return (
    // The marker reduces the header and takes the bar and the footer away (lib/layout.ts).
    <div data-checkout className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-110 flex-col gap-8">
        <h1 id="checkout-heading" className="text-h1">
          Check out
        </h1>
        <section aria-labelledby="order-heading" className="rounded-md bg-khadi p-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="order-heading" className="text-h3">
              Your order
            </h2>
            <Link href="/bag" prefetch={false}>
              Edit bag
            </Link>
          </div>
          <dl className="mt-2 divide-y-1 divide-jute">
            <div className={SUM}>
              <dt>{pieces(bag.count)}</dt>
              <dd className="font-bold tabular-nums">{formatINR(bag.subtotal)}</dd>
            </div>
            {delivery ? (
              <>
                <div className={SUM}>
                  <dt>{delivery.name}</dt>
                  <dd className="font-bold tabular-nums">{formatFee(delivery.fee)}</dd>
                </div>
                <div className={`${SUM} font-bold`}>
                  <dt>Total</dt>
                  <dd className="text-price tabular-nums">{total}</dd>
                </div>
              </>
            ) : null}
          </dl>
        </section>
        <CheckoutForm
          // Next keeps the form as it draws the page again, and what one shopper typed is never another's.
          key={customer.id}
          defaults={defaults}
          finished={finishedSections(address, customer.email)}
          initialLookup={initialLookup}
          states={STATE_CHOICES}
          account={account}
          labels={canPay && !noOrder ? { pay: `Pay ${total}`, place: "Place order" } : null}
          noOrder={isFree ? customerMessage("nothing_to_pay") : noOrder}
          noCash={isFree ? null : noCash}
          delivery={delivery ? { name: delivery.name, fee: formatFee(delivery.fee) } : null}
          choices={{
            online: offers(RAZORPAY) ? "A secure payment window opens over this page." : null,
            onlineClosed,
            cod: offers(CASH_ON_DELIVERY) ? `Pay ${total} in cash when the parcel comes.` : null,
            codFee: "No extra fee",
          }}
          codBeforePin={codBeforePin(cash, !paymentOpen)}
          paymentOpen={paymentOpen}
          payingIn={payingIn}
          pauseNotice={pauseNotice}
          agreement={<Agreement />}
          turnstile={siteKey ? { siteKey, action: COD_TURNSTILE_ACTION } : null}
        >
          {/* The bag that this page was drawn from. The browser may hold another by the time of a press,
              which another tab filled, and this page never pays for that one (ADR 0203). */}
          <input type="hidden" name="bag" value={bag.id} />
          {/* The total this page shows. Place order sends it, and the store refuses the order when
              the bag comes to another (ADR 0100). */}
          {due === null ? null : <input type="hidden" name="total" value={due} />}
        </CheckoutForm>
      </div>
    </div>
  )
}

/** What ordering agrees to. The checkout shows no footer, so these are its way to the terms. */
function Agreement() {
  return (
    <>
      By ordering you agree to the{" "}
      <Link href={POLICY_LINKS.terms.href} className={`${tallSmallLink} font-bold`}>
        terms of sale
      </Link>{" "}
      and the{" "}
      <Link
        href={{ ...POLICY_LINKS["delivery-and-returns"].href, hash: "returns" }}
        className={`${tallSmallLink} font-bold`}
      >
        returns policy
      </Link>
      .
    </>
  )
}
