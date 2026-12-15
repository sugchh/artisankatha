import { z } from "zod"

/** A state or a union territory of India, as an address names it. */
export type IndianState = Readonly<{ code: `in-${string}`; name: string }>

/**
 * India's 28 states and 8 union territories, by name. Each code is the ISO 3166-2 code in lower
 * case, which is how Medusa keeps an address's province.
 */
export const INDIAN_STATES: readonly IndianState[] = [
  { code: "in-an", name: "Andaman and Nicobar Islands" },
  { code: "in-ap", name: "Andhra Pradesh" },
  { code: "in-ar", name: "Arunachal Pradesh" },
  { code: "in-as", name: "Assam" },
  { code: "in-br", name: "Bihar" },
  { code: "in-ch", name: "Chandigarh" },
  { code: "in-cg", name: "Chhattisgarh" },
  { code: "in-dh", name: "Dadra and Nagar Haveli and Daman and Diu" },
  { code: "in-dl", name: "Delhi" },
  { code: "in-ga", name: "Goa" },
  { code: "in-gj", name: "Gujarat" },
  { code: "in-hr", name: "Haryana" },
  { code: "in-hp", name: "Himachal Pradesh" },
  { code: "in-jk", name: "Jammu and Kashmir" },
  { code: "in-jh", name: "Jharkhand" },
  { code: "in-ka", name: "Karnataka" },
  { code: "in-kl", name: "Kerala" },
  { code: "in-la", name: "Ladakh" },
  { code: "in-ld", name: "Lakshadweep" },
  { code: "in-mp", name: "Madhya Pradesh" },
  { code: "in-mh", name: "Maharashtra" },
  { code: "in-mn", name: "Manipur" },
  { code: "in-ml", name: "Meghalaya" },
  { code: "in-mz", name: "Mizoram" },
  { code: "in-nl", name: "Nagaland" },
  { code: "in-od", name: "Odisha" },
  { code: "in-py", name: "Puducherry" },
  { code: "in-pb", name: "Punjab" },
  { code: "in-rj", name: "Rajasthan" },
  { code: "in-sk", name: "Sikkim" },
  { code: "in-tn", name: "Tamil Nadu" },
  { code: "in-ts", name: "Telangana" },
  { code: "in-tr", name: "Tripura" },
  { code: "in-up", name: "Uttar Pradesh" },
  { code: "in-uk", name: "Uttarakhand" },
  { code: "in-wb", name: "West Bengal" },
]

const STATE_CODES: ReadonlySet<string> = new Set(INDIAN_STATES.map((state) => state.code))

/** Whether a value is a state's code exactly as an address keeps it, such as "in-wb". */
export function isIndianStateCode(value: unknown): boolean {
  return typeof value === "string" && STATE_CODES.has(value)
}

// The other names a state goes by, as a courier's postcode directory and shoppers write them: an
// old name, or the territory's parts before they were joined.
const OTHER_NAMES: Readonly<Record<IndianState["code"], readonly string[]>> = {
  "in-cg": ["Chattisgarh"],
  "in-dh": ["Dadra and Nagar Haveli", "Daman and Diu"],
  "in-dl": ["NCT of Delhi", "National Capital Territory of Delhi", "New Delhi"],
  "in-od": ["Orissa"],
  "in-py": ["Pondicherry"],
  "in-tn": ["Tamilnadu"],
  "in-uk": ["Uttaranchal"],
}

/** A name as the lookup compares it: no case, accents or punctuation, and "&" read as "and". */
const nameKey = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()

const STATE_BY_KEY: ReadonlyMap<string, IndianState> = new Map(
  INDIAN_STATES.flatMap((state) => [
    [state.code, state],
    [state.code.slice("in-".length), state],
    ...[state.name, ...(OTHER_NAMES[state.code] ?? [])].map(
      (name) => [nameKey(name), state] as const
    ),
  ])
)

/**
 * A state by its code in any case, with or without "in-" ("in-wb", "IN-WB", "WB"), by its name
 * ("West Bengal") or by another name it goes by ("Orissa"); undefined when nothing matches.
 */
export function findIndianState(text: string): IndianState | undefined {
  return STATE_BY_KEY.get(text.trim().toLowerCase()) ?? STATE_BY_KEY.get(nameKey(text))
}

/** The same rule as a schema, for the state a piece comes from. */
export const IsoStateCode = z
  .string()
  .refine(isIndianStateCode, "an ISO state code from the shared table, such as in-wb")

/** Whether a text is a PIN code: six digits, and the first is 1 to 9. */
export function isIndianPin(text: string): boolean {
  return /^[1-9]\d{5}$/.test(text)
}

/** The same rule as a schema, for a PIN code in a route's path. */
export const IndianPin = z.string().refine(isIndianPin, "a six-digit Indian PIN code")

/**
 * An Indian mobile number as +91 and its ten digits, however it was typed: with spaces or
 * dashes, and with +91, 91 or 0 in front. Null when the digits can't be a mobile number.
 */
export function normalizeIndianMobile(text: string): string | null {
  let digits = text.replace(/\D/g, "")
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1)
  // Ten digits, and the first is 6 to 9, as India's mobile numbers begin.
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null
}
