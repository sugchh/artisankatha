import { TriangleAlertIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useEffectEvent, useRef } from "react"

import { SubmitButton } from "@/components/commerce/submit-button"
import { ActionFailure } from "@/components/feedback/action-failure"
import { HELP } from "@/components/layout/navigation"
import { rowButton } from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"
import { useAnswerOfThisVisit, useGuardedActionState, type GuardFailure } from "@/lib/action-state"
import { checkPayment, type CheckState } from "@/lib/actions/checkout"
import { tallLink } from "@/lib/layout"

// Check payment (ADR 0137): a payment whose confirm the store couldn't settle is asked about
// again, and the backend settles the same attempt on Razorpay's own record of its order. It is the
// one action in view while it shows: Pay is turned off beside it, named by its words. It is a plain
// form of its own, after the checkout's, so it works before any script runs and posts no field of
// the address. Slice 61's payment-confirming page, which follows the attempt by itself, replaces
// it: that slice deletes this file and its one place in the checkout's form.

/** The words that say where the payment stands, which Pay and Check payment name. */
export const CHECK_WORDS_ID = "check-payment-words"

/** A check that got no answer, or a page left open across a deploy: the same attempt. */
const failedCheck = (formData: FormData, failure: GuardFailure): CheckState => ({
  ok: false,
  ...failure,
  attempt: String(formData.get("attempt_id") ?? ""),
})

const FIRST_WORDS =
  "We can't see your payment yet, so don't pay again. Press Check payment in a minute, and if the money has reached us, your order is placed."

export function CheckPaymentPress({
  attempt,
  onChanged,
}: Readonly<{
  /** The attempt whose payment the confirm left unsettled, or null while there is none. */
  attempt: string | null
  /** A check found that the attempt can't take the payment: the form says so. */
  onChanged: () => void
}>) {
  const [check, checkAction, checking] = useGuardedActionState(checkPayment, null, failedCheck)
  const answer = useAnswerOfThisVisit(check)
  const button = useRef<HTMLButtonElement>(null)
  const failure = answer && "message" in answer ? answer : null
  const changed = answer?.code === "changed"
  // The attempt to check: the form's, or the one a check answered for, as after a check that was
  // posted before the page's script ran.
  const checkFor = changed ? null : (attempt ?? answer?.attempt ?? null)
  const changedNow = useEffectEvent(onChanged)

  // The focus comes to the press the words name, and stays on it while a check runs.
  useEffect(() => {
    if (attempt) button.current?.focus()
  }, [attempt])
  useEffect(() => {
    if (changed) changedNow()
  }, [changed])

  if (checkFor === null) return null
  return (
    <form
      action={checkAction}
      onSubmit={(event) => {
        // Turned off, not disabled, while a check runs, so a second press asks nothing.
        if (checking) event.preventDefault()
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="attempt_id" value={checkFor} />
      {failure ? (
        <ActionFailure failure={failure} />
      ) : (
        <Notice kind="warning">
          <TriangleAlertIcon aria-hidden="true" focusable="false" />
          <p id={CHECK_WORDS_ID}>
            {answer ? (
              <>
                We still can&apos;t see your payment, so don&apos;t pay again. Press Check payment
                in a few minutes, or{" "}
                <Link href={HELP.href} className={tallLink}>
                  ask us
                </Link>{" "}
                about it.
              </>
            ) : (
              FIRST_WORDS
            )}
          </p>
        </Notice>
      )}
      <SubmitButton
        ref={button}
        focusable
        busy={checking}
        waiting="Checking payment"
        aria-disabled={checking || undefined}
        aria-describedby={failure ? undefined : CHECK_WORDS_ID}
        className={rowButton()}
      >
        Check payment
      </SubmitButton>
    </form>
  )
}
