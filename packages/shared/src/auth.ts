import { COMMON_PASSWORDS } from "./common-passwords"

// The account's rules that the storefront and the backend share: the one way an email is written
// before any call to Medusa, the one check of an email, and the rule for a new password. Register
// checks them before it calls Medusa and states the rule as the field's hint. The backend checks
// them again, for a caller that skips the storefront (ADR 0089).

/**
 * How many days a shopper stays signed in, from signing in. It is both the life of Medusa's token
 * and the session cookie's, so the two end together, and nothing renews it (ADR 0094).
 */
export const CUSTOMER_SESSION_DAYS = 30

/**
 * An email as every call to Medusa has it: trimmed, in lower case, and in Unicode's composed form,
 * so two ways of typing one accented letter are one address. Medusa keeps it as given.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase().normalize("NFC")
}

/** The longest address that email allows. */
export const EMAIL_MAX = 254
// Something, an @, something, a dot and something more, with no space anywhere, and no control or
// invisible character, such as a zero-width space, that would make a look-alike of another address.
const EMAIL = /^[^\s@\p{Cc}\p{Cf}]+@[^\s@\p{Cc}\p{Cf}]+\.[^\s@\p{Cc}\p{Cf}]+$/u

/** Whether a text can be an email: one plain address, no longer than email allows. */
export function isEmail(text: string): boolean {
  return text.length <= EMAIL_MAX && EMAIL.test(text)
}

/** A password's length, in characters as typed. The old store's rule, and the owner's choice. */
export const PASSWORD_LENGTH = { min: 8, max: 128 } as const

/** The new password's hint: the whole rule, in the shopper's words. */
export const PASSWORD_HINT = `${PASSWORD_LENGTH.min} to ${PASSWORD_LENGTH.max} characters. Avoid common passwords and your email.`

/** Why the rule refuses a password, each in the words the field shows. */
export const PASSWORD_PROBLEMS = {
  too_short: `Use at least ${PASSWORD_LENGTH.min} characters.`,
  too_long: `Use ${PASSWORD_LENGTH.max} characters or fewer.`,
  common: "That password is too common. Choose one that's harder to guess.",
  contains_email: "Choose a password that doesn't contain your email.",
} as const

export type PasswordProblem = keyof typeof PASSWORD_PROBLEMS

// Built at the first check, so a bundle that never checks a password carries only the string.
let common: ReadonlySet<string> | undefined

/**
 * The rule's verdict on a password for an email: null when it passes, or its first problem. 8 to
 * 128 characters, none of the common list in any case, and not holding the email's part before
 * the @ once that part has 4 characters or more. It asks for no mix of letters, digits or symbols.
 */
export function passwordProblem(password: string, email: string): PasswordProblem | null {
  const length = [...password].length
  if (length < PASSWORD_LENGTH.min) return "too_short"
  if (length > PASSWORD_LENGTH.max) return "too_long"
  const lowered = password.toLowerCase()
  common ??= new Set(COMMON_PASSWORDS.split(" "))
  if (common.has(lowered)) return "common"
  const local = normalizeEmail(email).split("@")[0] ?? ""
  if (local.length >= 4 && lowered.includes(local)) return "contains_email"
  return null
}

/** The storefront's route that Google sends a shopper back to: its OAuth client's redirect URI. */
export const GOOGLE_CALLBACK_PATH = "/login/google/callback"
