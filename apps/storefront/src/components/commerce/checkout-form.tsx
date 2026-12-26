"use client"

import { REFUND_WORKING_DAYS, type PaymentProvider } from "@artisankatha/shared"
import { TriangleAlertIcon } from "lucide-react"
import { unstable_rethrow, useRouter } from "next/navigation"
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react"

import { AddressFields, PIN_PATTERN } from "@/components/commerce/address-fields"
import {
  DeliverySection,
  PaymentSection,
  type DeliveryWay,
  type PaymentChoices,
} from "@/components/commerce/checkout-sections"
import { FoldingSection } from "@/components/commerce/folding-section"
import { HOLD_SENTENCE_ID, HoldCountdown } from "@/components/commerce/hold-countdown"
import { loadRazorpay, openRazorpay } from "@/components/commerce/razorpay-window"
import { SubmitButton } from "@/components/commerce/submit-button"
import { TurnstileWidget } from "@/components/commerce/turnstile-widget"
import { ActionFailure } from "@/components/feedback/action-failure"
import { ErrorSummary } from "@/components/feedback/error-summary"
import { PAUSE_NOTICE_ID, PauseNotice } from "@/components/feedback/pause-notice"
import { breakBeforeAt } from "@/components/ui/break-before-at"
import { rowButton } from "@/components/ui/button-variants"
import { Checkbox, ChoiceCard } from "@/components/ui/choice"
import { TextField, type FieldSpec } from "@/components/ui/form-fields"
import { Notice } from "@/components/ui/notice"
import {
  guardCodeOf,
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
import {
  finishPayment,
  lookForPayment,
  startPayment,
  type PaymentState,
} from "@/lib/actions/checkout"
import type {
  CheckoutAccount,
  DeliveryLookupAnswer,
  FinishedSections,
  SavedChoice,
} from "@/lib/checkout"
import { confirmingPagePath } from "@/lib/confirming"
import { COD_CHECK_UNAVAILABLE, SECURITY_CHECK_UNAVAILABLE } from "@/lib/copy"
import { payingInsideLine, type InAppBrowser } from "@/lib/in-app-browser"
import { PAY_HOLD_NOTE } from "@/lib/payment-hold"
import type { Claim } from "@/lib/razorpay"

import { usePaymentHold, type Started } from "./use-payment-hold"
import { usePinLookup } from "./use-pin-lookup"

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

const SECTION_NAMES = ["contact", "address"] as const
type Section = (typeof SECTION_NAMES)[number]
type Refused = Extract<PaymentState, { ok: false }>

/**
 * The two sections a phone folds once the bag holds them. Each opens on an error in its fields, or on
 * a refusal of Pay that names none of them: a saved address gone, one that needs a change, or a PIN
 * code nobody serves. The address also stays open until its PIN code is answered as served, since
 * its PIN field is hidden while it is folded.
 */
const SECTIONS: Readonly<
  Record<
    Section,
    Readonly<{
      fields: readonly AddressFieldName[]
      refusals: readonly Refused["code"][]
      waitsForPin: boolean
    }>
  >
> = {
  contact: { fields: ["phone"], refusals: [], waitsForPin: false },
  address: {
    fields: ADDRESS_FIELD_NAMES.filter((name) => name !== "phone"),
    refusals: ["address_gone", "saved_address_refused", "unserviceable_pincode"],
    waitsForPin: true,
  },
}
const NO_SECTIONS: ReadonlySet<Section> = new Set()

/** The sections held open on a phone, and the answer of Pay they followed. */
type Held = Readonly<{ answer: PaymentState; sections: ReadonlySet<Section> }>

/** What was held stays open until the next answer, and through a refused one. An accepted one holds nothing. */
const heldFor = (held: Held, answer: PaymentState): ReadonlySet<Section> =>
  held.answer === answer || answer?.ok === false ? held.sections : NO_SECTIONS

// What the page says while the store confirms a payment the window handed back, and until the
// payment-confirming page opens, at once or once the browser is online again.
const CONFIRMING_WORDS = "Confirming your payment. Keep this page open."

// What the page says under the button, by where an online payment stands.
const WORDS = {
  ready: null,
  opening: "Opening the payment window.",
  paying: "Pay in the window over this page. If it's gone, press Pay to open it again.",
  // The window is gone, and the store is asked whether they paid all the same. The button says so.
  checking: null,
  closed:
    "You closed the payment window. If you haven't paid in another tab, press Pay to open it again.",
  confirming: CONFIRMING_WORDS,
  unconfirmed: CONFIRMING_WORDS,
  changed: `Your bag changed while you paid, so we're refunding that payment. It reaches your account within ${REFUND_WORKING_DAYS}. Check your bag, then pay again.`,
} as const
/** Razorpay's window didn't open: the store knows that nothing is ordered, or couldn't be asked. */
type Blocked = "blocked" | "unopened"
type Step = keyof typeof WORDS | Blocked

/** The words of a step. A window that didn't open names cash on delivery where the bag can have it. */
function wordsOf(step: Step, cashOffered: boolean): string | null {
  if (step !== "blocked" && step !== "unopened") return WORDS[step]
  const known = step === "blocked" ? ", so nothing is ordered" : ""
  const otherWay = cashOffered ? ", or choose cash on delivery" : ""
  return `The payment window didn't open${known}. Try again${otherWay}.`
}

// What these say holds only while the hold runs: once it has run out, the dialog says what happened.
const WHILE_HELD: readonly Step[] = ["opening", "paying", "closed"]

/** The id of what a payment came to, which describes Pay while money is going back. */
const OUTCOME_ID = "payment-outcome"

/** Pay's progressive form while the store confirms a payment the window handed back. */
const CONFIRMING = "Confirming payment"
/** And while a shopper who left the window, or came back to the page, waits to hear whether they paid. */
const CHECKING = "Checking payment"

/**
 * How long the confirm after Razorpay's window may take before the payment-confirming page takes
 * over (ADR 0138), and the look for a payment before the page gives Pay back (ADR 0203): ten seconds,
 * about as long as a person keeps their attention on a wait, and the store's deadline for a read.
 */
const CONFIRM_WAIT_MS = 10_000

/** Runs it once the browser says it is online, at once while it is. The cleanup stops the wait. */
function whenOnline(run: () => void): () => void {
  if (navigator.onLine) {
    run()
    return () => {}
  }
  window.addEventListener("online", run, { once: true })
  return () => window.removeEventListener("online", run)
}

/**
 * Opens a page of this site in the checkout's place, so Back never comes to a Pay whose payment is
 * already made.
 */
const openWhenOnline = (path: string) => whenOnline(() => window.location.replace(path))

/**
 * Has the store draw the page again, as a reload would, and says so once it has: the checkout of a bag
 * that is paid for goes to the payment-confirming page.
 */
function ReadAgain({ onRead }: Readonly<{ onRead: () => void }>) {
  const router = useRouter()
  const [, startTransition] = useTransition()
  const readAgain = useEffectEvent(() =>
    // One update, so Pay comes back together with the page that was drawn.
    startTransition(() => {
      router.refresh()
      onRead()
    })
  )
  useEffect(() => whenOnline(() => readAgain()), [])
  return null
}

/** A press that got no answer, or a page left open across a deploy: every field kept. */
const failedPay = (formData: FormData, failure: GuardFailure): PaymentState => ({
  ok: false,
  ...failure,
  fields: addressValuesOf(formData),
})

export type CheckoutFormProps = Readonly<{
  /** What the fields hold as the page opens: the address the cart keeps, or a new one's start. */
  defaults: AddressValues
  /** What the bag holds of each section, as a phone's folded cards say it. */
  finished: FinishedSections
  /** The answer for the PIN code the page opens with, read before the first paint, or null. */
  initialLookup: DeliveryLookupAnswer | null
  states: readonly Readonly<{ code: string; name: string }>[]
  /** Who is signed in, and their saved addresses: checking out needs an account. */
  account: CheckoutAccount
  /** The button's words for each way to pay, or null when the bag can't be ordered. */
  labels: Readonly<{ pay: string; place: string }> | null
  /** Why the bag can't be ordered, when the store knows more than that. */
  noOrder?: string | null
  /** Beside why paying online is closed: why the bag can't be paid for in cash either (ADR 0204). */
  noCash?: string | null
  /** The way to deliver and its fee, which the Delivery panel names, or null without one. */
  delivery: DeliveryWay | null
  /** The line under each way to pay, null for one the store's region doesn't offer, and cash's fee. */
  choices: PaymentChoices
  /** Why cash on delivery isn't offered before the PIN code is answered for the bag. */
  codBeforePin: string
  /** A payment of the shopper's is open, maybe for another bag, so cash's reason doesn't send them to Pay. */
  paymentOpen?: boolean
  /** Instagram or Facebook, while the shopper is in that app's own browser (ADR 0212), or null. */
  payingIn?: InAppBrowser | null
  /** Why nothing can be ordered just now, or null while ordering is open (ADR 0126). */
  pauseNotice: string | null
  /** What a press of the button agrees to, with its links, drawn by the server. */
  agreement: ReactNode
  /** Cash on delivery's security check: its site key and action, or null without a key (ADR 0135). */
  turnstile: Readonly<{ siteKey: string; action: string }> | null
  /** What the page adds to the ways to pay: the total it showed, which Place order sends. */
  children?: ReactNode
}>

/**
 * The checkout's form. One action takes cash and online, and a refusal comes back field by field.
 * A whole PIN code, or a saved address chosen, asks the backend about the bag's delivery there:
 * its answer fills in the city and the state, writes the Delivery panel and decides cash on
 * delivery, which waits for it. The answer under the PIN field is for the PIN code typed now,
 * never for one the shopper has moved on from.
 *
 * Pay's answer holds the pieces (ADR 0137): it opens Razorpay's window for the hold's seconds, and the hold
 * bar counts them down at the top of the page while Pay names the deadline as its description
 * (hold-countdown.tsx). A closed window leaves the hold, and the next press of Pay answers the same attempt
 * with the same deadline. Before the page says anything of a window that is gone, it asks the store whether
 * anybody paid all the same, as in another tab, and what became of it opens (ADR 0203). Once the
 * window hands back a payment, Pay says "Confirming payment" while the store confirms it, and the hold bar
 * stays, its count stopped. A placed order opens its page. A payment the store hasn't confirmed yet is never
 * a failure: the attempt's payment-confirming page takes the checkout's place and follows it until it is an
 * order (ADR 0138), when the confirm says it may still become one, gets no answer, meets a page left open
 * across a deploy, or is still out after ten seconds; without a connection, once the browser is online again.
 * A payment the attempt can't take gives Pay back, with what happens to the money. A shopper who comes back
 * to the page by Back may have paid meanwhile, so Pay waits, as "Checking payment", until the store has drawn
 * the page again (ADR 0196). The hold's life, its end and its dialog are use-payment-hold.tsx's. While
 * neither way to pay is open, the page says why for each, in place of both (ADR 0204).
 */
export function CheckoutForm({
  defaults,
  finished,
  initialLookup,
  states,
  account,
  labels,
  noOrder,
  noCash,
  delivery,
  choices,
  codBeforePin,
  paymentOpen = false,
  payingIn = null,
  pauseNotice,
  agreement,
  turnstile,
  children,
}: CheckoutFormProps) {
  const [payment, payAction, paying] = useGuardedActionState(startPayment, null, failedPay)
  const answer = useAnswerOfThisVisit(payment)
  // Next shows a checkout that was left as it was then, with its Pay, and a shopper whose payment window
  // opened here may have paid since. So a return has the store draw it again (ADR 0196).
  const [readAgain, setReadAgain] = useState<object | null>(null)
  const isReadAgain = useAnswerOfThisVisit(readAgain) !== null
  const isBack = Boolean(payment?.ok) && answer === null && !isReadAgain
  const [step, setStep] = useState<Step>("ready")
  // A transition sends an error of the server's to the checkout's error page.
  const [, startTransition] = useTransition()
  const button = useRef<HTMLButtonElement>(null)
  // What a press came to, under the button.
  const outcome = useRef<HTMLDivElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  // Why neither way to pay is open.
  const closedWords = useRef<HTMLParagraphElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [held, setHeld] = useState<Held>({ answer: null, sections: NO_SECTIONS })
  // The chosen saved address, or null for a new one. Both are the island's, so a refusal keeps them.
  const [picked, setPicked] = useState(account.chosen)
  const [saveAddress, setSaveAddress] = useState(true)
  // A chosen address deleted since the page opened is gone from the page's next read, so the
  // choice goes to a new address.
  const savedChoice = account.saved.find(({ id }) => id === picked) ?? null
  const chosen = savedChoice?.id ?? null
  // The delivery is for the chosen saved address's PIN code, or the one typed. Its answer speaks
  // for it alone: a refusal under the field as its error, a served PIN code as its help.
  const pins = usePinLookup({
    initialLookup,
    openingPin: defaults.postal_code,
    savedPin: savedChoice?.pincode ?? null,
    codBeforePin,
    online: choices.online !== null && !choices.onlineClosed,
  })
  const { view, way } = pins
  // While paying online is closed (ADR 0195), cash on delivery is the only way, and it waits for its PIN
  // code's answer. Until then nothing can be pressed, and with cash refused too, nothing is left to choose.
  const onlyCash = choices.online !== null && Boolean(choices.onlineClosed)
  const cashOffered = choices.cod !== null && view.cod.offered
  const noWayYet = onlyCash && !cashOffered
  const noWayToPay = noWayYet && view.answer !== null
  // Nothing to say of paying online while nobody can: it is closed to the shopper, or ordering is paused.
  const canPayOnline = choices.online !== null && !onlyCash && !pauseNotice
  const inAppLine = payingIn && canPayOnline ? payingInsideLine(payingIn, cashOffered) : null
  // Cash's reason sends the shopper to pay online only while they can (ADR 0204).
  const codAlone = view.answer?.codAlone
  const cod = paymentOpen && codAlone ? ({ offered: false, reason: codAlone } as const) : view.cod
  // The fields changed since the last answer: their sentences go, and the list goes with the first.
  const [editedSince, setEditedSince] = useState<{
    answer: PaymentState
    names: ReadonlySet<AddressFieldName>
  }>({ answer: null, names: NONE })
  const edited = editedSince.answer === answer ? editedSince.names : NONE
  const markEdited = (...changed: readonly AddressFieldName[]) =>
    setEditedSince((previous) => {
      const names = previous.answer === answer ? previous.names : NONE
      if (changed.every((name) => names.has(name))) return previous
      return { answer, names: new Set([...names, ...changed]) }
    })

  const refused = answer && !answer.ok ? answer : null
  // From the window's payment until the order's page or the payment-confirming page opens. Pay is
  // turned off meanwhile, still focusable.
  const confirming = step === "confirming" || step === "unconfirmed"
  // From a press to its answer, and while the store confirms a payment, the form keeps what was sent.
  const waiting = paying || confirming
  // What was typed outlives the visit, where the answer's words don't: Next shows a page that was left again,
  // and React writes a default that has changed into its fields.
  const fields = payment?.fields ?? defaults
  const problems = ADDRESS_FIELD_NAMES.flatMap((name) => {
    const message = refused?.errors?.[name]
    return message && !edited.has(name) ? [[name, message] as const] : []
  })
  const errors: Partial<Record<AddressFieldName, string>> = Object.fromEntries(problems)
  // A new address's fields are hidden while a saved one is chosen, and the list links to none.
  const linksHidden = chosen !== null && problems.some(([name]) => name !== "phone")
  const listed =
    refused && problems.length > 0 && edited.size === 0 && !linksHidden ? refused : null
  // A refusal with no field to mark says so under the button, while there is one.
  const failure = refused && !refused.errors && !noWayToPay ? refused : null
  const started = answer?.ok ? answer : null
  const paymentHold = usePaymentHold({
    started,
    way,
    confirming,
    email: account.email,
    form,
    pay: button,
  })
  // Pay is turned off while the store is asked whether they paid. Once the hold has run out the dialog
  // offers to pay again, and that press looks for a payment by itself (ADR 0196).
  const isAsking = step === "checking" && started !== null && !paymentHold.lapsed
  const checking = isBack || isAsking
  // Pay's description: the hold's deadline while it runs.
  const holdSaid = paymentHold.holding && !paymentHold.lapsed ? HOLD_SENTENCE_ID : undefined
  const payDescribedBy = step === "changed" && !paying ? OUTCOME_ID : holdSaid
  // The payment-confirming page of the attempt whose payment the window handed back.
  const confirmingPage = confirming && started ? confirmingPagePath(started.attempt.id) : null
  useFocusOnAnswer(summary, listed)
  // A press that left no way to pay took its button away, so the focus goes to why, as the press's answer:
  // with the refusal, or with the lookup after it, unless the shopper has gone on in the form by then. From
  // there on the reasons can come and go, as with another PIN code, and the focus is the shopper's.
  const isClosed = noWayToPay || labels === null
  // A refusal whose place the reasons took. It stands under the button again once another PIN code is typed,
  // and is no new answer then, so neither the page nor the focus goes to it.
  const [replaced, setReplaced] = useState<Refused | null>(null)
  if (refused && isClosed && replaced !== refused) setReplaced(refused)
  const wentOn = useRef(false)
  const lastAnswered = useRef<Refused | null>(null)
  useEffect(() => {
    const isAnswer = refused !== lastAnswered.current
    lastAnswered.current = refused
    if (refused && isClosed && (isAnswer || !wentOn.current)) closedWords.current?.focus()
  }, [isClosed, refused])

  // The page is drawn again after a refused press, but what it knows of cash is as old as the PIN code's
  // lookup. While cash is the only way left, the lookup runs again, so a page that the press left with no way
  // to pay says so, as it does when it opens (ADR 0204).
  const askCashAgain = useEffectEvent(() => {
    if (onlyCash && cashOffered) askDelivery(pins.pin, "cod")
  })
  useEffect(() => {
    if (refused && !refused.errors) askCashAgain()
  }, [refused])

  // A phone folds a section the bag holds as the page opens and when a press of Pay is accepted.
  // Something to fix opens it, and so do Change and a press that found it open, until the next
  // accepted press (ADR 0097).
  // Neither a return to the page nor the end of a refusal's words folds one, since its fields may hold
  // another address than the card says.
  const lastRefusal = payment && !payment.ok ? payment : null
  const heldNow = heldFor(held, payment)
  const hold = (...opened: readonly Section[]) =>
    setHeld((previous) => ({
      answer: payment,
      sections: new Set([...heldFor(previous, payment), ...opened]),
    }))
  // On a return after a press, the page can say other details than this form holds, which another tab gave the
  // bag. Both sections open then, so a card never says another address or number than Pay here sends.
  const bagHolds = JSON.stringify(finished)
  const bagHeld = useRef(bagHolds)
  const openIfElsewhere = useEffectEvent(() => {
    const isReturn = payment !== null && answer === null && !paying
    if (isReturn && bagHeld.current !== bagHolds) hold(...SECTION_NAMES)
    bagHeld.current = bagHolds
  })
  useEffect(() => openIfElsewhere(), [bagHolds])
  // An accepted press folds nothing until its payment window is open, so the page moves under it. A
  // section that the press found folded stays so, and the words under Pay stay in view.
  const windowOpening = started !== null && !paying && step === "opening"
  const pinServed = view.answer !== null && !view.unserved
  const opens = (section: Section) =>
    (windowOpening ? held.sections : heldNow).has(section) ||
    SECTIONS[section].fields.some((name) => lastRefusal?.errors?.[name]) ||
    (lastRefusal !== null && SECTIONS[section].refusals.includes(lastRefusal.code)) ||
    (SECTIONS[section].waitsForPin && !pinServed)
  // What each folded section's card says, or null for a section that shows open.
  const cards: Readonly<Record<Section, readonly string[] | null>> = {
    contact: opens("contact") ? null : finished.contact,
    address: opens("address") || finished.address === null ? null : [finished.address],
  }

  // A shopper who comes back from the window has the focus on the button (ADR 0194): as the store is asked
  // about a window that is gone, and once the confirm of its payment gives Pay back. What the store says of a
  // window that is gone leaves the focus where the shopper has it by then (ADR 0203).
  const stepBefore = useRef<Step>("ready")
  useEffect(() => {
    const isConfirmed = step === "changed" && stepBefore.current === "confirming"
    stepBefore.current = step
    if (step === "checking" || isConfirmed) button.current?.focus()
  }, [step])

  const said = wordsOf(step, cashOffered)
  const words =
    (paying || started) && !(paymentHold.lapsed && WHILE_HELD.includes(step)) ? said : null
  // What stands under the button comes into view as it appears, since on a phone the button can be at the
  // foot of the screen (ADR 0204), and again once the press is accepted, as the hold bar takes its place at
  // the top of the page. The page moves in one step, which is no motion, and the focus stays.
  const outcomeNow = failure ?? (words ? step : null)
  useEffect(() => {
    if (outcomeNow === null || outcomeNow === replaced) return
    outcome.current?.scrollIntoView({ block: "nearest" })
  }, [outcomeNow, replaced, started])

  // The payment-confirming page takes over a payment the store hasn't confirmed: as soon as the
  // confirm says so, and after the wait while the confirm is still out.
  useEffect(() => {
    if (confirmingPage === null) return
    if (step === "unconfirmed") return openWhenOnline(confirmingPage)
    let stopWaiting = () => {}
    const timer = window.setTimeout(() => {
      stopWaiting = openWhenOnline(confirmingPage)
    }, CONFIRM_WAIT_MS)
    return () => {
      window.clearTimeout(timer)
      stopWaiting()
    }
  }, [step, confirmingPage])

  // React resets the form in the commit that lands Pay's answer, which puts every radio and box
  // back as the page first drew it. Drawing the form again before the paint puts back the address,
  // the Save box and the way to pay that the shopper chose.
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  useLayoutEffect(() => {
    if (payment) redraw()
  }, [payment])

  /**
   * Asks the backend about the bag's delivery to a whole PIN code, for a way to pay. A PIN code
   * asked while the address is open holds it open until the next accepted press, so its answer
   * never folds the section under the shopper. While Pay waits nothing is asked, so the answer
   * judges what was sent.
   */
  function askDelivery(pincode: string, provider: PaymentProvider) {
    if (waiting || !PIN_PATTERN.test(pincode)) return
    if (cards.address === null) hold("address")
    pins.ask(pincode, provider)
  }

  /** A saved address, or a new one by its id's null: its PIN code is asked about. */
  function chooseAddress(id: string | null) {
    if (waiting) return
    setPicked(id)
    const next = account.saved.find((saved) => saved.id === id)
    askDelivery(next ? next.pincode : pins.typedPin, way)
  }

  /**
   * Razorpay's window says that the shopper paid: the hold is over for them, and the server confirms
   * the payment through its attempt, asking Razorpay itself.
   */
  function finish(paid: Started, claim: Claim) {
    paymentHold.paid(paid)
    setStep("confirming")
    startTransition(async () => {
      try {
        // A placed order opens its own page. Without one, the answer says why.
        setStep(await finishPayment(paid.attempt.id, claim))
      } catch (error) {
        // No answer, or a page left open across a deploy: the payment is Razorpay's either way.
        if (guardCodeOf(error) === null) throw error
        setStep("unconfirmed")
      }
    })
  }

  /**
   * Razorpay's window is gone, and handed no payment back. The shopper may have paid all the same, so the
   * store is asked before the page says so (ADR 0203). What became of a payment opens its own page, also when
   * the answer comes after the wait.
   */
  function askStore(paying: Started, gone: "closed" | "blocked") {
    const unknown = gone === "closed" ? "closed" : "unopened"
    // An answer that comes once the shopper has pressed Pay again says nothing.
    const say = (became: Step) =>
      setStep((now) => (now === "checking" || now === unknown ? became : now))
    setStep("checking")
    const wait = window.setTimeout(() => say(unknown), CONFIRM_WAIT_MS)
    startTransition(async () => {
      try {
        const became = await lookForPayment(paying.attempt.id)
        if (became === "changed") paymentHold.paid(paying)
        say(became === "changed" ? became : became === "unpaid" ? gone : unknown)
      } catch (error) {
        // The page of what became of the payment opens. Everything else is no answer: no connection, a page
        // left open across a deploy, or the edge's word for a storefront that is starting again.
        unstable_rethrow(error)
        say(unknown)
      } finally {
        window.clearTimeout(wait)
      }
    })
  }

  /** Opens Razorpay's window over the page. One that closes after a payment keeps its words. */
  const openWindow = useEffectEvent((paying: Started) => {
    setStep("paying")
    let isPaid = false
    openRazorpay(
      paying.handoff,
      paying.attempt.seconds_left,
      (claim) => {
        isPaid = true
        finish(paying, claim)
      },
      () => {
        if (!isPaid) askStore(paying, "closed")
      }
    )
  })
  const windowBlocked = useEffectEvent((paying: Started) => askStore(paying, "blocked"))

  // Paying online: the answer says what the window needs, once Razorpay's script is here. An answer
  // whose hold has no whole second left opens nothing, and runs out at once into the dialog.
  useEffect(() => {
    if (!started || started.attempt.seconds_left === 0) return
    let current = true
    void loadRazorpay().then((loaded) => {
      if (!current) return
      if (loaded) openWindow(started)
      else windowBlocked(started)
    })
    return () => {
      current = false
    }
  }, [started])

  /**
   * The shopper changed a field, or the focus moved in the form. The words of a press's answer take it by
   * themselves, so those under the button don't count.
   */
  function goOn(event: SyntheticEvent<HTMLFormElement>) {
    if (!outcome.current?.contains(event.target as Node)) wentOn.current = true
  }

  /**
   * The press of the button, or Enter in a field. Paying online fetches Razorpay's script while the
   * server works. Pay turned off asks nothing.
   */
  function submit(event: FormEvent<HTMLFormElement>) {
    if (confirming || checking) {
      event.preventDefault()
      return
    }
    wentOn.current = false
    // What the press finds open stays open, unless its answer accepts it.
    hold(...SECTION_NAMES.filter((section) => cards[section] === null))
    const online = way === "razorpay"
    if (online) void loadRazorpay()
    setStep(online ? "opening" : "ready")
  }

  // The chosen way to pay decides which of the two the button says.
  const label = labels ? (
    <>
      <span className="hidden group-has-[[data-online]:checked]/checkout:inline">{labels.pay}</span>
      <span className="group-has-[[data-online]:checked]/checkout:hidden">{labels.place}</span>
    </>
  ) : null
  return (
    <form
      ref={form}
      action={payAction}
      onSubmit={submit}
      onFocus={goOn}
      onChange={goOn}
      // The server says what is wrong with each field, in the store's words.
      noValidate
      aria-labelledby="checkout-heading"
      className="group/checkout flex flex-col gap-10"
    >
      {isBack ? <ReadAgain onRead={() => setReadAgain({})} /> : null}
      {listed ? (
        <ErrorSummary id={FORM} heading={listed.message} problems={problems} summaryRef={summary} />
      ) : null}
      <FoldingSection
        labelledBy="contact-heading"
        label="Contact"
        heardAs="contact"
        lines={cards.contact}
        onOpen={() => hold("contact")}
      >
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="contact-heading" className="text-h3">
            Contact
          </h2>
          <p className="text-small text-dust">Signed in</p>
        </div>
        <p className="mt-4 mb-5">
          <span className="font-bold wrap-anywhere">{account.name}</span>
          <br />
          <span className="wrap-anywhere">{breakBeforeAt(account.email)}</span>
        </p>
        <TextField
          spec={CONTACT_PHONE}
          id={`${FORM}-phone`}
          value={fields.phone}
          error={errors.phone}
          readOnly={waiting}
          onChange={() => markEdited("phone")}
        />
      </FoldingSection>
      <FoldingSection
        labelledBy="address-heading"
        label="Deliver to"
        heardAs="delivery address"
        lines={cards.address}
        onOpen={() => hold("address")}
        // Two folded cards stand 12 px apart, as one list.
        className={cards.contact && cards.address ? "max-md:-mt-7" : undefined}
      >
        <div className="flex flex-col gap-4">
          <h2 id="address-heading" className="text-h3">
            Delivery address
          </h2>
          {account.saved.length > 0 ? (
            <SavedAddressChoice
              saved={account.saved}
              chosen={chosen}
              readOnly={waiting}
              // A choice made while Pay waits goes back to the one sent.
              onChoose={chooseAddress}
            />
          ) : null}
          {/* While a saved address is chosen, a new one's fields stay in the form, hidden and
              disabled: they post nothing, and keep what was typed for a return to them. */}
          <fieldset hidden={chosen !== null} disabled={chosen !== null} className="min-w-0">
            <legend className="sr-only">A new address</legend>
            <div className="flex flex-col gap-5">
              <AddressFields
                id={FORM}
                values={fields}
                errors={errors}
                states={states}
                lookup={pins.typedLookup}
                pin={pins.typedPin}
                pinNote={view.note}
                pinError={view.error}
                readOnly={waiting}
                onEdit={markEdited}
                onPinChange={(value) => {
                  pins.type(value)
                  askDelivery(value, way)
                }}
              />
            </div>
          </fieldset>
          <p className="text-small text-dust">The invoice goes to this address too.</p>
          {chosen === null ? (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 has-checked:font-bold">
              <Checkbox
                name="save_address"
                checked={saveAddress}
                aria-readonly={waiting || undefined}
                onChange={(event) => {
                  if (!waiting) setSaveAddress(event.currentTarget.checked)
                }}
              />
              Save to my addresses
            </label>
          ) : null}
        </div>
      </FoldingSection>
      <DeliverySection view={view} checking={pins.checking} delivery={delivery} />
      {labels ? (
        <>
          {noWayToPay ? null : (
            <PaymentSection
              choices={choices}
              cod={cod}
              way={way}
              inAppLine={inAppLine}
              onChoose={(provider) => {
                // A choice made while Pay waits goes back to the one sent.
                if (waiting) return
                pins.choose(provider)
                // Cash on delivery has a courier's answer of its own.
                if (provider === "cod") askDelivery(pins.pin, "cod")
                // Back to paying online after the hold ran out: the dialog says so.
                else paymentHold.onChooseOnline()
              }}
              codCheck={
                // While ordering is paused nothing can be placed, so nothing is checked. The widget
                // loads Cloudflare's script once it is drawn, so only when cash is chosen (ADR 0135).
                turnstile && !pauseNotice ? (
                  <TurnstileWidget
                    siteKey={turnstile.siteKey}
                    action={turnstile.action}
                    unavailable={
                      onlyCash || paymentOpen ? SECURITY_CHECK_UNAVAILABLE : COD_CHECK_UNAVAILABLE
                    }
                  />
                ) : null
              }
            >
              {children}
            </PaymentSection>
          )}
          <div>
            {noWayToPay ? (
              <>
                <h2 className="text-h3">Payment</h2>
                {pauseNotice ? (
                  <div className="mt-4">
                    <PauseNotice notice={pauseNotice} />
                  </div>
                ) : (
                  <p ref={closedWords} tabIndex={-1} className="mt-4">
                    {bothReasons(choices.onlineClosed, codAlone)}
                  </p>
                )}
              </>
            ) : noWayYet && !pauseNotice ? (
              // Cash on delivery's own line says that the PIN code decides it.
              <button
                type="button"
                aria-disabled="true"
                aria-describedby={`${FORM}-cod-reason`}
                className={rowButton()}
              >
                {label}
              </button>
            ) : pauseNotice ? (
              // No button submits the form, so neither a press nor Enter in a field sends anything.
              <div className="flex flex-col gap-3">
                <PauseNotice id={PAUSE_NOTICE_ID} notice={pauseNotice} />
                <button
                  type="button"
                  aria-disabled="true"
                  aria-describedby={PAUSE_NOTICE_ID}
                  className={rowButton()}
                >
                  {label}
                </button>
              </div>
            ) : (
              <>
                {/* The hold and the terms, above Pay (DESIGN.md, Buy bar): the hold while paying
                      online is the choice. */}
                <p className="mb-3 text-small text-dust">
                  <span className="hidden group-has-[[data-online]:checked]/checkout:inline">
                    {`${PAY_HOLD_NOTE} `}
                  </span>
                  {agreement}
                </p>
                <SubmitButton
                  ref={button}
                  waiting={checking ? CHECKING : CONFIRMING}
                  busy={confirming || checking}
                  aria-disabled={confirming || checking || undefined}
                  aria-describedby={payDescribedBy}
                  className={rowButton()}
                >
                  {label}
                </SubmitButton>
              </>
            )}
            <div
              ref={outcome}
              role="status"
              aria-atomic="true"
              className="mt-4 scroll-mb-4 empty:mt-0"
            >
              {failure ? (
                <ActionFailure failure={failure} background={failure === replaced} />
              ) : words && step === "changed" ? (
                // Money is going back: a warning, as a changed bag's notice is.
                <Notice kind="warning" role={undefined}>
                  <TriangleAlertIcon size={20} aria-hidden="true" focusable="false" />
                  <span id={OUTCOME_ID}>{words}</span>
                </Notice>
              ) : words ? (
                <p className="rounded-sm bg-khadi p-4">{words}</p>
              ) : null}
            </div>
            {started && paymentHold.holding ? (
              <HoldCountdown
                key={started.attempt.id}
                attempt={started.attempt}
                stopped={confirming}
                onLapse={paymentHold.onLapse}
              />
            ) : null}
            {paymentHold.dialog}
          </div>
        </>
      ) : (
        <div>
          <h2 className="text-h3">Payment</h2>
          <p ref={closedWords} tabIndex={-1} className="mt-4">
            {bothReasons(noOrder ?? "We can't take an order for this bag just now.", noCash)}
          </p>
        </div>
      )}
    </form>
  )
}

/** Why neither way to pay is open: paying online's words, then cash's, as their cards would stand. */
const bothReasons = (...reasons: readonly (string | null | undefined)[]) =>
  reasons.filter(Boolean).join(" ")

/** The saved addresses as cards, each posting its id alone, then "A new address", which posts none. */
function SavedAddressChoice({
  saved,
  chosen,
  readOnly,
  onChoose,
}: Readonly<{
  saved: readonly SavedChoice[]
  chosen: string | null
  /** The choice keeps the one sent, and says so. */
  readOnly: boolean
  onChoose: (id: string | null) => void
}>) {
  return (
    <fieldset
      role="radiogroup"
      aria-readonly={readOnly || undefined}
      className="flex min-w-0 flex-col gap-3"
    >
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
