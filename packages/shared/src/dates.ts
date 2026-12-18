// Days for the store are read in India Standard Time with an explicit zone, whatever zone the
// process runs in, so an order placed at 01:00 IST falls on the day an Indian calendar shows. A day
// travels as `YYYY-MM-DD` text, which sorts and compares as text. The delivery promise is the one
// function that dates a delivery: the backend answers it for a PIN code, and the checkout writes it
// out. A rule that reads the time takes a clock, so that a test can fix the time: the old store's
// rules took `systemClock` in production. A tax document reads its IST month and its financial
// year here, and Admin's Order operations the operator's clock time.

const DAY_MS = 86_400_000
/** IST is five and a half hours ahead of UTC, all year. */
const IST_OFFSET_MS = 330 * 60_000

/** The time zone every day of the store is read in. */
export const IST_TIME_ZONE = "Asia/Kolkata"

/** A clock to pass in, so a rule that reads the time is tested at a time of its own. */
export type Clock = () => Date

/** The clock the store runs on: the current time. */
export const systemClock: Clock = () => new Date()

/** A calendar day in IST as `YYYY-MM-DD`. */
export type IsoDate = string

const SUNDAY = 0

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

/**
 * The IST calendar month of an instant as `YYYY-MM`, which compares as text: the month whose GST
 * return reports a tax document.
 */
export function istMonth(instant: Date): string {
  return istDate(instant).slice(0, 7)
}

/** April, the month India's financial year starts in. */
const FINANCIAL_YEAR_FIRST_MONTH = 4

/**
 * The financial year of an instant, 1 April to 31 March in IST, as the tax documents' numbers write
 * it: "26-27" for 2026-27, and "99-00" for 2099-2100. It turns at 00:00 IST on 1 April, which is
 * 18:30 UTC on 31 March.
 */
