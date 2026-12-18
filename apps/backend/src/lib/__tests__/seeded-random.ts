// A small seeded generator for the property tests (the invoice sum property
// in the unit tier and in the booted suite): the same seed draws the same
// cases, so a failing case is replayed from the seed its assertion names.

export type SeededRandom = Readonly<{
  /** A whole number from `min` to `max`, both included. */
  int: (min: number, max: number) => number
  pick: <T>(values: readonly T[]) => T
}>

/** mulberry32: 32 bits of state, enough to spread a few hundred seeds. */
export function seededRandom(seed: number): SeededRandom {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1))
  return { int, pick: (values) => values[int(0, values.length - 1)]! }
}
