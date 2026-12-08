"use server"

import { isEmail, normalizeEmail, passwordProblem } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { field, isName } from "@/lib/account"
import { registerRefusedPath, safeReturnPath } from "@/lib/auth-return-path"
import {
  clearRegistration,
  writeRegistration,
  writeSessionToken,
  type Registration,
} from "@/lib/medusa/cookies"
import { isRateLimited, refusalCode } from "@/lib/medusa/request"
import { finishRegistration, startRegistration } from "@/lib/register"
import type { RegisterRefusal } from "@/lib/register-form"
import { reportFailure } from "@/lib/report"

// Register's Server Function (ADR 0088). It keeps what was typed in the registration cookie
// first, so whatever it answers, the form comes back filled in. Each refusal goes back to Register
// by its key; a failure that nobody refused on purpose is reported first.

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

// Medusa's own words when it already holds an email: a registration left half-made, and another
// password (ADR 0089). Its other 401s are failures, reported as such.
const MEDUSA_EMAIL_TAKEN = "Identity with email already exists"

/** Whether Medusa's answer says the email is taken: the backend's code, or Medusa's own words. */
function emailTaken(error: unknown): boolean {
  if (refusalCode(error) === "account_exists") return true
  return error instanceof FetchError && error.status === 401 && error.message === MEDUSA_EMAIL_TAKEN
}

/** Where a posted form goes: the page to return to, signed in, or back to Register. */
async function pathAfterRegister(registration: Registration, password: string): Promise<string> {
  const refusal = formRefusal(registration, password)
  if (refusal) return registerRefusedPath(refusal, registration.next)

  const { first_name, last_name, email, next } = registration
  let token: string
  try {
    token = await startRegistration({ email, password })
  } catch (error) {
    if (emailTaken(error)) return registerRefusedPath("account_exists", next)
    if (isRateLimited(error)) return registerRefusedPath("wait", next)
    reportFailure("register_failed", error)
    return registerRefusedPath("failed", next)
  }
  let session: string
  try {
    session = await finishRegistration(token, { email, first_name, last_name })
  } catch (error) {
    reportFailure("register_failed", error)
    return registerRefusedPath("failed", next)
  }
  await writeSessionToken(session)
  await clearRegistration()
  return next
}

/** Register: the form on /register posts a shopper's names, email and password. */
export async function register(formData: FormData): Promise<void> {
  const registration = registrationOf(formData)
  await writeRegistration(registration)
  // A password is read as typed. Its spaces are part of it.
  const password = formData.get("password")
  const path = await pathAfterRegister(registration, typeof password === "string" ? password : "")
  redirect(path)
}