export function financialYear(instant: Date): string {
  const { year, month } = toISTParts(instant)
  const first = month >= FINANCIAL_YEAR_FIRST_MONTH ? year : year - 1
  const twoDigits = (value: number) => String(value % 100).padStart(2, "0")
  return `${twoDigits(first)}-${twoDigits(first + 1)}`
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

/**
 * The instant of a wall-clock time in India Standard Time, the other way round from `toISTParts`,
 * or null for a time the calendar doesn't have, such as 31 February or 24:00.
 */
export function fromISTParts(parts: ISTDateParts & Readonly<{ second: number }>): Date | null {
  const { year, month, day, hour, minute, second } = parts
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  // Date.UTC rolls a part past its end into the next one, so a time that comes back changed was
  // never on the calendar.
  const real =
    wall.getUTCFullYear() === year &&
    wall.getUTCMonth() === month - 1 &&
    wall.getUTCDate() === day &&
    wall.getUTCHours() === hour &&
    wall.getUTCMinutes() === minute &&
    wall.getUTCSeconds() === second
  return real ? new Date(wall.getTime() - IST_OFFSET_MS) : null
}

/** A time in IST as the operator reads it in Admin, on a 24-hour clock: "14:32", "00:10". */
export function formatISTClock(instant: Date): string {
  const { hour, minute } = toISTParts(instant)
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
}

/** A time in IST as people say it: "2:32 pm", "12:10 am", and "8 pm" on the hour. */
export function formatISTTime(instant: Date): string {
  const { hour, minute } = toISTParts(instant)
  const minutes = minute === 0 ? "" : `:${String(minute).padStart(2, "0")}`
  return `${hour % 12 || 12}${minutes} ${hour < 12 ? "am" : "pm"}`
}

/** A day with its year, "28 September 2026", the day and the month joined as `formatDay` joins them. */
export function formatFullDate(date: IsoDate): string {
  return `${formatDay(date)} ${date.slice(0, 4)}`
}

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" })

/** A day's month with its year, "October 2026": the month of packing the invoice's declaration states. */
export function formatMonthAndYear(date: IsoDate): string {
  return `${MONTH.format(new Date(parseDate(date)))} ${date.slice(0, 4)}`
}

const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" })

const weekday = (date: IsoDate) => WEEKDAY.format(new Date(parseDate(date)))

/** A day with its weekday, "Friday 2 October", as a sentence writes a delivery day. */
export function formatDayWithWeekday(date: IsoDate): string {
  return `${weekday(date)} ${formatDay(date)}`
}

// The first day of a range: the day alone when the last day shares its month, which the last day
// then names once.
function firstDay(from: IsoDate, to: IsoDate): string {
  return from.slice(0, 7) === to.slice(0, 7) ? String(Number(from.slice(8))) : formatDay(from)
}

/**
 * A range of days as running text writes it: "10 to 12 October", "30 October to 2 November", or
 * one day.
 */
export function formatDayRange(from: IsoDate, to: IsoDate): string {
  if (from === to) return formatDay(from)
  return `${firstDay(from, to)} to ${formatDay(to)}`
}

/**
 * A window of days as an order email ends "it should reach you": "between Saturday 24 and Tuesday
 * 27 October", "between Friday 30 October and Monday 2 November", or "on Saturday 24 October" for
 * one day. Checkout writes its window with `deliveryWindowSentence`, before the order exists.
 */
export function formatWindowWithWeekdays(from: IsoDate, to: IsoDate): string {
  if (from === to) return `on ${formatDayWithWeekday(to)}`
  return `between ${weekday(from)} ${firstDay(from, to)} and ${formatDayWithWeekday(to)}`
}

/**
 * Whether the store hands parcels to the courier on a day: Monday to Saturday, but not on the
 * holidays the operator keeps in the store switches.
 */
export function isDispatchDay(date: IsoDate, holidays: readonly IsoDate[]): boolean {
  return new Date(parseDate(date)).getUTCDay() !== SUNDAY && !holidays.includes(date)
}

/** The dispatch days of a week in words, as Help and the delivery policy write them. */
export const DISPATCH_WEEK = "Monday to Saturday"

/** The day a number of dispatch days after another. Zero days is the day itself. */
export function addDispatchDays(
  date: IsoDate,
  days: number,
  holidays: readonly IsoDate[]
): IsoDate {
  let current = date
  for (let counted = 0; counted < days;) {
    current = addCalendarDays(current, 1)
    if (isDispatchDay(current, holidays)) counted += 1
  }
  return current
}

/** The day a parcel leaves by, and the days it should arrive between. */
export type DeliveryPromise = Readonly<{
  dispatch_by: IsoDate
  window_start: IsoDate
  window_end: IsoDate
}>

/** The couriers' shortest and longest estimates, in calendar days from the dispatch. */
export type CourierEstimate = Readonly<{ minDays: number; maxDays: number }>

export type DeliveryPromiseInput = Readonly<{
  /** When the promise is made. */
  now: Date
  /** The IST hour a parcel must be ordered before to count from today. 0 means never today. */
  cutoffHourIst: number
  /** The longest dispatch lead time among the pieces, in dispatch days. */
  dispatchDaysMax: number
  etd: CourierEstimate
  /** Days added to the window's end, for the couriers' slow seasons. */
  festiveBufferDays: number
  /** The store's holidays, on which nothing is dispatched. */
  holidays: readonly IsoDate[]
}>

/**
 * The delivery promise. An order counts from today when today is a dispatch day and the IST hour
 * is before the cut-off, and from the next dispatch day otherwise, so a Sunday morning's order
 * counts from Monday like Saturday evening's. It leaves by that day plus the dispatch lead time,
 * in dispatch days. It arrives from that day plus the couriers' shortest estimate to their
 * longest plus the festive buffer, in calendar days, since couriers deliver on Sundays.
 */
export function deliveryPromise(input: DeliveryPromiseInput): DeliveryPromise {
  const { hour } = toISTParts(input.now)
  const today = istDate(input.now)
  const start =
    isDispatchDay(today, input.holidays) && hour < input.cutoffHourIst
      ? today
      : addDispatchDays(today, 1, input.holidays)
  const dispatchBy = addDispatchDays(start, input.dispatchDaysMax, input.holidays)
  return {
    dispatch_by: dispatchBy,
    window_start: addCalendarDays(dispatchBy, input.etd.minDays),
    window_end: addCalendarDays(dispatchBy, input.etd.maxDays + input.festiveBufferDays),
  }
}

/** What a delivery says while the courier gave no estimate: the date follows once it is packed. */
export const DELIVERY_DATE_TO_FOLLOW =
  "We'll email you the delivery date once your order is packed."

/**
 * The delivery promise in a sentence, as the checkout writes it: the day the order leaves and the
 * days it reaches the shopper, or that the date follows when the courier gave no estimate.
 */
export function deliveryWindowSentence(promise: DeliveryPromise | null): string {
  if (!promise) return DELIVERY_DATE_TO_FOLLOW
  return `Your order leaves by ${formatDayWithWeekday(promise.dispatch_by)} and reaches you ${formatDayRange(promise.window_start, promise.window_end)}.`
}
