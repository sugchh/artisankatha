/** A whole number of paise, where ₹1 is 100 paise. The brand keeps a plain number out. */
export type Paise = number & { readonly __brand: "Paise" }

/** True for a whole number, the only thing a count of paise can be. */
function isPaise(value: number): value is Paise {
  return Number.isSafeInteger(value)
}

/** Brands a whole number as paise, and throws for any other number. */
export function paise(value: number): Paise {
  if (!isPaise(value)) throw new TypeError(`Not a whole number of paise: ${value}`)
  return value
}

/** A rupee amount, such as Medusa's 1499 or 19.99, as paise. */
export function toPaise(rupees: number): Paise {
  return paise(Math.round(rupees * 100))
}

/** A price as rupees with Indian digit grouping, such as ₹1,499 and ₹1,00,000. */
export function formatINR(amount: Paise): string {
  if (amount < 0) return `-${formatINR(paise(-amount))}`
  const rupees = groupIndian(String(Math.floor(amount / 100)))
  const rest = amount % 100
  return rest === 0 ? `₹${rupees}` : `₹${rupees}.${String(rest).padStart(2, "0")}`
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
