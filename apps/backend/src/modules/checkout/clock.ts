// The checkout's one reading of the time (ADR 0137): every deadline of a hold, every check of one
// and the instant a delivery promise is frozen read now() here, so the integration tests can move
// the booted store past a hold's ten minutes in one call instead of waiting. Nothing in src/
// replaces the clock. A test that does puts it back with the function it is given.

let clock: () => Date = () => new Date()

/** The current instant, as the checkout sees it. */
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
