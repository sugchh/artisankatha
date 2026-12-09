"use client"

import { RAZORPAY } from "@artisankatha/shared"
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type SubmitEvent,
} from "react"

import { AddressFields } from "@/components/commerce/address-fields"
import { loadRazorpay, openRazorpay } from "@/components/commerce/razorpay-window"
import { SubmitButton } from "@/components/commerce/submit-button"
import { ActionFailure } from "@/components/feedback/action-failure"
import { ErrorSummary } from "@/components/feedback/error-summary"
import { rowButton } from "@/components/ui/button-variants"
import { Checkbox, ChoiceCard } from "@/components/ui/choice"
import { TextField, type FieldSpec } from "@/components/ui/form-fields"
import {
  useAnswerOfThisVisit,
  useFocusOnAnswer,
  useGuardedActionState,
  type GuardFailure,
} from "@/lib/action-state"
import {
  ADDRESS_FIELD_NAMES,
  addressValuesOf,
  type AddressFieldName,
  type AddressValues,
} from "@/lib/addresses"
import { finishPayment, startPayment, type PaymentState } from "@/lib/actions/checkout"
import type { CheckoutAccount, SavedChoice } from "@/lib/checkout"
import type { Claim, Handoff } from "@/lib/razorpay"

// Every field's id starts with the form's.
const FORM = "checkout"

/** The mobile number: "+91" in a khadi cell of its own, then the ten digits. */
const CONTACT_PHONE: FieldSpec<"phone"> = {
  name: "phone",
  label: "Mobile number",
  autoComplete: "tel-national",
  type: "tel",
  inputMode: "numeric",
  prefix: "+91",
  digits: true,
  help: "10 digits. For the courier, if they need to reach you.",
}
const NONE: ReadonlySet<AddressFieldName> = new Set()

// What the page says under the button, by where an online payment stands.
const WORDS = {
  ready: null,
  opening: "Opening the payment window.",
  paying: "Pay in the window over this page. If it's gone, press Pay to open it again.",
  closed: "You closed the payment window, so nothing is ordered. Press Pay to open it again.",
  blocked:
    "The payment window didn't open, so nothing is ordered. Try again, or choose cash on delivery.",
  confirming: "Confirming your payment. Keep this page open.",
  unconfirmed:
    "Razorpay doesn't show your payment yet. Press Pay again: if the money is there, that places your order, and you pay nothing more.",
  changed:
    "Your bag changed while you paid. Keep Razorpay's message, and ask us about this payment before you pay again.",
} as const
type Step = keyof typeof WORDS

// Each of these brings the shopper back from the window, so the focus goes to the button.
const BACK: readonly Step[] = ["closed", "blocked", "unconfirmed", "changed"]

/** A press that got no answer, or a page left open across a deploy: every field kept. */
const failedPay = (formData: FormData, failure: GuardFailure): PaymentState => ({
  ok: false,
  ...failure,
  fields: addressValuesOf(formData),
})

export type CheckoutFormProps = Readonly<{
  /** What the fields hold as the page opens: the address the cart keeps, or a new one's start. */
  defaults: AddressValues
  states: readonly Readonly<{ code: string; name: string }>[]
  /** Who is signed in, and their saved addresses: checking out needs an account. */
  account: CheckoutAccount
  /** The button's words for each way to pay, or null when the bag can't be ordered. */
  labels: Readonly<{ pay: string; place: string }> | null
  /** The ways to pay. */
  children?: ReactNode
}>

