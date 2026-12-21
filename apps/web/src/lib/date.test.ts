import dayjs from "dayjs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FRAPPE_DATETIME_FORMAT, SYSTEM_TIMEZONE, applyTimeFormat, clockFormat, formatRelativeDate } from "./date"

/** Boot as the app sees it for a user with this Raven User time format. */
const stubTimeFormat = (timeFormat: "12-hour" | "24-hour") =>
    vi.stubGlobal("window", { frappe: { boot: { raven_time_format: timeFormat } } })

afterEach(() => vi.unstubAllGlobals())

describe("clockFormat", () => {
    it("is a 12-hour pattern for a 12-hour user", () => {
        stubTimeFormat("12-hour")
        expect(clockFormat()).toBe("h:mm A")
    })

    it("is a 24-hour pattern for a 24-hour user", () => {
        stubTimeFormat("24-hour")
        expect(clockFormat()).toBe("HH:mm")
    })

    it("keeps a surface's own 12-hour styling out of the 24-hour pattern", () => {
        stubTimeFormat("12-hour")
        expect(clockFormat("h:mma")).toBe("h:mma")
        stubTimeFormat("24-hour")
        expect(clockFormat("h:mma")).toBe("HH:mm")
    })
})

describe("formatRelativeDate", () => {
    // 9:15 PM local.
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(2026, 5, 15, 21, 15))
    })
    afterEach(() => vi.useRealTimers())

    /** The stored (server timezone) string for a local moment. */
    const stored = (local: dayjs.Dayjs) => local.tz(SYSTEM_TIMEZONE).format(FRAPPE_DATETIME_FORMAT)

    it("shows today's time on a 24-hour clock for a 24-hour user", () => {
        stubTimeFormat("24-hour")
        expect(formatRelativeDate(stored(dayjs()))).toBe("21:15")
    })

    it("shows the date without a time for older timestamps", () => {
        stubTimeFormat("24-hour")
        expect(formatRelativeDate(stored(dayjs().subtract(20, "day")))).toBe("May 26")
    })
})

describe("applyTimeFormat", () => {
    it("updates the cached boot the installed app relaunches from, then reloads", () => {
        const data: Record<string, string> = { "raven-boot-cache": JSON.stringify({ raven_time_format: "12-hour", user: { name: "a" } }) }
        vi.stubGlobal("localStorage", { getItem: (key: string) => data[key] ?? null, setItem: (key: string, value: string) => { data[key] = value } })
        const reload = vi.fn()
        vi.stubGlobal("window", { location: { reload } })

        applyTimeFormat("24-hour")

        expect(JSON.parse(data["raven-boot-cache"])).toEqual({ raven_time_format: "24-hour", user: { name: "a" } })
        expect(reload).toHaveBeenCalledOnce()
    })
})
