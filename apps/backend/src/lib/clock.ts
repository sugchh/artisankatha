// The store's one reading of the time, for the checkout, the invoices and the order link. Every
// deadline of a hold, every check of one and the instant a delivery promise is frozen read now()
// here (ADR 0137), and so do an invoice's issue time and the financial year it is numbered in (ADR
// 0140), and the order link's token as it is minted and checked (ADR 0145). The integration tests
// can then move the booted store past a hold's ten minutes, past a link's 7 days, or into another
// financial year, in one call. Nothing in src/ replaces the clock. A test that does puts it back
// with the function it is given.

let clock: () => Date = () => new Date()

/** The current instant, as the store sees it. */
export function now(): Date {
  return clock()
}

/** Replaces the clock for a test, and answers the function that puts the wall clock back. */
export function overrideClock(next: () => Date): () => void {
  const previous = clock
  clock = next
  return () => {
    clock = previous
  }
}
