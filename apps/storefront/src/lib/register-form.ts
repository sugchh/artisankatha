import {
  EMAIL_CODE,
  PASSWORD_PROBLEMS,
  customerMessage,
  type PasswordProblem,
} from "@artisankatha/shared"

// What Register says back, and what it keeps of a refused form (ADR 0088). The form is drawn on
// the server and posts to a Server Function with no island around it, so a refusal goes back to
// Register in the address, by its key alone, and never with what was typed. The names, the email
// and the page to return to come back from the registration cookie, for an hour; the password
// never does. Each key names the part of the form its sentence sits under, or none for a sentence
// above the form. The code step's answers travel the same way (ADR 0130).

/** A part of Register's form that a sentence sits under. */
export type RegisterField = "names" | "email" | "password"

type Said = Readonly<{ field: RegisterField | null; message: string }>

const passwordRefusal = (problem: PasswordProblem): Said => ({
  field: "password",
  message: PASSWORD_PROBLEMS[problem],
})

export const REGISTER_REFUSALS = {
  names_missing: { field: "names", message: "Enter your first and last name." },
  email_invalid: { field: "email", message: "Enter your email, like name@example.com." },
  password_too_short: passwordRefusal("too_short"),
  password_too_long: passwordRefusal("too_long"),
  password_common: passwordRefusal("common"),
  password_contains_email: passwordRefusal("contains_email"),
  account_exists: { field: "email", message: customerMessage("account_exists") },
  // An email whose account Google made: it has no password to sign in with (ADR 0134).
  signs_in_with_google: {
    field: "email",
    message: customerMessage("account_exists", { sign_in: "google" }),
  },
  // The security check didn't pass (ADR 0135).
  turnstile_failed: { field: null, message: customerMessage("turnstile_failed") },
  // Register's limit counts an hour from the first try (ADR 0091).
  wait: { field: null, message: "That's a lot of tries. Wait up to an hour, then try again." },
  failed: {
    field: null,
    message: "We couldn't create your account just now. Please try again in a moment.",
  },
} as const satisfies Record<string, Said>

export type RegisterRefusal = keyof typeof REGISTER_REFUSALS

/** Where Register's code step lives. */
export const CODE_STEP_PATH = "/register/confirm"

/** What the code step says back: a refusal of the code or of a new one, each under its field or above the form. */
export const CODE_ANSWERS = {
  code: { field: "code", message: customerMessage("verification_required") },
  wait: { field: null, message: customerMessage("rate_limited") },
  email_unavailable: { field: null, message: customerMessage("security_email_unavailable") },
  failed: {
    field: null,
    message: "We couldn't create your account just now. Please try again in a moment.",
  },
} as const

export type CodeRefusal = keyof typeof CODE_ANSWERS

/** The code step with a refusal's key, or with the line that a new code was sent. */
export function codeStepPath(answer: CodeRefusal | "sent"): string {
  return answer === "sent" ? `${CODE_STEP_PATH}?sent=1` : `${CODE_STEP_PATH}?error=${answer}`
}

/** The seconds until a new code may be sent, from when the last one went (none sent: none to wait). */
export function resendSecondsLeft(sentAt: number | undefined, nowSeconds: number): number {
  return sentAt === undefined
    ? 0
    : Math.max(0, Math.ceil(sentAt + EMAIL_CODE.resend_seconds - nowSeconds))
}

/** A value from the address: the first of a repeated name. */
export function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/** A refusal's key read back from the address, or null for none or a key the page doesn't know. */
export function refusalOf<Key extends string>(
  answers: Readonly<Record<Key, unknown>>,
  value: string | string[] | undefined
): Key | null {
  const key = firstValue(value)
  return key !== undefined && Object.hasOwn(answers, key) ? (key as Key) : null
}

/** The registration cookie: its name, and the flags a browser keeps it under for an hour. */
export function registrationCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_register" : "ak_register",
    options: { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 60 * 60 },
  } as const
}
