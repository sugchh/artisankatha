import { MessageRejected, type SendEmailCommand } from "@aws-sdk/client-sesv2"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import { createEmailSender, type NotificationToSend } from "../sender"
import type { SesClient } from "../ses"
import type { EmailTemplate } from "../templates"
import type { EmailBusiness } from "../templates/layout"

// The provider's way to send against its edge: a stand-in for SES's v2 client, which records each
// command and answers as told. The templates and the business record are fixtures; the layout has
// its own test (layout.unit.spec.tsx). ADR 0127: the old store's cases for its mock transport and
// for a placeholder support email are gone, since no mock stands in for SES and the business record
// holds no placeholder.

const BUSINESS: EmailBusiness = {
  trade_name: "ArtisanKatha",
  support: {
    email: "help@artisankatha.example",
    whatsapp: "+919876543210",
    hours: "8 am to 8 pm IST, every day",
  },
}

/** The storefront's origin, which serves the mark at the head of every email. */
const STOREFRONT_URL = "https://artisankatha.example"

const SES = { senderEmail: "orders@artisankatha.example" }

const greeting: EmailTemplate<{ name: string }> = {
  data: z.object({ name: z.string() }),
  compose: ({ name }) => ({
    subject: `नमस्ते ${name}, your ₹1,250 order`,
    preheader: "A note from the workshop",
    heading: `Hello ${name}`,
    body: <Text>Your stole is on the loom.</Text>,
  }),
}

const NOTIFICATION: NotificationToSend = {
  id: "noti_01TEST",
  to: "asha@example.com",
  channel: "email",
  template: "greeting",
  data: { name: "Asha" },
}

const LABELS = "template=greeting notification=noti_01TEST recipients=1"

function stubSes(answer: () => Promise<{ MessageId?: string }>) {
  const commands: SendEmailCommand[] = []
  const client: SesClient = {
    send: async (command) => {
      commands.push(command)
      return { ...(await answer()), $metadata: {} }
    },
  }
  return { client, commands }
}

function recordingLogger() {
  const lines: string[] = []
  const record = (message: string) => void lines.push(message)
  return { logger: { info: record, error: record }, lines }
}

function sesSender(
  answer: () => Promise<{ MessageId?: string }>,
  business: EmailBusiness = BUSINESS
) {
  const { client, commands } = stubSes(answer)
  const { logger, lines } = recordingLogger()
  const sender = createEmailSender({
    ses: client,
    senderEmail: SES.senderEmail,
    templates: { greeting },
    business,
    storefrontUrl: STOREFRONT_URL,
    markPath: "/email/mark.png",
    logger,
  })
  return { sender, commands, lines }
}

