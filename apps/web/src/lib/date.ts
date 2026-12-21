import dayjs from 'dayjs'
import { parseDate } from 'chrono-node'
import _ from '@lib/translate'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'
import advancedFormat from 'dayjs/plugin/advancedFormat'
import relativeTime from 'dayjs/plugin/relativeTime'
import { patchBootCache } from '@utils/setup'
import type { TimeFormat } from '@utils/preferences'
dayjs.extend(utc)
dayjs.extend(timezone)
dayjs.extend(advancedFormat)
dayjs.extend(relativeTime)

const DEFAULT_TIME_ZONE = 'Asia/Kolkata'

/** Guarded: window is absent in tests/SSR */
const frappeBoot = typeof window !== 'undefined' ? window.frappe?.boot : undefined

export const SYSTEM_TIMEZONE = frappeBoot?.time_zone?.system || DEFAULT_TIME_ZONE


export const USER_DATE_FORMAT = (frappeBoot?.user?.defaults?.date_format?.toUpperCase() || frappeBoot?.sysdefaults?.date_format?.toUpperCase()
    || 'DD/MM/YYYY')

export const FRAPPE_DATETIME_FORMAT = 'YYYY-MM-DD HH:mm:ss'
export const FRAPPE_DATE_FORMAT = 'YYYY-MM-DD'
export const FRAPPE_TIME_FORMAT = 'HH:mm:ss'

export const formatDate = (date?: string | Date, format?: string) => {
  if (!format) {
    format = USER_DATE_FORMAT
  }

  if (date) {
    return dayjs(date).format(format)
  }
  return ""
}

export const getDateObject = (timestamp: string): dayjs.Dayjs => {
    // Check the input before the timezone step. dayjs.tz finds the zone offset through
    // Intl.DateTimeFormat, and Safari throws there on an invalid date where Chrome
    // returns Invalid Date. Callers get an invalid dayjs back and can test isValid().
    if (!timestamp || !dayjs(timestamp).isValid()) return dayjs(NaN)
    return dayjs.tz(timestamp, SYSTEM_TIMEZONE).local()
}

export const convertMillisecondsToReadableDate = (timestampInMilliseconds: number, format: string = 'hh:mm A (Do MMM)') => {

    return dayjs.unix(timestampInMilliseconds / 1000)
}

// Convert a Date object to Frappe datetime format string
export const convertDateToTimeString = (date: Date): string => {
    return dayjs(date).format(FRAPPE_DATETIME_FORMAT)
}

/** Whether the user reads times on a 24-hour clock: their Raven User time format, from boot. */
export const uses24HourClock = () => window.frappe?.boot?.raven_time_format === "24-hour"

/**
 * Shows times in a newly saved format. Reloads, since boot holds the format; the
 * installed app relaunches from its cached boot, so that copy is updated first.
 */
export const applyTimeFormat = (timeFormat: TimeFormat) => {
    patchBootCache({ raven_time_format: timeFormat })
    window.location.reload()
}

/**
 * The dayjs pattern for a clock time in the user's time format: "h:mm A" or "HH:mm".
 * Format every displayed time with it. `twelveHour` restyles the 12-hour form, e.g. "h:mma".
 */
export const clockFormat = (twelveHour = "h:mm A") => (uses24HourClock() ? "HH:mm" : twelveHour)

/**
 * Compact timestamp for sidebar/list rows, chat-app convention:
 * today → "9:34 AM" or "09:34", yesterday → "Yesterday", within the week → "Tuesday",
 * this year → "Jun 2", older → "Jun 2, 2025". ("3 days ago"-style relative
 * phrasing is too wordy for that slot.)
 */
export const formatRelativeDate = (timestamp?: string) => {
  if (!timestamp) return ""
  const d = getDateObject(timestamp)
  const startOfToday = dayjs().startOf("day")
  if (d.isAfter(startOfToday)) return d.format(clockFormat())
  if (d.isAfter(startOfToday.subtract(1, "day"))) return _("Yesterday")
  if (d.isAfter(startOfToday.subtract(6, "day"))) return d.format("dddd")
  if (d.isSame(dayjs(), "year")) return d.format("MMM D")
  return d.format("MMM D, YYYY")
}

/**
 * Utility function to convert a date string to a Date object
 * @param date
 * @returns
 */
export const toDate = (date: string, format: string = "YYYY-MM-DD") => {
  return dayjs(date, format).toDate()
}

/**
 * Parse a typed date: the user's date format first (strict), then chrono-node
 * natural language ("tomorrow", "1st July 2025"). Null when unresolvable.
 */
export const parseTypedDate = (raw: string): Date | null => {
  if (!raw) return null
  const strict = toDate(raw, USER_DATE_FORMAT)
  if (strict && !isNaN(strict.getTime())) return strict
  return parseDate(raw)
}