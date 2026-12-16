// A fake Amazon SES for the backend's tests (ADR 0127), mounted under /ses by server.mjs. It
// answers SES's v2 SendEmail, POST /ses/v2/email/outbound-emails, as SES's API reference writes
// it: a signed request with one recipient and simple content gets a MessageId. It keeps each
// message it takes, and GET /ses/sent?to=<address> lists them, so a test reads what was sent, as
// it would in an inbox. SES's sandbox refuses an address nobody verified: here an address whose
// name starts with "unverified" stands for one. Nothing here reaches AWS.

const SEND = "/ses/v2/email/outbound-emails"
// What SES allows in a message tag's name and value.
const TAG = /^[A-Za-z0-9_-]{1,256}$/

/** Every message taken since the server started, oldest first. */
const sent = []

function json(response, status, body, errorType) {
  const headers = { "content-type": "application/json" }
  // The SDK reads an error's code from this header, as SES sends it.
  if (errorType) headers["x-amzn-errortype"] = errorType
  response.writeHead(status, headers)
  response.end(JSON.stringify(body))
}

const refuse = (response, status, errorType, message) =>
  json(response, status, { message }, errorType)

async function bodyOf(request) {
  let body = ""
  for await (const chunk of request) body += chunk
  try {
    return JSON.parse(body) ?? {}
  } catch {
    return {}
  }
}

// A request signed for SES with AWS's Signature Version 4, whatever the key: the fake checks that
// the client signs, not which key it holds.
const signedForSes = (authorization = "") =>
  /^AWS4-HMAC-SHA256 Credential=[^/]+\/\d{8}\/[a-z0-9-]+\/ses\/aws4_request, /.test(authorization)

/** What a SendEmail body is missing, or nothing when it is a message the fake can keep. */
function fault(body) {
  const to = body.Destination?.ToAddresses
  const simple = body.Content?.Simple
  if (typeof body.FromEmailAddress !== "string") return "FromEmailAddress is required"
  if (!Array.isArray(to) || to.length !== 1) return "the fake takes exactly one To address"
  if (typeof simple?.Subject?.Data !== "string") return "Content.Simple.Subject is required"
  if (simple.Body?.Html === undefined && simple.Body?.Text === undefined) {
    return "Content.Simple.Body needs Html or Text"
  }
  const tags = body.EmailTags ?? []
  if (!tags.every((tag) => TAG.test(tag.Name) && TAG.test(tag.Value))) {
    return "a tag holds a character SES refuses"
  }
  return undefined
}

async function sendEmail(request, response) {
  if (!signedForSes(request.headers.authorization)) {
    return refuse(
      response,
      403,
      "MissingAuthenticationTokenException",
      "Missing Authentication Token"
    )
  }
  const body = await bodyOf(request)
  const problem = fault(body)
  if (problem) return refuse(response, 400, "BadRequestException", problem)
  const [to] = body.Destination.ToAddresses
  if (/^unverified/i.test(to)) {
    return refuse(
      response,
      400,
      "MessageRejected",
      `Email address is not verified. The following identities failed the check in region AP-SOUTH-1: ${to}`
    )
  }
  const { Subject, Body } = body.Content.Simple
  const message = {
    id: `fake-${crypto.randomUUID()}`,
    from: body.FromEmailAddress,
    to,
    replyTo: body.ReplyToAddresses ?? [],
    subject: Subject.Data,
    html: Body.Html?.Data ?? null,
    text: Body.Text?.Data ?? null,
    tags: Object.fromEntries((body.EmailTags ?? []).map((tag) => [tag.Name, tag.Value])),
  }
  sent.push(message)
  json(response, 200, { MessageId: message.id })
}

export async function ses(request, response, url) {
  if (url.pathname === SEND && request.method === "POST") return sendEmail(request, response)
  if (url.pathname === "/ses/sent" && request.method === "GET") {
    const to = url.searchParams.get("to")
    return json(response, 200, { messages: sent.filter((message) => message.to === to) })
  }
  json(response, 404, { error: "no fake answers this path yet" })
}
