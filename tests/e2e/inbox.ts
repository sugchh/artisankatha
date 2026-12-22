import { expect } from "@playwright/test"

import { FAKES } from "./stack/addresses"

// The emails the backend sent through the fake SES (tests/fakes, ADR 0127), as a shopper reads
// them: Register's code (ADR 0130), the password link (ADR 0131) and the order link in an order's
// confirmation (ADR 0145). The fake keeps every message until the run ends, so a journey reads its
// own addresses' newest.

type SentEmail = Readonly<{ to: string; subject: string; text: string | null }>

/** The text of the newest email to an address with a subject, once one has arrived. */
export async function newestText(address: string, subject: string): Promise<string> {
  let text: string | null | undefined
  await expect
    .poll(async () => {
      const answer = await fetch(`${FAKES}/ses/sent?to=${encodeURIComponent(address)}`)
      const { messages } = (await answer.json()) as { messages: SentEmail[] }
      text = messages.filter((message) => message.subject === subject).at(-1)?.text
      return typeof text === "string"
    })
    .toBe(true)
  return text!
}

/** The code in the newest code email to an address. */
export async function codeFor(address: string): Promise<string> {
  const text = await newestText(address, "Your code to finish signing up")
  return text.match(/\b\d{6}\b/)![0]
}

/** The link in the newest password email to an address. */
export async function resetLinkFor(address: string): Promise<string> {
  const text = await newestText(address, "Your link to set a new password")
  return text.match(/https?:\/\/\S+\/reset-password\/[A-Za-z0-9_.-]+/)![0]
}

/** The order link in the confirmation of the order with this number, sent to an address. */
export async function orderLinkFor(address: string, displayId: number): Promise<string> {
  const text = await newestText(address, `We've got your order AK-${displayId}`)
  return text.match(/https?:\/\/\S+\/order\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/)![0]
}
