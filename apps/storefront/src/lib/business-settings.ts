import {
  BUSINESS,
  DISPATCH_WEEK,
  formatINR,
  formatISTTime,
  fromISTParts,
  whatsAppHref,
} from "@artisankatha/shared"

import {
  GRIEVANCE_WINDOWS,
  PICKUP_PRICE,
  REGISTERED_ADDRESS,
  mailtoHref,
  phoneText,
  telHref,
} from "@/lib/seller"

// The business settings in the content files (ADR 0125). A file writes a value by its key,
// `:setting{key="returns.window_days"}`, and a drawn part by its name on a line of its own,
// `::delivery-fees`, so a number of the business is written in the business record alone. The keys
// and the names are the closed lists below. One that isn't there throws as the page is drawn, and
// the content test draws every file, so a typo fails the check before a shopper meets it.
//
// A contact is written as its link. A few keys are phrases, where the record's value decides the
// words: a pickup that costs nothing is "free". Each phrase sits inside a sentence and never opens
// one.

type Setting = Readonly<{ text: string; href?: string }>

const email = (address: string): Setting => ({ text: address, href: mailtoHref(address) })
const phone = (number: string): Setting => ({
  text: phoneText(number),
  href: telHref(number),
})
const { support, grievance_officer: officer, returns, dispatch } = BUSINESS

/** Whether an order can leave on its own day: never, or before the dispatch hour, "2 pm". */
function sameDayDispatch(hour: number): string {
  if (hour === 0) return "nothing leaves on the day you order"
  const cutOff = fromISTParts({ year: 2026, month: 1, day: 1, hour, minute: 0, second: 0 })
  return `an order placed before ${cutOff ? formatISTTime(cutOff) : hour} IST can leave the same day`
}

// What the pages promise for parts of the store that later slices build. Each number moves to that
// part's own rule with it, so the page and the rule stay one.
/** Slice 68: how long an order email's link opens the order. */
const ORDER_LINK_DAYS = 7
/** Slice 58: how long pressing Pay holds the pieces. */
const PAYMENT_HOLD_MINUTES = 10
/** Slice 66: how long a refund takes to reach the shopper. */
const REFUND_TIME = "5 to 7 working days"

const SETTINGS: Readonly<Record<string, Setting>> = {
  trade_name: { text: BUSINESS.trade_name },
  legal_name: { text: BUSINESS.legal_name },
  project_of: { text: BUSINESS.project_of },
  blurb: { text: BUSINESS.blurb },
  gstin: { text: BUSINESS.gstin },
  registered_address: { text: REGISTERED_ADDRESS },
  registered_city: { text: BUSINESS.registered_address.city },
  "support.email": email(support.email),
  "support.phone": phone(support.phone),
  "support.whatsapp": {
    text: phoneText(support.whatsapp),
    href: whatsAppHref(support.whatsapp),
  },
  "support.hours": { text: support.hours },
  "grievance_officer.name": { text: officer.name },
  "grievance_officer.designation": { text: officer.designation },
  "grievance_officer.email": email(officer.email),
  "grievance_officer.phone": phone(officer.phone),
  "grievance.acknowledge": { text: GRIEVANCE_WINDOWS.acknowledge },
  "grievance.resolve": { text: GRIEVANCE_WINDOWS.resolve },
  "shipping.flat_fee": { text: formatINR(BUSINESS.shipping.flat_fee_paise) },
  "shipping.free_threshold": { text: formatINR(BUSINESS.shipping.free_threshold_paise) },
  "cod.max_order": { text: formatINR(BUSINESS.cod.max_order_paise) },
  "returns.window_days": { text: String(returns.window_days) },
  "returns.pickup": { text: PICKUP_PRICE },
  "returns.legal_floor_refund": {
    text: returns.refund_original_shipping_on_legal_floor
      ? "the full price along with the delivery fee you paid"
      : "the full price of the piece",
  },
  cancellation_rule: { text: BUSINESS.cancellation_rule },
  "refunds.working_days": { text: REFUND_TIME },
  "dispatch.days": { text: DISPATCH_WEEK },
  "dispatch.same_day": { text: sameDayDispatch(dispatch.cutoff_hour_ist) },
  "order_link.days": { text: String(ORDER_LINK_DAYS) },
  "payment.hold_minutes": { text: String(PAYMENT_HOLD_MINUTES) },
}

/** The drawn parts of a policy, each on a line of its own in the file (policy-blocks.tsx). */
const CONTENT_BLOCKS = ["delivery-fees", "return-kinds"] as const
export type ContentBlock = (typeof CONTENT_BLOCKS)[number]

// `:name{…}` inside a line, and `::name` as the whole of one. A colon with no braces after its word
// is the writer's own.
const DIRECTIVE = /:([a-z][a-z-]*)\{([^}]*)\}/g
const KEY = /^\s*key="([^"]*)"\s*$/
const BLOCK_LINE = /^::([a-z][a-z-]*)[ \t]*$/m

/** A line or a body with each setting written by `write`. */
function withSettings(markdown: string, write: (setting: Setting) => string): string {
  return markdown.replace(DIRECTIVE, (_, name: string, attributes: string) => {
    if (name !== "setting") throw new Error(`:${name} is not a content directive`)
    const key = KEY.exec(attributes)?.[1]
    if (key === undefined) throw new Error(`:setting{${attributes}} needs key="…"`)
    const setting = Object.hasOwn(SETTINGS, key) ? SETTINGS[key] : undefined
    if (!setting) throw new Error(`:setting{key="${key}"} is not a business setting`)
    return write(setting)
  })
}

/** A content file's Markdown with its settings as their values, a contact as its link. */
const asMarkdown = (markdown: string) =>
  withSettings(markdown, ({ text, href }) => (href ? `[${text}](${href})` : text))

/**
 * A content file's words as plain text: its settings as their values and its links as their words.
 * A page's lead becomes its description for a search engine.
 */
export function plainText(markdown: string): string {
  return withSettings(markdown, ({ text }) => text).replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
}

/**
 * A content file's body in its order: stretches of Markdown, and between them the parts the store
 * draws.
 */
export function contentParts(body: string): (string | { block: ContentBlock })[] {
  // With one group in the pattern, split() puts each block's name between the stretches.
  return body
    .split(BLOCK_LINE)
    .map((part, index) => {
      if (index % 2 === 0) return asMarkdown(part)
      const block = CONTENT_BLOCKS.find((name) => name === part)
      if (!block) throw new Error(`::${part} is not a content directive`)
      return { block }
    })
    .filter((part) => typeof part !== "string" || part.trim() !== "")
}