describe("the email sender on SES", () => {
  it("sends one email to one recipient, from the trade name, replying to support, in UTF-8, with the two tags", async () => {
    const { sender, commands, lines } = sesSender(async () => ({ MessageId: "0109-ses-message" }))

    const result = await sender.send(NOTIFICATION)

    expect(result).toEqual({ id: "0109-ses-message" })
    expect(commands).toHaveLength(1)
    const input = commands[0]!.input
    expect(input.FromEmailAddress).toBe('"ArtisanKatha" <orders@artisankatha.example>')
    expect(input.Destination).toEqual({ ToAddresses: ["asha@example.com"] })
    expect(input.ReplyToAddresses).toEqual(["help@artisankatha.example"])
    const simple = input.Content?.Simple
    expect(simple?.Subject).toEqual({
      Data: "नमस्ते Asha, your ₹1,250 order",
      Charset: "UTF-8",
    })
    expect(simple?.Body?.Html?.Charset).toBe("UTF-8")
    expect(simple?.Body?.Html?.Data).toContain("Your stole is on the loom.")
    expect(simple?.Body?.Text?.Charset).toBe("UTF-8")
    expect(simple?.Body?.Text?.Data).toContain("Hello Asha")
    expect(input.EmailTags).toEqual([
      { Name: "template", Value: "greeting" },
      { Name: "notification", Value: "noti_01TEST" },
    ])
    // No configuration set is named: the identity's default one applies (F.5).
    expect(input.ConfigurationSetName).toBeUndefined()
    expect(lines).toEqual([`email sent ${LABELS}`])
  })

  it("encodes a trade name that is not plain ASCII, as a From header must carry it", async () => {
    const { sender, commands } = sesSender(async () => ({ MessageId: "m" }), {
      ...BUSINESS,
      trade_name: "Kathā",
    })

    await sender.send(NOTIFICATION)

    expect(commands[0]!.input.FromEmailAddress).toBe(
      `=?UTF-8?B?${Buffer.from("Kathā").toString("base64")}?= <orders@artisankatha.example>`
    )
  })

  it.each([
    ["the recipient", { to: "asha@example.com\r\nBcc: eve@example.com" }, BUSINESS],
    ["the recipient", { to: "asha@example.com\nBcc: eve@example.com" }, BUSINESS],
    ["the recipient", { to: "asha@example.com\rBcc: eve@example.com" }, BUSINESS],
    [
      "the reply-to",
      {},
      { ...BUSINESS, support: { ...BUSINESS.support, email: "help@x.example\nBcc: e@x.example" } },
    ],
  ])("refuses a line break in %s before any call", async (_part, override, business) => {
    const { sender, commands, lines } = sesSender(async () => ({ MessageId: "m" }), business)

    const sending = sender.send({ ...NOTIFICATION, ...override })

    await expect(sending).rejects.toThrow(`email not sent code=header_injection ${LABELS}`)
    expect(commands).toHaveLength(0)
    expect(lines).toEqual([`email not sent code=header_injection ${LABELS}`])
  })

  // The store's own case (ADR 0127): the labels count one recipient, so the address is one.
  it.each(["Asha <asha@example.com>", "asha@example.com, eve@example.com", "asha"])(
    "refuses %s as a recipient before any call",
    async (to) => {
      const { sender, commands } = sesSender(async () => ({ MessageId: "m" }))

      await expect(sender.send({ ...NOTIFICATION, to })).rejects.toThrow(
        `email not sent code=invalid_recipient ${LABELS}`
      )
      expect(commands).toHaveLength(0)
    }
  )

  it("throws an SES error that survives the SDK's retries with PII-free labels only", async () => {
    const rejected = new MessageRejected({
      message:
        "Email address is not verified. The following identities failed the check in region AP-SOUTH-1: asha@example.com",
      $metadata: { httpStatusCode: 400 },
    })
    const { sender, lines } = sesSender(async () => Promise.reject(rejected))

    const failure = await sender.send(NOTIFICATION).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toBe(`email not sent code=MessageRejected ${LABELS}`)
    expect(lines).toEqual([`email not sent code=MessageRejected ${LABELS}`])
    expect(JSON.stringify([(failure as Error).message, lines])).not.toContain("asha")
  })

  it("names an error without a usable code as unknown", async () => {
    const { sender } = sesSender(async () =>
      Promise.reject(Object.assign(new Error("asha@example.com"), { name: "Bad name: asha" }))
    )

    await expect(sender.send(NOTIFICATION)).rejects.toThrow(`email not sent code=unknown ${LABELS}`)
  })

  it.each([
    ["unknown_template", { template: "no-such-template" }, "template=no-such-template"],
    ["invalid_data", { data: { name: 42 } }, "template=greeting"],
    // A label holds letters, digits, "_" and "-" only, like an SES tag value.
    ["unknown_template", { template: "greeting\nBcc: eve@example.com" }, "template=invalid"],
  ])("refuses with %s before any call", async (code, override, template) => {
    const { sender, commands } = sesSender(async () => ({ MessageId: "m" }))

    await expect(sender.send({ ...NOTIFICATION, ...override })).rejects.toThrow(
      `email not sent code=${code} ${template} notification=noti_01TEST recipients=1`
    )
    expect(commands).toHaveLength(0)
  })

  it("refuses a notification without its row id, which the notification tag needs", async () => {
    const { sender, commands } = sesSender(async () => ({ MessageId: "m" }))
    const { id: _id, ...withoutId } = NOTIFICATION

    await expect(sender.send(withoutId)).rejects.toThrow(
      "email not sent code=no_notification_id template=greeting notification=none recipients=1"
    )
    expect(commands).toHaveLength(0)
  })
})
