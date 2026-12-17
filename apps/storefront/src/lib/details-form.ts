import {
  ADDRESS_FIELD_ERRORS,
  ADDRESS_LENGTH_ERRORS,
  HIDDEN_CHARACTER_ERROR,
} from "@artisankatha/shared"

import { FORGOT_REFUSALS, type ForgotRefusal } from "@/lib/password-form"
import { firstValue, refusalOf } from "@/lib/register-form"

// What Your details says back (ADR 0136). Its forms are drawn on the server and post to Server
// Functions, so each one goes back to Your details with its answer's key in the address, never
// what was typed: the details form's under `details` (saved, or the first field refused and how,
// whose sentence sits under it), and Change password's step under `password` (asked for, sent, or
// one of Forgot's refusals). The fields carry the browser's own checks, so a refused field is
// rare. Connect Google's callback comes back with its answer under `google`: the Google account had
// another email, or the run didn't finish. No email travels in the address.

/** Where Your details lives. */
export const DETAILS_PATH = "/account/details"

type Said = Readonly<{ field: "first_name" | "last_name" | "phone" | null; message: string }>

export const DETAILS_REFUSALS = {
  first_name: { field: "first_name", message: ADDRESS_FIELD_ERRORS.first_name },
  first_name_long: { field: "first_name", message: ADDRESS_LENGTH_ERRORS.first_name },
  first_name_hidden: { field: "first_name", message: HIDDEN_CHARACTER_ERROR },
  last_name_long: { field: "last_name", message: ADDRESS_LENGTH_ERRORS.last_name },
  last_name_hidden: { field: "last_name", message: HIDDEN_CHARACTER_ERROR },
  phone: { field: "phone", message: ADDRESS_FIELD_ERRORS.phone },
  failed: {
    field: null,
    message: "We couldn't save your details just now. Please try again in a moment.",
  },
} as const satisfies Record<string, Said>

export type DetailsRefusal = keyof typeof DETAILS_REFUSALS

/** Your details with the details form's answer. */
export const detailsPath = (answer: DetailsRefusal | "saved") => `${DETAILS_PATH}?details=${answer}`

/** Change password's step: asked for, the link sent, or one of Forgot's refusals. */
export type PasswordStep = "change" | "sent" | ForgotRefusal

/** Your details with Change password's step. */
export const passwordStepPath = (step: PasswordStep) => `${DETAILS_PATH}?password=${step}`

/** Change password's step read from the address, or null for none this page knows. */
export function passwordStepOf(value: string | string[] | undefined): PasswordStep | null {
  const step = firstValue(value)
  return step === "change" || step === "sent" ? step : refusalOf(FORGOT_REFUSALS, value)
}

/** Why a Connect Google run didn't join Google: another email, or a run that didn't finish. */
const GOOGLE_REFUSALS = ["other_email", "failed"] as const

export type GoogleRefusal = (typeof GOOGLE_REFUSALS)[number]

/** What a Connect Google run comes to: Google joined to the account signed in, or why not. */
export type GoogleAnswer = "connected" | GoogleRefusal

/** Your details after a Connect Google run: the page itself once Google joined, else the key. */
export const googleAnswerPath = (answer: GoogleAnswer) =>
  answer === "connected" ? DETAILS_PATH : `${DETAILS_PATH}?google=${answer}`

/** Connect Google's refusal read from the address, or null for none this page knows. */
export function googleRefusalOf(value: string | string[] | undefined): GoogleRefusal | null {
  const answer = firstValue(value)
  return GOOGLE_REFUSALS.find((refusal) => refusal === answer) ?? null
}
