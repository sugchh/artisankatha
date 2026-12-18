import { z } from "zod"

import { slugify } from "./slug"

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"

/** A state or a union territory of India, as an address names it and an invoice states it. */
export type IndianState = Readonly<{
  code: `in-${string}`
  name: string
  /** The two-digit GST state code an invoice prints beside the state: "19" for West Bengal. */
  gstCode: `${Digit}${Digit}`
  /** The name as a URL writes it: "west-bengal". */
  slug: string
}>

// India's 28 states and 8 union territories, by name. Each code is the ISO 3166-2 code in lower
// case, which is how Medusa keeps an address's province.
const STATE_ROWS: readonly Omit<IndianState, "slug">[] = [
  { code: "in-an", name: "Andaman and Nicobar Islands", gstCode: "35" },
  { code: "in-ap", name: "Andhra Pradesh", gstCode: "37" },
  { code: "in-ar", name: "Arunachal Pradesh", gstCode: "12" },
  { code: "in-as", name: "Assam", gstCode: "18" },
  { code: "in-br", name: "Bihar", gstCode: "10" },
  { code: "in-ch", name: "Chandigarh", gstCode: "04" },
  { code: "in-cg", name: "Chhattisgarh", gstCode: "22" },
  { code: "in-dh", name: "Dadra and Nagar Haveli and Daman and Diu", gstCode: "26" },
  { code: "in-dl", name: "Delhi", gstCode: "07" },
  { code: "in-ga", name: "Goa", gstCode: "30" },
  { code: "in-gj", name: "Gujarat", gstCode: "24" },
  { code: "in-hr", name: "Haryana", gstCode: "06" },
  { code: "in-hp", name: "Himachal Pradesh", gstCode: "02" },
  { code: "in-jk", name: "Jammu and Kashmir", gstCode: "01" },
  { code: "in-jh", name: "Jharkhand", gstCode: "20" },
  { code: "in-ka", name: "Karnataka", gstCode: "29" },
  { code: "in-kl", name: "Kerala", gstCode: "32" },
  { code: "in-la", name: "Ladakh", gstCode: "38" },
  { code: "in-ld", name: "Lakshadweep", gstCode: "31" },
  { code: "in-mp", name: "Madhya Pradesh", gstCode: "23" },
  { code: "in-mh", name: "Maharashtra", gstCode: "27" },
  { code: "in-mn", name: "Manipur", gstCode: "14" },
  { code: "in-ml", name: "Meghalaya", gstCode: "17" },
  { code: "in-mz", name: "Mizoram", gstCode: "15" },
  { code: "in-nl", name: "Nagaland", gstCode: "13" },
  { code: "in-od", name: "Odisha", gstCode: "21" },
  { code: "in-py", name: "Puducherry", gstCode: "34" },
  { code: "in-pb", name: "Punjab", gstCode: "03" },
  { code: "in-rj", name: "Rajasthan", gstCode: "08" },
  { code: "in-sk", name: "Sikkim", gstCode: "11" },
  { code: "in-tn", name: "Tamil Nadu", gstCode: "33" },
  { code: "in-ts", name: "Telangana", gstCode: "36" },
  { code: "in-tr", name: "Tripura", gstCode: "16" },
  { code: "in-up", name: "Uttar Pradesh", gstCode: "09" },
  { code: "in-uk", name: "Uttarakhand", gstCode: "05" },
  { code: "in-wb", name: "West Bengal", gstCode: "19" },
]

/** India's states and union territories, by name, each with its GST state code and its slug. */
export const INDIAN_STATES: readonly IndianState[] = STATE_ROWS.map((state) => ({
  ...state,
  slug: slugify(state.name),
}))

const STATE_CODES: ReadonlySet<string> = new Set(INDIAN_STATES.map((state) => state.code))

/**
 * The states as a form's state list reads them: the code and the name alone, so a page that hands
 * the list to the browser doesn't send each state's GST code and slug with it.
 */
export const STATE_CHOICES: readonly Readonly<{ code: string; name: string }>[] = INDIAN_STATES.map(
  ({ code, name }) => ({ code, name })
)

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
