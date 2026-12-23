// A rupee amount becomes paise here and nowhere else. Medusa keeps rupees, and the store counts
// whole paise, so no sum of the store's meets a float's rounding.

/** A whole number of paise, where ₹1 is 100 paise. The brand keeps a plain number out. */
export type Paise = number & { readonly __brand: "Paise" }

/**
 * Throws for a number that isn't whole, such as one that a cast passed off as paise, and for one
 * above 2^53 - 1, which a number can't hold exactly (ADR 0030).
 */
function assertPaise(value: number): asserts value is Paise {
  if (!Number.isInteger(value)) throw new TypeError(`Not a whole number of paise: ${value}`)
  if (!Number.isSafeInteger(value)) throw new RangeError(`Too many paise to hold exactly: ${value}`)
}

/** Brands a whole number as paise, and throws for any other number. */
export function paise(value: number): Paise {
  assertPaise(value)
  return value
}

const DECIMAL_AMOUNT = /^([+-])?(\d+)(?:\.(\d+))?$/

/**
 * A rupee amount, as a number or as text, in paise: Medusa's 1499 is 149900. It works on the
 * digits, never on a float, and a third decimal rounds half away from zero: ₹187.375 is 18738.
 */
export function toPaise(rupees: number | string): Paise {
  const text = typeof rupees === "number" ? plainDecimal(rupees) : rupees.trim()
  const match = DECIMAL_AMOUNT.exec(text)
  if (!match) throw new TypeError(`Not a rupee amount: ${JSON.stringify(rupees)}`)
  const [, sign, whole = "0", fraction = ""] = match
  // ₹1,499.50 is the digits 1499 and 50, so 149950 paise: the digits are read as one whole number.
  let amount = Number(whole + `${fraction}00`.slice(0, 2))
  if (fraction.charAt(2) >= "5") amount += 1
  return paise(sign === "-" ? -amount : amount)
}

/** Paise as the rupees that Medusa keeps: 9900 is 99. Whole paise divide by 100 exactly. */
export function toRupees(amount: Paise): number {
  assertPaise(amount)
  return amount / 100
}

/**
 * Amounts in rupees as whole paise that add up to a total in whole paise (ADR 0173). Each is rounded
 * by itself, and what that leaves over goes on the largest, the first of equals: an order's lines
 * come to what it was charged, as its invoice's do.
 */
export function splitPaise(rupees: readonly number[], total: Paise): Paise[] {
  const parts: number[] = rupees.map(toPaise)
  const largest = parts.indexOf(Math.max(...parts))
  const left = total - parts.reduce((sum, part) => sum + part, 0)
  return parts.map((part, index) => paise(index === largest ? part + left : part))
}

/** Whether an amount is whole rupees, with no paise: a piece's price is entered so. */
export function isWholeRupees(amount: Paise): boolean {
  assertPaise(amount)
  return amount % 100 === 0
}

/** A price as rupees with Indian digit grouping, such as ₹1,499 and ₹1,00,000. */
export function formatINR(amount: Paise): string {
  const text = formatINRWithPaise(amount)
  return isWholeRupees(amount) ? text.slice(0, -".00".length) : text
}

/**
 * An amount on a tax document: rupees with Indian digit grouping and always their paise, such as
 * ₹1,549.00 and ₹1,312.71, so a column of amounts lines up on the decimal point.
 */
export function formatINRWithPaise(amount: Paise): string {
  assertPaise(amount)
  const size = Math.abs(amount)
  const rupees = groupIndian(String(Math.floor(size / 100)))
  return `${amount < 0 ? "-" : ""}₹${rupees}.${String(size % 100).padStart(2, "0")}`
}

/** An amount taken off a sum, such as a discount: "−₹100", with the minus sign U+2212. */
export function formatINRTakenOff(amount: Paise): string {
  return `\u2212${formatINR(amount)}`
}

/**
 * A number as JavaScript's shortest decimal, with an exponent written out: 1e-7 is "0.0000001" and
 * 1.5e21 is "1500000000000000000000". NaN and Infinity stay as they are, and the pattern refuses
 * them.
 */
function plainDecimal(value: number): string {
  const text = String(value)
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(text)
  if (!match) return text
  const [, sign, whole = "", fraction = "", exponent = "0"] = match
  const digits = whole + fraction
  const point = whole.length + Number(exponent)
  // JavaScript writes an exponent only from 1e21 up and below 1e-6, so the point is never inside
  // the digits: it comes before them, or after them and some zeros.
  return point <= 0
    ? `${sign}0.${"0".repeat(-point)}${digits}`
    : `${sign}${digits}${"0".repeat(point - digits.length)}`
}

/** 1234567 becomes 12,34,567: the last three digits, then pairs. */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits
  const groups = [digits.slice(-3)]
  let head = digits.slice(0, -3)
  while (head.length > 2) {
    groups.unshift(head.slice(-2))
    head = head.slice(0, -2)
  }
  return [head, ...groups].join(",")
}
