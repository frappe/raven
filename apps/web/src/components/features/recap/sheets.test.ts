import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { sheetIds } from "./sheets"
import { recapUpdates } from "./sheets/copy/updates"
import { inRecapSeason, pollDelay, recapEntry, shouldPoll } from "@hooks/useYearRecap"
import type { RecapData, RecapPerson, YearRecap } from "./types"

beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const person = (user: string, last_activity: string, count = 1): RecapPerson => ({
    user, full_name: user, first_name: user, image: null, last_activity, count,
})

const fullRecap: RecapData = {
    available: true,
    year: 2026,
    qualifies: true,
    total_messages: 1200,
    threads: [{ thread: "t1", title: "Launch", channel_name: "#design", replies: 4, participants: [] }],
    your_messages: 300,
    people: [person("meera@example.com", "2026-12-01 10:00:00.000000"), person("priya@example.com", "2026-12-02 10:00:00.000000")],
    channels: [{ name: "c1", channel_name: "design", type: "Open", private: false, count: 10 }],
    most_reacted: { message: "m1", text: "Shipped", file: null, channel_name: "#design", in_direct_message: false, count: 3, reactions: [] },
    images: { count: 104, picks: [] },
    links: { count: 5, sites: [], others: 0 },
    polls: { voted: 46, with_majority: 41, against_majority: 3 },
    viewed: false,
}

const bareRecap: RecapData = {
    available: true,
    year: 2026,
    qualifies: true,
    total_messages: 10,
    threads: [],
    your_messages: 0,
    people: [],
    channels: [],
    most_reacted: null,
    images: null,
    links: null,
    polls: null,
    viewed: false,
}

describe("sheetIds", () => {
    it("shows the cover alone while the recap is counting", () => {
        expect(sheetIds()).toEqual(["cover"])
    })
    it("lists the sheets for a qualifying recap", () => {
        expect(sheetIds(fullRecap)).toEqual(["cover", "total", "people", "channels", "threads", "images", "links", "polls", "reacted", "updates", "finale"])
    })
    it("lists only the shared sheets without personal data", () => {
        expect(sheetIds(bareRecap)).toEqual(["cover", "total", "updates", "finale"])
    })
    it("orders channels and threads without people", () => {
        const recap = { ...bareRecap, channels: fullRecap.channels, threads: fullRecap.threads }
        expect(sheetIds(recap)).toEqual(["cover", "total", "channels", "threads", "updates", "finale"])
    })
    it("shows people for one person", () => {
        const recap = { ...bareRecap, people: [person("meera@example.com", "2026-12-01 10:00:00.000000")] }
        expect(sheetIds(recap)).toEqual(["cover", "total", "people", "updates", "finale"])
    })
    it("shows the quiet sheet when the user does not qualify", () => {
        expect(sheetIds({ ...fullRecap, qualifies: false })).toEqual(["cover", "quiet"])
    })
    it("omits updates for a year without any", () => {
        expect(sheetIds({ ...fullRecap, year: 2025 })).toEqual(["cover", "total", "people", "channels", "threads", "images", "links", "polls", "reacted", "finale"])
    })
    it("shows images and links each on its own", () => {
        expect(sheetIds({ ...bareRecap, images: fullRecap.images })).toEqual(["cover", "total", "images", "updates", "finale"])
        expect(sheetIds({ ...bareRecap, links: fullRecap.links })).toEqual(["cover", "total", "links", "updates", "finale"])
    })
    it("shows polls on their own", () => {
        expect(sheetIds({ ...bareRecap, polls: fullRecap.polls })).toEqual(["cover", "total", "polls", "updates", "finale"])
    })
    it("ends with the finale on a qualifying site", () => {
        expect(sheetIds(fullRecap).pop()).toBe("finale")
        expect(sheetIds(bareRecap).pop()).toBe("finale")
    })
    it("never shows the finale on a quiet site or while counting", () => {
        expect(sheetIds({ ...fullRecap, qualifies: false })).not.toContain("finale")
        expect(sheetIds()).not.toContain("finale")
    })
    it("shows the most-reacted message on its own", () => {
        expect(sheetIds({ ...bareRecap, most_reacted: fullRecap.most_reacted })).toEqual(["cover", "total", "reacted", "updates", "finale"])
    })
})

describe("recapUpdates", () => {
    it("has six updates for 2026 and none for other years", () => {
        const updates = recapUpdates(2026)
        expect(updates).toHaveLength(6)
        expect(updates[0].title).toBe("Raven v3")
        expect(updates[5].title).toBe("Reminders")
        expect(recapUpdates(2025)).toEqual([])
    })
})

describe("shouldPoll", () => {
    const pending: YearRecap = { available: true, pending: true, year: 2026 }
    it("polls a pending or unopened recap under 20 attempts", () => {
        expect(shouldPoll(pending, 0)).toBe(true)
        expect(shouldPoll(pending, 19)).toBe(true)
        expect(shouldPoll(pending, 20)).toBe(false)
        expect(shouldPoll({ available: false }, 0)).toBe(true)
        expect(shouldPoll({ available: false }, 20)).toBe(false)
        expect(shouldPoll(fullRecap, 0)).toBe(false)
        expect(shouldPoll(undefined, 0)).toBe(false)
    })
})

describe("pollDelay", () => {
    const pending: YearRecap = { available: true, pending: true, year: 2026 }
    it("waits a second for the first three polls, then three", () => {
        expect(pollDelay(pending, 1)).toBe(1000)
        expect(pollDelay(pending, 3)).toBe(1000)
        expect(pollDelay(pending, 4)).toBe(3000)
    })
    it("waits three hours for a recap that has not opened", () => {
        expect(pollDelay({ available: false }, 0)).toBe(3 * 60 * 60 * 1000)
    })
})

describe("inRecapSeason", () => {
    it("runs Dec 19 to Jan 6 inclusive", () => {
        expect(inRecapSeason(new Date(2026, 11, 18))).toBe(false)
        expect(inRecapSeason(new Date(2026, 11, 19))).toBe(true)
        expect(inRecapSeason(new Date(2027, 0, 6, 23, 59))).toBe(true)
        expect(inRecapSeason(new Date(2027, 0, 7))).toBe(false)
    })
})

describe("recapEntry", () => {
    it("offers the banner for an unviewed qualifying recap", () => {
        expect(recapEntry(fullRecap)).toEqual({ year: 2026, banner: true, link: false })
    })
    it("falls back to the link once viewed or not qualifying", () => {
        expect(recapEntry({ ...fullRecap, viewed: true })).toEqual({ year: 2026, banner: false, link: true })
        expect(recapEntry({ ...bareRecap, qualifies: false })).toEqual({ year: 2026, banner: false, link: true })
    })
    it("falls back to the link once this year's banner is dismissed", () => {
        expect(recapEntry(fullRecap, 2026)).toEqual({ year: 2026, banner: false, link: true })
        expect(recapEntry(fullRecap, 2025)).toEqual({ year: 2026, banner: true, link: false })
    })
    it("offers nothing while pending, unavailable or missing", () => {
        const none = { banner: false, link: false }
        expect(recapEntry({ available: true, pending: true, year: 2026 })).toEqual(none)
        expect(recapEntry({ available: false })).toEqual(none)
        expect(recapEntry(undefined)).toEqual(none)
    })
})
