import type { INotificationModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { config } from "../../src/config/env"

// The fake SES as the backend's HTTP tests read it (ADR 0127): fakes-start.mjs starts it and puts
// its address in SES_API_BASE_URL, and what it took is what the backend sent. It keeps every
// message until the run ends, so a test sends to addresses of its own run.

/** One message the fake SES took, as tests/fakes/ses/index.mjs keeps it. */
export type SentEmail = Readonly<{
  id: string
  from: string
  to: string
  replyTo: string[]
  subject: string
  html: string | null
  text: string | null
  tags: Readonly<Record<string, string>>
}>

// The fetch of the test's process, kept as this file loads: a suite's stand-in for Razorpay or
// Shiprocket replaces globalThis.fetch and refuses any address it doesn't expect.
const realFetch = globalThis.fetch

/** Asks the fake SES on a path of its own, and answers its JSON. */
async function askFake(path: string, init?: RequestInit): Promise<unknown> {
  const base = process.env.SES_API_BASE_URL
  if (!base) throw new Error("no fake SES: the HTTP tests' global setup starts it")
  const response = await realFetch(`${base}${path}`, init)
  if (!response.ok) throw new Error(`the fake SES answered ${response.status}`)
  return response.json()
}

/** Every message the fake SES took for an address. */
export async function inbox(address: string): Promise<SentEmail[]> {
  const answer = await askFake(`/sent?to=${encodeURIComponent(address)}`)
  return (answer as { messages: SentEmail[] }).messages
}

/** The emails to an address that the fake SES holds: each is under way until the hold ends. */
export type Hold = Readonly<{
  /** Waits until this many are under way at once, for up to a minute. */
  untilUnderWay: (count: number) => Promise<void>
  /** How many are under way now. */
  underWay: () => Promise<number>
  /** Takes and answers the ones under way, and every later one at once. */
  end: () => Promise<void>
}>

/** Has the fake SES hold its answer to each email to an address from now on. */
export async function holdEmailsTo(address: string): Promise<Hold> {
  const path = `/_fake/addresses/${encodeURIComponent(address)}`
  const underWay = async () => ((await askFake(path)) as { held: number }).held
  await askFake(`${path}/hold`, { method: "POST" })
  return {
    underWay,
    untilUnderWay: (count) => eventually(async () => (await underWay()) === count, 60_000),
    end: async () => void (await askFake(`${path}/release`, { method: "POST" })),
  }
}

/**
 * The messages to an address that one notification sent, by the tag the store's sender puts on each
 * (ADR 0127): an inbox of the tests' own, such as the operator's alert's, gathers every test's mail.
 */
export async function sentBy(address: string, notificationId: string): Promise<SentEmail[]> {
  return (await inbox(address)).filter(({ tags }) => tags.notification === notificationId)
}

/** Medusa's Notification module, whose type leaves out its own way to update a row. */
export const notificationsOf = (container: MedusaContainer) =>
  container.resolve(Modules.NOTIFICATION) as INotificationModuleService & {
    updateNotifications: (row: { id: string; status: string }) => Promise<unknown>
  }

/** How an email went: what Medusa's row says of it, and how many the fake SES took. */
export type EmailOutcome = Readonly<{ status: string | undefined; came: number }>

/** An email that went, once. */
export const SENT: EmailOutcome = { status: "success", came: 1 }

/** How the emails about these records went, by template. One that nothing began to send isn't there. */
export async function emailsAbout(
  container: MedusaContainer,
  ...ids: string[]
): Promise<Record<string, EmailOutcome>> {
  const rows = await notificationsOf(container).listNotifications({ resource_id: ids })
  const emails = rows.map(async ({ id, to, template, status }) => {
    const came = (await sentBy(to, id)).length
    return [template, { status, came }] as const
  })
  return Object.fromEntries(await Promise.all(emails))
}

/** Every message the fake SES took for an address from one template, by the tag the sender puts on each. */
export async function sentWith(address: string, template: string): Promise<SentEmail[]> {
  return (await inbox(address)).filter(({ tags }) => tags.template === template)
}

/** Waits for a check to hold, asking again every 100 ms, for up to 10 seconds. */
export async function eventually(check: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const until = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() > until) throw new Error("waited too long")
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** The newest message the fake SES took for an address with a subject, once one has come. */
export async function newestEmail(address: string, subject: string): Promise<SentEmail> {
  const matching = async () => (await inbox(address)).filter((email) => email.subject === subject)
  await eventually(async () => (await matching()).length > 0)
  return (await matching()).at(-1)!
}

/** The code in the newest code email to an address, as the shopper reads it (ADR 0130). */
export async function codeIn(address: string): Promise<string> {
  const { text } = await newestEmail(address, "Your code to finish signing up")
  const code = text?.match(/\b\d{6}\b/)?.[0]
  if (!code) throw new Error("the code email carried no code")
  return code
}

const PASSWORD_LINK_SUBJECT = "Your link to set a new password"

/** The token in a password email's link, as the shopper opens it (ADR 0131). */
function resetTokenOf({ text }: SentEmail): string {
  const link = text?.match(/\/reset-password\/([A-Za-z0-9_.-]+)/)
  if (!link) throw new Error("the password email carried no link")
  return link[1]!
}

/** The token in the newest password email's link to an address (ADR 0131). */
export async function resetTokenIn(address: string): Promise<string> {
  return resetTokenOf(await newestEmail(address, PASSWORD_LINK_SUBJECT))
}

/** Every password email the fake SES took for an address. */
export async function passwordEmailsTo(address: string): Promise<SentEmail[]> {
  return (await inbox(address)).filter(({ subject }) => subject === PASSWORD_LINK_SUBJECT)
}

/** The token in each password email's link to an address, once this many have come. */
export async function resetTokensIn(address: string, count: number): Promise<string[]> {
  await eventually(async () => (await passwordEmailsTo(address)).length === count)
  return (await passwordEmailsTo(address)).map(resetTokenOf)
}

/**
 * The token in an order email's link to the order, "See your order <STOREFRONT_URL>/order/<token>"
 * in its text (ADR 0145). Throws for an email without one.
 */
export function orderLinkTokenIn(text: string | null): string {
  if (config.phase !== "run") throw new Error("the HTTP tests run with the run phase's settings")
  const links = new URL("/order/", config.storefrontUrl).href
  const link = text?.match(/See your order (\S+)/)?.[1]
  if (!link?.startsWith(links)) throw new Error(`the email carried no link under ${links}`)
  return link.slice(links.length)
}
