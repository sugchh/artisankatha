// Next.js hides an error that leaves a "use cache" function: whoever catches it gets another one,
// with no cause and no stack, that says only that its words were left out. The two share a digest,
// and Next.js keeps a digest that an error has already. So a read of Medusa that fails gets one
// here and is kept for a moment, and the report of the failure finds the error itself by it (ADR
// 0150). Without this, Sentry would file every failed read of the catalogue as one same empty issue.

const KEY = Symbol.for("artisankatha.hidden-errors")

/** How many are kept. A report follows its error within a page, so the newest few are enough. */
const MOST = 100

/** One for the whole server: next build writes this file into the pages and the route handlers apart. */
type Kept = { errors: Map<string, Error>; count: number }
const shared = globalThis as { [KEY]?: Kept }
const kept: Kept = (shared[KEY] ??= { errors: new Map(), count: 0 })

/** Keeps an error under a digest of its own, and gives it back to be thrown. */
export function keepError(error: unknown): unknown {
  if (!(error instanceof Error) || "digest" in error) return error
  kept.count += 1
  const digest = `read-${kept.count}`
  kept.errors.set(digest, error)
  for (const [oldest] of kept.errors) {
    if (kept.errors.size <= MOST) break
    kept.errors.delete(oldest)
  }
  return Object.assign(error, { digest })
}

/** The error that Next.js hid behind this one, or this one when it hid none. */
export function shownError(error: unknown): unknown {
  const digest = error instanceof Error && "digest" in error ? error.digest : undefined
  return (typeof digest === "string" && kept.errors.get(digest)) || error
}
