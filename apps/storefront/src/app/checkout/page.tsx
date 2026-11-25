import { INDIAN_STATES, formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import type { ComponentProps } from "react"

import { CheckoutForm } from "@/components/commerce/checkout-form"
import { NAME_MAX } from "@/lib/account"
import { CITY_MAX, LINE_MAX } from "@/lib/address"
import { CASH_LIMIT, waysToPay } from "@/lib/cash"
import { readCheckout, readDelivery, readPayments } from "@/lib/data/checkout"
import { formatFee, orderTotal } from "@/lib/delivery"
import { pageContainer } from "@/lib/layout"
import { RAZORPAY } from "@/lib/payment"

// A checkout belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Check out", robots: { index: false, follow: false } }

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// A field's label: small and bold, above its field.
const LABEL = "block text-small font-bold"
// A field: cotton in a sutli edge, 52 px tall, with 16 px words so that a phone doesn't zoom in.
const FIELD =
  "mt-2 min-h-13 w-full min-w-0 rounded-sm border border-sutli bg-cotton px-4 py-2 text-body hover:border-dust"
// The line under a field that says what to type.
const HINT = "mt-2 text-small text-dust"
// The store's filled button: haldi, a pill, 52 px tall and as wide as its form.
const BUTTON =
  "inline-flex min-h-13 w-full items-center justify-center rounded-pill border border-transparent bg-haldi px-8 py-2 font-bold text-kajal hover:bg-haldi-press active:bg-haldi-press"
// A notice above the form: one bold sentence on a soft ground.
const NOTICE = "rounded-sm px-4 py-3 font-bold"
// A row of the order's sums: its name at the left, and its amount at the right.
const SUM = "flex flex-wrap items-baseline justify-between gap-x-4 py-3"
// A way to pay: the whole card is its radio's label. The chosen card's edge is a 2 px kajal line.
const CHOICE =
  "flex cursor-pointer gap-4 rounded-md border border-jute p-5 has-checked:border-kajal has-checked:outline-2 has-checked:-outline-offset-2 has-checked:outline-kajal"

// What the checkout says when it refuses. The address carries a key, and the page a sentence.
const REFUSALS: Readonly<Record<string, string>> = {
  address: "Check each field of the address, then try again.",
  delivery: "We can't deliver this bag just now. Try again in a little while.",
  order: "We couldn't place your order, and you owe nothing. Try again in a little while.",
  window:
    "The payment window didn't open, so nothing is ordered. Try again, or choose cash on delivery.",
}

type FieldProps = ComponentProps<"input"> & Readonly<{ label: string; name: string; hint?: string }>

/** One field of the form: its label above it, and under it a hint when it has one. */
function Field({ label, name, hint, ...input }: FieldProps) {
  const id = `checkout-${name}`
  const hintId = hint ? `${id}-hint` : undefined
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input id={id} name={name} required aria-describedby={hintId} className={FIELD} {...input} />
      {hint ? (
        <p id={hintId} className={HINT}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/** The checkout: who is signed in, what the bag holds, a form for the address, and how to pay. */
export default async function CheckoutPage({ searchParams }: Props) {
  // Three reads that don't wait for each other.
  const reads = [readCheckout(), readDelivery(), readPayments()] as const
  const [checkout, delivery, payments] = await Promise.all(reads)
  // Checking out needs an account, and something to buy.
  if (!checkout) redirect("/login")
  const { customer, bag, address } = checkout
  if (!bag || bag.count === 0) redirect("/bag")

  const { error } = await searchParams
  const refusal =
    typeof error === "string" && Object.hasOwn(REFUSALS, error) ? REFUSALS[error] : null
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
        <div>
          <h1 id="checkout-heading" className="text-h1">
            Check out
          </h1>
          <p className="mt-2 text-dust">Every field is needed.</p>
        </div>
        {refusal ? (
          <p id="checkout-refusal" role="alert" className={`${NOTICE} bg-rani-soft`}>
            {refusal}
          </p>
        ) : null}
        <section aria-labelledby="order-heading" className="rounded-md bg-khadi p-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="order-heading" className="text-h3">
              Your order
            </h2>
            <Link href="/bag" prefetch={false}>
              Edit bag
            </Link>
          </div>
          <dl className="mt-2 divide-y divide-jute">
            <div className={SUM}>
              <dt>{bag.count === 1 ? "1 piece" : `${bag.count} pieces`}</dt>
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
          buttonClass={BUTTON}
          label={
            canPay ? (
              <>
                {/* The chosen radio decides which of the two words the button says. */}
                <span className="hidden group-has-[[data-online]:checked]/checkout:inline">
                  Pay {total}
                </span>
                <span className="group-has-[[data-online]:checked]/checkout:hidden">
                  Place order
                </span>
              </>
            ) : null
          }
        >
          <section aria-labelledby="contact-heading">
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="contact-heading" className="text-h3">
                Contact
              </h2>
              <p className="text-small text-dust">Signed in</p>
            </div>
            <p className="mt-4 mb-5">
              <span className="font-bold">{customer.name}</span>
              <br />
              <span className="wrap-anywhere">{customer.email}</span>
            </p>
            <Field
              label="Mobile number"
              name="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              // Ten digits that start with 6 to 9, with +91, 91 or 0 in front if the shopper likes.
              pattern="(\+91|91|0)?[ \-]?[6-9]([ \-]?[0-9]){9}"
              title="10 digits, such as 98765 43210"
              maxLength={20}
              hint="10 digits. For the courier, if they need to reach you."
              defaultValue={address?.phone}
              autoFocus={error === "address"}
            />
          </section>
          <section aria-labelledby="address-heading" className="flex flex-col gap-5">
            <h2 id="address-heading" className="text-h3">
              Delivery address
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="First name"
                name="first_name"
                autoComplete="given-name"
                maxLength={NAME_MAX}
                defaultValue={address?.first_name}
              />
              <Field
                label="Last name"
                name="last_name"
                autoComplete="family-name"
                maxLength={NAME_MAX}
                defaultValue={address?.last_name}
              />
            </div>
            <div className="max-w-40">
              <Field
                label="PIN code"
                name="postal_code"
                inputMode="numeric"
                autoComplete="postal-code"
                pattern="[1-9][0-9]{5}"
                title="6 digits, such as 700019"
                maxLength={6}
                hint="6 digits."
                defaultValue={address?.postal_code}
              />
            </div>
            <Field
              label="City or district"
              name="city"
              autoComplete="address-level2"
              maxLength={CITY_MAX}
              defaultValue={address?.city}
            />
            <div>
              <label htmlFor="checkout-province" className={LABEL}>
                State
              </label>
              {/* A row of its own, so that a long name fits. A menu's words start 4 px in. */}
              <select
                id="checkout-province"
                name="province"
                autoComplete="address-level1"
                required
                defaultValue={address?.province ?? ""}
                className={`${FIELD} pl-3`}
              >
                <option value="">Choose state</option>
                {INDIAN_STATES.map((state) => (
                  <option key={state.code} value={state.code}>
                    {state.name}
                  </option>
                ))}
              </select>
            </div>
            <Field
              label="House, flat or building"
              name="address_1"
              autoComplete="address-line1"
              maxLength={LINE_MAX}
              defaultValue={address?.address_1}
            />
            <Field
              label="Street, area or locality"
              name="address_2"
              autoComplete="address-line2"
              maxLength={LINE_MAX}
              defaultValue={address?.address_2}
            />
          </section>
          {canPay ? (
            <fieldset
              className="min-w-0"
              aria-describedby={isOverLimit ? "payment-limit" : undefined}
            >
              <legend>
                <h2 className="text-h3">Payment</h2>
              </legend>
              {isOverLimit ? (
                <p id="payment-limit" className="mt-2 text-dust">
                  Cash on delivery is for orders up to {formatINR(CASH_LIMIT)}, so please pay online
                  for this one.
                </p>
              ) : null}
              <div className="mt-4 flex flex-col gap-3">
                {ways.map(({ id, choice }, index) => (
                  <label key={id} className={CHOICE}>
                    <input
                      type="radio"
                      name="payment"
                      value={id}
                      defaultChecked={index === 0}
                      data-online={id === RAZORPAY ? "" : undefined}
                      className="mt-0.5 size-5 shrink-0 accent-kajal"
                    />
                    <span>
                      <span className="block font-bold">{choice}</span>
                      <span className="mt-1 block text-small text-dust">
                        {id === RAZORPAY
                          ? "A secure payment window opens over this page."
                          : `Pay ${total} in cash when the parcel comes.`}
                      </span>
                    </span>
                  </label>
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
