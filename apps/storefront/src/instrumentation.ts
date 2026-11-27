// Next.js runs register once as a server starts (next dev, next start), and never during
// next build. Reading the settings here stops a start that has a missing or wrong value, and
// the refusal lists each one (ADR 0018). The import sits inside the function, as Next.js's
// guide asks. The edge runtime, which the store never uses, skips it.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { env } = await import("./lib/env")
  env()
}
