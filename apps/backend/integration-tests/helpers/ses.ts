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

/** Every message the fake SES took for an address. */
export async function inbox(address: string): Promise<SentEmail[]> {
  const base = process.env.SES_API_BASE_URL
  if (!base) throw new Error("no fake SES: the HTTP tests' global setup starts it")
  const response = await fetch(`${base}/sent?to=${encodeURIComponent(address)}`)
  if (!response.ok) throw new Error(`the fake SES answered ${response.status}`)
  return ((await response.json()) as { messages: SentEmail[] }).messages
}
