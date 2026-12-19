// GET /health answers 200 without asking the backend: the image's healthcheck and an uptime check
// read it (ADR 0146). With Cache Components, next build draws it ahead of time as a static answer,
// which is the point: it says the storefront's process is up, not that Medusa is.
export function GET() {
  return Response.json({ status: "ok" })
}
