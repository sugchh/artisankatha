/** A moment from Query, which answers a Date or a string, as ISO 8601 to the millisecond. */
export const iso = (value: string | Date) => new Date(value).toISOString()

/** A moment from Query as `iso` writes it, or null when there is none. */
export const isoOrNull = (value: string | Date | null | undefined) => (value ? iso(value) : null)
