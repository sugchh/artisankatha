"use client"

import {
  CircleAlertIcon,
  InfoIcon,
  MapPinIcon,
  TriangleAlertIcon,
  TruckIcon,
  type LucideIcon,
} from "lucide-react"
import { useId, useRef } from "react"
import { useFormStatus } from "react-dom"

import { FailureWords } from "@/components/feedback/action-failure"
import { CheckingDelivery } from "@/components/feedback/checking-delivery"
import { buttonVariants } from "@/components/ui/button-variants"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"
import { smallNoticeClasses, type NoticeKind } from "@/components/ui/notice"
import {
  failureKind,
  isConnectionFailure,
  useFocusOnAnswer,
  useGuardedActionState,
  type GuardFailure,
} from "@/lib/action-state"
import { checkDelivery, type DeliveryCheckState } from "@/lib/actions/delivery-check"

// The delivery check on a piece's page (DESIGN.md, Panels): a khadi panel, padded 20 px, asking
// "When will it reach you?" over the PIN code's field, with a map pin inside it, and an outline
// Check as tall as the field. Check goes under the field when the row can't leave the field 10rem:
// beside it on a 360 px phone, under it at 320 px or with the text enlarged.
// The answer comes from the check's Server Function, words and all, in a status region under the
// row that is there before any answer. While the check runs, Check keeps its look, busy, and the
// answer's place says "Checking delivery to 700029" in a dashed jute box, so nothing in the row
// moves; below 768 px the box and the answers are two lines tall at least, so the panel keeps its
// height as the answer lands. A PIN code nobody serves marks the field, with the answer as its
// reason, since it is the one answer that asks for another PIN code; a PIN code off the rule is the
// field's own error, and the focus goes back to the field. The panel's errors take kajal words on
// rani-soft: rani words never sit on khadi; the field's error is 12 px under the row, as every
// answer is, its words in Small 700 after a 16 px rani alert. A page left open across a deploy, or
// a check that got no answer, answers in the answer's place with the PIN code kept, and a check
// that got no answer takes the focus. The field keeps no PIN code between pages.

/** A press that got no answer, or a page left open across a deploy: the PIN code typed is kept. */
const failedCheck = (formData: FormData, failure: GuardFailure): DeliveryCheckState => ({
  ok: false,
  ...failure,
  pincode: String(formData.get("pincode") ?? ""),
})

// An answer is a small notice of its tone, with its icon: a served PIN code shows the truck on
// neem-soft, one without cash on delivery a heads-up on haldi-soft, a refusal the alert on
// rani-soft, and a plain answer stands on cotton inside the khadi panel. A notice's edge is
// transparent until forced colours draw it; the waiting box's is jute.
const ICONS: Readonly<Record<NoticeKind, LucideIcon>> = {
  success: TruckIcon,
  warning: TriangleAlertIcon,
  danger: CircleAlertIcon,
  info: InfoIcon,
}
const ICON = {
  size: 20,
  className: "size-5 shrink-0",
  "aria-hidden": true,
  focusable: "false",
} as const
// A box's words wrap inside it, and go under the icon once they can't have 8rem beside it.
const WORDS = "min-w-0 grow basis-32 wrap-anywhere"
// Below 768 px the waiting box and every answer are two lines of Small tall at least, so the panel
// keeps its height as the answer takes the waiting box's place.
const TWO_LINES = "max-md:min-h-[calc(4rem+2px)]"

// The field's words start after the map pin. Its placeholder is in Body; the digits typed are in
// 500 with the digits' tracking, as every digit field's are.
const FIELD = `${inputStyles} pl-11 not-placeholder-shown:font-medium not-placeholder-shown:tracking-digits`
const CHECK = buttonVariants({ variant: "outline", size: "field" })

/** Check, which keeps its look while the check runs. A second press sends nothing. */
function CheckButton() {
  const { pending } = useFormStatus()
  return (
    <button type="submit" aria-busy={pending || undefined} className={CHECK}>
      Check
    </button>
  )
}

/** The answer under the row, or the check on its way. Inside the form, so it reads its status. */
function Answer({ state, id }: Readonly<{ state: DeliveryCheckState; id: string }>) {
  const { pending, data } = useFormStatus()
  const band = useRef<HTMLParagraphElement>(null)
  const failed = state !== null && !state.ok && !("field" in state && state.field)
  const unanswered = failed && isConnectionFailure(state)
  useFocusOnAnswer(band, unanswered && !pending ? state : null)

  if (pending) {
    const pincode = String(data?.get("pincode") ?? "").trim()
    return <CheckingDelivery pincode={pincode} height={TWO_LINES} />
  }
  if (state === null || (!state.ok && !failed)) return null
  const tone = state.ok ? state.tone : failureKind(state.code)
  const Icon = ICONS[tone]
  return (
    <p
      ref={band}
      id={`${id}-answer`}
      tabIndex={unanswered ? -1 : undefined}
      className={`${smallNoticeClasses(tone)} ${TWO_LINES}`}
    >
      <Icon {...ICON} />
      <span className={WORDS}>{state.ok ? state.message : <FailureWords failure={state} />}</span>
    </p>
  )
}

export function DeliveryCheck({
  handle,
  variantId,
}: Readonly<{ handle: string; variantId: string }>) {
  const [state, formAction, pending] = useGuardedActionState(checkDelivery, null, failedCheck)
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const invalid = state !== null && !state.ok && "field" in state && state.field === "pincode"
  const refused = state?.ok === true && state.tone === "danger"

  // A PIN code off the rule sends the focus back to the field, for each such answer.
  useFocusOnAnswer(input, invalid ? state : null)

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        // React would queue a second press and send it after the first.
        if (pending) event.preventDefault()
      }}
      // The server says what is wrong with the PIN code, in the store's words.
      noValidate
      className="max-w-measure rounded-md border border-transparent bg-khadi p-5"
    >
      <label htmlFor={`${id}-pin`} className={labelStyles}>
        When will it reach you?<span className="sr-only"> Your PIN code</span>
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <div className="relative min-w-0 grow basis-40">
          <MapPinIcon
            size={20}
            className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-dust"
            aria-hidden="true"
            focusable="false"
          />
          {/* React resets a form once its action answers, so the field takes the PIN code the
              answer echoes as its default, and keeps it. */}
          <input
            ref={input}
            id={`${id}-pin`}
            type="text"
            name="pincode"
            inputMode="numeric"
            autoComplete="postal-code"
            enterKeyHint="go"
            maxLength={6}
            pattern="[1-9][0-9]{5}"
            required
            placeholder="6-digit PIN code"
            defaultValue={state?.pincode ?? ""}
            aria-invalid={invalid || refused || undefined}
            aria-describedby={invalid ? `${id}-error` : refused ? `${id}-answer` : undefined}
            className={FIELD}
          />
        </div>
        <input type="hidden" name="handle" value={handle} />
        <input type="hidden" name="variant" value={variantId} />
        <CheckButton />
      </div>
      {invalid ? (
        <p
          id={`${id}-error`}
          className={`mt-3 ${smallNoticeClasses("danger")} ${TWO_LINES} font-bold`}
        >
          <CircleAlertIcon {...ICON} size={16} className="mt-0.5 size-4 shrink-0" />
          <span className={WORDS}>{state.message}</span>
        </p>
      ) : null}
      <div role="status" aria-atomic="true" className="mt-3 empty:mt-0">
        <Answer state={state} id={id} />
      </div>
    </form>
  )
}
