// Days for the store are read in India Standard Time with an explicit zone, whatever zone the
// process runs in, so an order placed at 01:00 IST falls on the day an Indian calendar shows. A day
// travels as `YYYY-MM-DD` text, which sorts and compares as text. The rest of the old store's
// calendar (the delivery promise, the dispatch days, the financial year) comes with the slices that
// use it.

const DAY_MS = 86_400_000

/** The time zone every day of the store is read in. */
const IST_TIME_ZONE = "Asia/Kolkata"

/** A calendar day in IST as `YYYY-MM-DD`. */
export type IsoDate = string

type ISTDateParts = Readonly<{
  year: number
  month: number
  day: number
  hour: number
  minute: number
}>

const IST_PARTS = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
})

/** The wall-clock date and time of an instant in India Standard Time. */
export function toISTParts(instant: Date): ISTDateParts {
  const parts: Record<string, number> = {}
  for (const { type, value } of IST_PARTS.formatToParts(instant)) {
    if (type !== "literal") parts[type] = Number(value)
  }
  return {
    year: parts["year"] ?? 0,
    month: parts["month"] ?? 0,
    day: parts["day"] ?? 0,
    hour: parts["hour"] ?? 0,
    minute: parts["minute"] ?? 0,
  }
}

// A day is carried as its UTC midnight: a day is always 86,400 s there and IST has no daylight
// saving, so the weekday comes out as on an Indian wall calendar.
function parseDate(date: IsoDate): number {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number)
  return Date.UTC(year, month - 1, day)
}

function formatDate(midnight: number): IsoDate {
  return new Date(midnight).toISOString().slice(0, 10)
}

/** The day a number of days after another, or before it when the number is negative. */
export function addCalendarDays(date: IsoDate, days: number): IsoDate {
  return formatDate(parseDate(date) + days * DAY_MS)
}

/** The calendar days from one day to another: positive when `to` is the later day. */
export function calendarDaysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((parseDate(to) - parseDate(from)) / DAY_MS)
}

/** The IST calendar day of an instant. */
export function istDate(instant: Date): IsoDate {
  const { year, month, day } = toISTParts(instant)
  return formatDate(Date.UTC(year, month - 1, day))
}

const DAY_AND_MONTH = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
})

/**
 * A day written out, "25 September": the day and the month joined by a no-break space, so a line
 * never breaks between them.
 */
export function formatDay(date: IsoDate): string {
  return DAY_AND_MONTH.format(new Date(parseDate(date))).replace(" ", " ")
}

const DAY_AND_SHORT_MONTH = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})

/**
 * A day in short form, "2 Oct", joined as `formatDay` joins it: the arrival badge's alone, since
 * every other day the store writes is written out. en-IN shortens September to "Sept".
 */
export function formatShortDay(date: IsoDate): string {
  return DAY_AND_SHORT_MONTH.format(new Date(parseDate(date))).replace(" ", "\u00a0")
}

const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" })

/** A day with its weekday, "Friday 2 October", as a sentence writes a delivery day. */
export function formatDayWithWeekday(date: IsoDate): string {
  return `${WEEKDAY.format(new Date(parseDate(date)))} ${formatDay(date)}`
}

/**
 * A range of days as running text writes it: "10 to 12 October", "30 October to 2 November", or
 * one day.
 */
export function formatDayRange(from: IsoDate, to: IsoDate): string {
  if (from === to) return formatDay(from)
  // The first day alone when the last day shares its month, which the last day then names once.
  const first =
    from.slice(0, 7) === to.slice(0, 7) ? String(Number(from.slice(8))) : formatDay(from)
  return `${first} to ${formatDay(to)}`
}
