/** A moment from Query, which answers a Date or a string, as ISO 8601 to the millisecond. */
export const iso = (value: string | Date) => new Date(value).toISOString()