/** The checkout's form. One action takes cash and online, and a refusal comes back field by field. */
export function CheckoutForm({ defaults, states, account, labels, children }: CheckoutFormProps) {
  const [payment, payAction, paying] = useGuardedActionState(startPayment, null, failedPay)
  const answer = useAnswerOfThisVisit(payment)
  const [step, setStep] = useState<Step>("ready")
  // A transition sends an error of the server's to the checkout's error page.
  const [, startTransition] = useTransition()
  const button = useRef<HTMLButtonElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  // The chosen saved address, or null for a new one. Both are the island's, so a refusal keeps them.
  const [picked, setPicked] = useState(account.chosen)
  const [saveAddress, setSaveAddress] = useState(true)
  // A chosen address deleted since the page opened is gone from the page's next read, so the
  // choice goes to a new address.
  const chosen = account.saved.some(({ id }) => id === picked) ? picked : null
  // The fields changed since the last answer: their sentences go, and the list goes with the first.
  const [editedSince, setEditedSince] = useState<{
    answer: PaymentState
    names: ReadonlySet<AddressFieldName>
  }>({ answer: null, names: NONE })
  const edited = editedSince.answer === answer ? editedSince.names : NONE
  const markEdited = (name: AddressFieldName) =>
    setEditedSince((previous) => {
      const names = previous.answer === answer ? previous.names : NONE
      return names.has(name) ? previous : { answer, names: new Set([...names, name]) }
    })

  const refused = answer && !answer.ok ? answer : null
  const fields = refused?.fields ?? defaults
  const problems = ADDRESS_FIELD_NAMES.flatMap((name) => {
    const message = refused?.errors?.[name]
    return message && !edited.has(name) ? [[name, message] as const] : []
  })
  const errors: Partial<Record<AddressFieldName, string>> = Object.fromEntries(problems)
  // A new address's fields are hidden while a saved one is chosen, and the list links to none.
  const linksHidden = chosen !== null && problems.some(([name]) => name !== "phone")
  const listed =
    refused && problems.length > 0 && edited.size === 0 && !linksHidden ? refused : null
  // A refusal with no field to mark says so under the button.
  const failure = refused && !refused.errors ? refused : null
  const started = answer?.ok ? answer : null
  useFocusOnAnswer(summary, listed)

  useEffect(() => {
    if (BACK.includes(step)) button.current?.focus()
  }, [step])

  /** Razorpay's window says that the shopper paid. The server asks Razorpay itself. */
  function finish(claim: Claim) {
    setStep("confirming")
    startTransition(async () => {
      // A placed order opens its own page. Without one, the answer says why.
      setStep(await finishPayment(claim))
    })
  }

  /** Opens Razorpay's window over the page. One that closes after a payment keeps its words. */
  const openWindow = useEffectEvent((handoff: Handoff) => {
    setStep("paying")
    openRazorpay(handoff, finish, () => setStep((now) => (now === "paying" ? "closed" : now)))
  })

  // Paying online: the answer says what the window needs, once Razorpay's script is here.
  useEffect(() => {
    if (!started) return
    let current = true
    void loadRazorpay().then((loaded) => {
      if (!current) return
      if (loaded) openWindow(started.handoff)
      else setStep("blocked")
    })
    return () => {
      current = false
    }
  }, [started])

  /** The press of the button. Paying online fetches Razorpay's script while the server works. */
  function submit(event: SubmitEvent<HTMLFormElement>) {
    const online = new FormData(event.currentTarget).get("payment") === RAZORPAY
    if (online) void loadRazorpay()
    setStep(online ? "opening" : "ready")
  }

  const words = paying || started ? WORDS[step] : null
  return (
    <form
      action={payAction}
      onSubmit={submit}
      // The server says what is wrong with each field, in the store's words.
      noValidate
      aria-labelledby="checkout-heading"
      className="group/checkout flex flex-col gap-10"
    >
      {listed ? (
        <ErrorSummary id={FORM} heading={listed.message} problems={problems} summaryRef={summary} />
      ) : null}
      <section aria-labelledby="contact-heading">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="contact-heading" className="text-h3">
            Contact
          </h2>
          <p className="text-small text-dust">Signed in</p>
        </div>
        <p className="mt-4 mb-5">
          <span className="font-bold wrap-anywhere">{account.name}</span>
          <br />
          <EmailAddress email={account.email} />
        </p>
        <TextField
          spec={CONTACT_PHONE}
          id={`${FORM}-phone`}
          value={fields.phone}
          error={errors.phone}
          onChange={() => markEdited("phone")}
        />
      </section>
      <section aria-labelledby="address-heading" className="flex flex-col gap-4">
        <h2 id="address-heading" className="text-h3">
          Delivery address
        </h2>
        {account.saved.length > 0 ? (
          <SavedAddressChoice saved={account.saved} chosen={chosen} onChoose={setPicked} />
        ) : null}
        {/* While a saved address is chosen, a new one's fields stay in the form, hidden and disabled:
            they post nothing, and keep what was typed for a return to them. */}
        <fieldset hidden={chosen !== null} disabled={chosen !== null} className="min-w-0">
          <legend className="sr-only">A new address</legend>
          <div className="flex flex-col gap-5">
            <AddressFields
              id={FORM}
              values={fields}
              errors={errors}
              states={states}
              onEdit={markEdited}
            />
          </div>
        </fieldset>
        {chosen === null ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 has-checked:font-bold">
            <Checkbox
              name="save_address"
              checked={saveAddress}
              onChange={(event) => setSaveAddress(event.currentTarget.checked)}
            />
            Save to my addresses
          </label>
        ) : null}
      </section>
      {children}
      {labels ? (
        <div>
          <SubmitButton ref={button} disabled={step === "confirming"} className={rowButton()}>
            {/* The chosen way to pay decides which of the two the button says. */}
            <span className="hidden group-has-[[data-online]:checked]/checkout:inline">
              {labels.pay}
            </span>
            <span className="group-has-[[data-online]:checked]/checkout:hidden">
              {labels.place}
            </span>
          </SubmitButton>
          <div role="status" aria-atomic="true" className="mt-4 empty:mt-0">
            {failure ? (
              <ActionFailure failure={failure} />
            ) : words ? (
              <p className="rounded-sm bg-khadi p-4">{words}</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </form>
  )
}

/** The saved addresses as cards, each posting its id alone, then "A new address", which posts none. */
function SavedAddressChoice({
  saved,
  chosen,
  onChoose,
}: Readonly<{
  saved: readonly SavedChoice[]
  chosen: string | null
  onChoose: (id: string | null) => void
}>) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="sr-only">Where should we deliver?</legend>
      {saved.map(({ id, name, line }) => (
        <ChoiceCard
          key={id}
          name="address_id"
          value={id}
          checked={chosen === id}
          onChange={() => onChoose(id)}
        >
          <span className="min-w-0 wrap-anywhere">
            {/* An address made in Admin may have no name. */}
            {name ? <span className="block font-bold">{name}</span> : null}
            <span className="mt-1 block text-pretty first:mt-0">{line}</span>
          </span>
        </ChoiceCard>
      ))}
      <ChoiceCard
        name="address_id"
        value=""
        checked={chosen === null}
        onChange={() => onChoose(null)}
      >
        <span className="font-bold">A new address</span>
      </ChoiceCard>
    </fieldset>
  )
}

/** An email address that breaks before its "@" first, when it must break. */
function EmailAddress({ email }: Readonly<{ email: string }>) {
  const at = email.lastIndexOf("@")
  return (
    <span className="wrap-anywhere">
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </span>
  )
}
