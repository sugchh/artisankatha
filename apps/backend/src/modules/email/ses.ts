import {
  SendEmailCommand,
  SESv2Client,
  type Content,
  type SendEmailCommandOutput,
} from "@aws-sdk/client-sesv2"

import type { EmailSettings } from "../../config/env"

// Amazon SES, on its v2 API: one SendEmail with simple content for each email. The client takes the
// region and the send-only key from the settings, never from the SDK's own chain of places to look,
// so no other AWS key is ever used for SES. It keeps the SDK's standard retries (three tries in
// all, waiting longer each time, after throttling, a 5xx answer or a timeout) with 10 s for each
// try. In the backend's tests the settings point the client at the fake SES (tests/fakes, ADR
// 0127).

/** The one call the sender makes, which a test can stand in for. */
export type SesClient = Readonly<{
  send(command: SendEmailCommand): Promise<SendEmailCommandOutput>
}>

/** One rendered email, ready for SES. */
export type OutgoingEmail = Readonly<{
  from: string
  to: string
  replyTo: string
  subject: string
  html: string
  text: string
  /** SES's message tags: they come back in every bounce and complaint event. */
  tags: Readonly<{ template: string; notification: string }>
}>

/** The SES client the settings describe. */
export function createSesClient(settings: EmailSettings): SESv2Client {
  return new SESv2Client({
    region: settings.region,
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    // Only the settings' address, which production refuses: never the SDK's own AWS_ENDPOINT_URL
    // variables or ~/.aws/config, which no check reads.
    endpoint: settings.apiBaseUrl,
    ignoreConfiguredEndpointUrls: true,
    retryMode: "standard",
    maxAttempts: 3,
    // Without throwOnRequestTimeout the SDK only logs a request past its limit.
    requestHandler: { requestTimeout: 10_000, throwOnRequestTimeout: true },
  })
}

const utf8 = (data: string): Content => ({ Data: data, Charset: "UTF-8" })

/** SES's SendEmail for one email: one recipient, its HTML and text in UTF-8, and its two tags. */
export function sendEmailCommand(email: OutgoingEmail): SendEmailCommand {
  return new SendEmailCommand({
    FromEmailAddress: email.from,
    Destination: { ToAddresses: [email.to] },
    ReplyToAddresses: [email.replyTo],
    Content: {
      Simple: {
        Subject: utf8(email.subject),
        Body: { Html: utf8(email.html), Text: utf8(email.text) },
      },
    },
    EmailTags: [
      { Name: "template", Value: email.tags.template },
      { Name: "notification", Value: email.tags.notification },
    ],
  })
}
