"use server"

import { FetchError } from "@medusajs/js-sdk"
import { customerMessage, isEmail, normalizeEmail, passwordProblem } from "@artisankatha/shared"
import { redirect } from "next/navigation"

import { field, isName } from "@/lib/account"
import { registerRefusedPath, safeReturnPath } from "@/lib/auth-return-path"
import {
  clearRegistration,
  readRegistration,
  writeRegistration,
  writeSessionToken,
  writeTypedEmail,
  type Registration,
} from "@/lib/medusa/cookies"
import { isRateLimited, refusalCode, refusedAs } from "@/lib/medusa/request"
import {
  confirmEmailCode,
  finishRegistration,
  sendEmailCode,
  startRegistration,
} from "@/lib/register"
import {
  CODE_STEP_PATH,
  codeStepPath,
  type CodeRefusal,
  type RegisterRefusal,
} from "@/lib/register-form"
import { reportFailure } from "@/lib/report"
import { moveBagToCustomer } from "@/lib/sign-in"

// Register's Server Functions (ADR 0088, ADR 0130). Register keeps what was typed in the
// registration cookie first, so whatever it answers, the form comes back filled in. It registers
// the email with Medusa, emails the code and keeps the registration's token and when the code went,
// which the code step's countdown runs from. The code step confirms the code, makes the account
// with the kept names, signs the shopper in, moves an open bag to the customer and returns to where
// Register started. Each refusal goes back to its page by its key; a failure that nobody refused on
// purpose is reported first.

const nowSeconds = () => Math.floor(Date.now() / 1000)

/** Register's form as it is kept: the names trimmed, the email as every call to Medusa has it. */
function registrationOf(formData: FormData): Registration {
  return {
    first_name: field(formData, "first_name"),
    last_name: field(formData, "last_name"),
    email: normalizeEmail(field(formData, "email")),
    next: safeReturnPath(field(formData, "next")),
  }
}

/** The first refusal of a form, from the top, or null when it may go to Medusa. */
function formRefusal(registration: Registration, password: string): RegisterRefusal | null {
  if (!isName(registration.first_name) || !isName(registration.last_name)) return "names_missing"
  if (!isEmail(registration.email)) return "email_invalid"
  const problem = passwordProblem(password, registration.email)
  return problem ? `password_${problem}` : null
}

// Medusa's own words when it already holds an email: two registrations of one email at once.
// Its other 401s are failures, reported as such.
const MEDUSA_EMAIL_TAKEN = "Identity with email already exists"

// The words of account_exists for an email whose account Google made (ADR 0134).
const SIGNS_IN_WITH_GOOGLE = customerMessage("account_exists", { sign_in: "google" })

/** Register's key for a registration Medusa refused. */
function registerRefusal(error: unknown): RegisterRefusal {
  if (refusedAs(error, "account_exists", MEDUSA_EMAIL_TAKEN)) {
    return error instanceof FetchError && error.message === SIGNS_IN_WITH_GOOGLE
      ? "signs_in_with_google"
      : "account_exists"
  }
  if (refusalCode(error) === "turnstile_failed") return "turnstile_failed"
  if (isRateLimited(error)) return "wait"
  reportFailure("register_failed", error)
  return "failed"
}

/** The code step's key for a code that couldn't be sent. */
function sendRefusal(error: unknown): CodeRefusal {
  if (isRateLimited(error)) return "wait"
  if (refusalCode(error) === "security_email_unavailable") return "email_unavailable"
  reportFailure("email_code_failed", error)
  return "failed"
}

/** Where a posted form goes: the code step, or back to Register. */
async function pathAfterRegister(
  registration: Registration,
  password: string,
  turnstileToken: string
): Promise<string> {
  const refusal = formRefusal(registration, password)
  if (refusal) return registerRefusedPath(refusal, registration.next)

  const { email, next } = registration
  let token: string
  try {
    token = await startRegistration({ email, password, turnstileToken })
  } catch (error) {
    const refusal = registerRefusal(error)
    // Set a new password opens Forgot with the email in it, as Sign in leaves it (ADR 0131).
    if (refusal === "account_exists") await writeTypedEmail(email)
    return registerRefusedPath(refusal, next)
  }
  // The token first, so the step can send a new code if this one doesn't go.
  await writeRegistration({ ...registration, token })
  try {
    await sendEmailCode(token, email)
  } catch (error) {
    return codeStepPath(sendRefusal(error))
  }
  await writeRegistration({ ...registration, token, sent_at: nowSeconds() })
  return CODE_STEP_PATH
}

/** Register: the form on /register posts a shopper's names, email and password. */
export async function register(formData: FormData): Promise<void> {
  const registration = registrationOf(formData)
  await writeRegistration(registration)
  // A password is read as typed. Its spaces are part of it.
  const password = formData.get("password")
  const path = await pathAfterRegister(
    registration,
    typeof password === "string" ? password : "",
    // The security check's token, empty where the page shows no check (ADR 0135).
    field(formData, "turnstile_token")
  )
  redirect(path)
}

/** Where a posted code goes: the account made and the shopper signed in, or back to the code step. */
async function pathAfterConfirm(
  registration: Registration,
  token: string,
  code: string
): Promise<string> {
  try {
    await confirmEmailCode(token, code)
  } catch (error) {
    if (refusalCode(error) === "verification_required") return codeStepPath("code")
    reportFailure("email_code_confirm_failed", error)
    return codeStepPath("failed")
  }
  let session: string
  try {
    session = await finishRegistration(token, {
      first_name: registration.first_name,
      last_name: registration.last_name,
    })
  } catch (error) {
    reportFailure("register_failed", error)
    return codeStepPath("failed")
  }
  await writeSessionToken(session)
  await clearRegistration()
  try {
    await moveBagToCustomer(session)
  } catch (error) {
    // The shopper is signed in either way. The checkout claims the bag again.
    reportFailure("bag_transfer_failed", error)
  }
  return registration.next
}

/** Confirm email: the code form on /register/confirm. */
export async function confirmCode(formData: FormData): Promise<void> {
  const registration = await readRegistration()
  if (!registration?.token) redirect("/register")
  redirect(await pathAfterConfirm(registration, registration.token, field(formData, "code")))
}

/** Send a new code: the countdown's button on /register/confirm. */
export async function resendCode(): Promise<void> {
  const registration = await readRegistration()
  if (!registration?.token) redirect("/register")
  let answer: CodeRefusal | "sent" = "sent"
  try {
    await sendEmailCode(registration.token, registration.email)
    await writeRegistration({ ...registration, sent_at: nowSeconds() })
  } catch (error) {
    answer = sendRefusal(error)
  }
  redirect(codeStepPath(answer))
}
