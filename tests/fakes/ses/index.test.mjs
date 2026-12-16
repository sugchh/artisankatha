// npm test: the fake SES (ADR 0127) against the requests the backend's SES client sends
// (apps/backend/src/modules/email/ses.ts): a signed SendEmail is kept and listed by its recipient,
// an unsigned one or one with two recipients is refused, and an address nobody verified is refused
// as SES's sandbox refuses it. Runs under node:test, with no dependency.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, before, test } from "node:test"

import { ses } from "./index.mjs"

// The shape of a Signature Version 4 header for SES; the fake checks the scope, not the signature.
const SIGNED =
  "AWS4-HMAC-SHA256 Credential=AKIAFAKE/20261216/ap-south-1/ses/aws4_request, SignedHeaders=host, Signature=00"

let base
const server = createServer((request, response) =>
  ses(request, response, new URL(`/ses${request.url}`, "http://fakes"))
)
before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const message = (to, overrides = {}) => ({
  FromEmailAddress: '"ArtisanKatha" <orders@artisankatha.test>',
  Destination: { ToAddresses: [to] },
  ReplyToAddresses: ["help@artisankatha.test"],
  Content: {
    Simple: {
      Subject: { Data: "Email works", Charset: "UTF-8" },
      Body: { Html: { Data: "<p>Hi</p>" }, Text: { Data: "Hi" } },
    },
  },
  EmailTags: [
    { Name: "template", Value: "email-check" },
    { Name: "notification", Value: "noti_01TEST" },
  ],
  ...overrides,
})

const send = (body, authorization = SIGNED) =>
  fetch(`${base}/v2/email/outbound-emails`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization },
    body: JSON.stringify(body),
  })
const sentTo = async (to) =>
  (await (await fetch(`${base}/sent?to=${encodeURIComponent(to)}`)).json()).messages

test("keeps a signed message, answers its MessageId, and lists it by its recipient", async () => {
  const response = await send(message("asha@example.com"))

  assert.equal(response.status, 200)
  const { MessageId } = await response.json()
  assert.match(MessageId, /^fake-/)
  assert.deepEqual(await sentTo("asha@example.com"), [
    {
      id: MessageId,
      from: '"ArtisanKatha" <orders@artisankatha.test>',
      to: "asha@example.com",
      replyTo: ["help@artisankatha.test"],
      subject: "Email works",
      html: "<p>Hi</p>",
      text: "Hi",
      tags: { template: "email-check", notification: "noti_01TEST" },
    },
  ])
  assert.deepEqual(await sentTo("ravi@example.com"), [])
})

test("refuses a request that is not signed for SES", async () => {
  const response = await send(message("unsigned@example.com"), "Bearer something")

  assert.equal(response.status, 403)
  assert.equal(response.headers.get("x-amzn-errortype"), "MissingAuthenticationTokenException")
  assert.deepEqual(await sentTo("unsigned@example.com"), [])
})

test("refuses two recipients, no subject, and a tag SES would refuse", async () => {
  const two = message("a@example.com", {
    Destination: { ToAddresses: ["a@example.com", "b@example.com"] },
  })
  const noSubject = message("c@example.com", {
    Content: { Simple: { Body: { Text: { Data: "x" } } } },
  })
  const badTag = message("d@example.com", { EmailTags: [{ Name: "template", Value: "a b" }] })

  for (const body of [two, noSubject, badTag]) {
    const response = await send(body)
    assert.equal(response.status, 400)
    assert.equal(response.headers.get("x-amzn-errortype"), "BadRequestException")
  }
})

test("refuses an address nobody verified, as SES's sandbox does", async () => {
  const response = await send(message("unverified-shopper@example.com"))

  assert.equal(response.status, 400)
  assert.equal(response.headers.get("x-amzn-errortype"), "MessageRejected")
  assert.match((await response.json()).message, /not verified/)
  assert.deepEqual(await sentTo("unverified-shopper@example.com"), [])
})
