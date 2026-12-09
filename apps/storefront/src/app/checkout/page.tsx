import { INDIAN_STATES, RAZORPAY, customerMessage, formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CheckoutForm } from "@/components/commerce/checkout-form"
import { ChoiceCard } from "@/components/ui/choice"
import { recheckSessionPath } from "@/lib/auth-return-path"
import { waysToPay } from "@/lib/cash"
import { checkoutChoice, finishedSections } from "@/lib/checkout"
import { pieces } from "@/lib/copy"
import { readCheckout, readPayments } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { formatFee, orderTotal } from "@/lib/delivery"
import { pageContainer } from "@/lib/layout"

// A checkout belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Check out", robots: { index: false, follow: false } }

// A row of the order's sums: its name at the left, and its amount at the right.
const SUM = "flex flex-wrap items-baseline justify-between gap-x-4 py-3"

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The checkout: who is signed in, what the bag holds, a form for the address, and how to pay. */
export default async function CheckoutPage() {
  // Three reads that don't wait for each other.
  const reads = [readCheckout(), readDelivery(), readPayments()] as const
  const [checkout, delivery, payments] = await Promise.all(reads)
  // Checking out needs an account, and something to buy.
  if (!checkout) redirect(recheckSessionPath("/checkout"))
  const { customer, bag, address, saved } = checkout
  if (!bag || bag.count === 0) redirect("/bag")
  const { account, defaults } = checkoutChoice(address, customer, saved)

  // What the order comes to, or null when Medusa offers no way to deliver it.
  const due = delivery ? orderTotal(bag.subtotal, delivery.fee) : null
  const total = due === null ? null : formatINR(due)
  const ways = due === null ? [] : waysToPay(payments, due)
  const canPay = ways.length > 0
  // The region takes cash, and this order is too large for it.
  const isOverLimit = canPay && ways.length < payments.length
  return (
    <div className={`${pageContainer} py-12`}>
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
          defaults={defaults}
          finished={finishedSections(address, customer.email)}
          states={INDIAN_STATES}
          account={account}
          labels={canPay ? { pay: `Pay ${total}`, place: "Place order" } : null}
        >
          {canPay ? (
            <fieldset
              className="min-w-0"
              aria-describedby={isOverLimit ? "payment-limit" : undefined}
            >
              <legend>
                <h2 className="text-h3">Payment</h2>
              </legend>
              {/* The total this page shows. Place order sends it, and the store refuses the order
                  when the bag comes to another (ADR 0100). */}
              {due === null ? null : <input type="hidden" name="total" value={due} />}
              {isOverLimit ? (
                <p id="payment-limit" className="mt-2 text-dust">
                  {customerMessage("order_over_limit")}
                </p>
              ) : null}
              <div className="mt-4 flex flex-col gap-3">
                {ways.map(({ id, choice }, index) => (
                  <ChoiceCard
                    key={id}
                    name="payment"
                    value={id}
                    defaultChecked={index === 0}
                    data-online={id === RAZORPAY ? "" : undefined}
                  >
                    <span>
                      <span className="block font-bold">{choice}</span>
                      <span className="mt-1 block text-small text-dust">
                        {id === RAZORPAY
                          ? "A secure payment window opens over this page."
                          : `Pay ${total} in cash when the parcel comes.`}
                      </span>
                    </span>
                  </ChoiceCard>
                ))}
              </div>
            </fieldset>
          ) : (
            <div>
              <h2 className="text-h3">Payment</h2>
              <p className="mt-4">We can&apos;t take an order for this bag just now.</p>
            </div>
          )}
        </CheckoutForm>
      </div>
    </div>
  )
}
