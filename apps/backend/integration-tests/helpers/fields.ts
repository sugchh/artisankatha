// The STORE_FIELDS contract's check (ADR 0136): every listed path must reach a key on every object
// along the way. An empty array on the way means the fixture can't vouch for what is under it.
export function missingPaths(value: unknown, paths: readonly string[]): string[] {
  return paths.filter((path) => !reaches(value, path.split(".")))
}

function reaches(value: unknown, segments: string[]): boolean {
  if (segments.length === 0) return true
  if (Array.isArray(value)) {
    return value.length > 0 && value.every((item) => reaches(item, segments))
  }
  if (typeof value !== "object" || value === null) return false
  const [head, ...rest] = segments
  if (!Object.prototype.hasOwnProperty.call(value, head)) return false
  return reaches((value as Record<string, unknown>)[head], rest)
}
