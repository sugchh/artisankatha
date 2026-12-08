import { PASSWORD_PROBLEMS, customerMessage, type PasswordProblem } from "@artisankatha/shared"

// What Register says back, and what it keeps of a refused form (ADR 0088). The form is drawn on
// the server and posts to a Server Function with no island around it, so a refusal goes back to
// Register in the address, by its key alone, and never with what was typed. The names, the email
// and the page to return to come back from the registration cookie, for an hour; the password
// never does. Each key names the part of the form its sentence sits under, or none for a sentence
// above the form.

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
  // Register's limit counts an hour from the first try (ADR 0091).
  wait: { field: null, message: "That's a lot of tries. Wait up to an hour, then try again." },
  failed: {
    field: null,
    message: "We couldn't create your account just now. Please try again in a moment.",
  },
} as const satisfies Record<string, Said>

export type RegisterRefusal = keyof typeof REGISTER_REFUSALS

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
