import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cardRows } from "./cardContent"
import { compactNumber } from "../format"
import type { RecapChannel, RecapData, RecapMostReacted, RecapPerson } from "../types"

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const meera: RecapPerson = { user: "meera@example.com", full_name: "Meera Iyer", first_name: "Meera", channel: "dm", image: null, last_activity: "2026-12-01 10:00:00.000000", count: 40 }
const design: RecapChannel = { name: "c1", channel_name: "design", type: "Open", private: false, count: 10 }
const leadership: RecapChannel = { name: "c2", channel_name: "leadership", type: "Private", private: true, count: 8 }
const CUSTOM_EMOJI = "/files/party-parrot.gif"
const mostReacted: RecapMostReacted = {
    message: "m1", text: "Shipped", file: null, channel_name: "design", in_direct_message: false, count: 86,
    reactions: [
        { emoji: CUSTOM_EMOJI, is_custom: 1, count: 41 },
        { emoji: "🔥", is_custom: 0, count: 28 },
        { emoji: "❤️", is_custom: 0, count: 12 },
        { emoji: "👀", is_custom: 0, count: 5 },
    ],
}

const bare: RecapData = {
    available: true, year: 2026, qualifies: true, total_messages: 1200, threads: [], your_messages: 300,
    people: [], channels: [], channel: null, most_reacted: null, images: null, links: null, polls: null, viewed: false,
}

const full: RecapData = {
    ...bare,
    people: [meera],
    channels: [design, leadership],
    channel: design,
    most_reacted: mostReacted,
    images: { count: 104, picks: [] },
    links: { count: 5, sites: [], others: 0 },
    polls: { voted: 46, with_majority: 41, against_majority: 3 },
}

describe("cardRows", () => {
    it("puts the counts in one row and each named stat in its own", () => {
        const rows = cardRows(full)
        expect(rows.map((row) => row.map(({ value, label }) => [value, label]))).toEqual([
            [["104", "Images"], ["5", "Links"], ["46", "Polls"]],
            [["Meera", "Most messaged"]],
            [["design", "Top channel"]],
            [["86 reactions", "Most-reacted message"]],
        ])
        expect(rows[1][0].person).toBe(meera)
        expect(rows[2][0].channel).toBe(design)
        expect(rows[3][0].reactions).toEqual(mostReacted.reactions.slice(0, 3))
    })

    it("has no rows without personal extras", () => {
        expect(cardRows(bare)).toEqual([])
    })

    it("names a private channel like any other", () => {
        const rows = cardRows({ ...bare, channels: [leadership] })
        expect(rows).toEqual([[{ value: "leadership", label: "Top channel", channel: leadership }]])
    })

    it("keeps a custom emoji's path out of every value and label", () => {
        const text = cardRows(full).flat().flatMap(({ value, label }) => [value, label]).join(" ")
        expect(text).not.toContain(CUSTOM_EMOJI)
        expect(text).not.toContain("/files/")
    })

    it("says 1 reaction for one", () => {
        const one = { ...mostReacted, count: 1, reactions: [{ emoji: "🎉", is_custom: 0 as const, count: 1 }] }
        expect(cardRows({ ...bare, most_reacted: one })[0][0].value).toBe("1 reaction")
    })

    it("compacts a count from 10,000 and keeps one under it whole", () => {
        const rows = cardRows({ ...bare, images: { count: 12345, picks: [] }, links: { count: 9999, sites: [], others: 0 } })
        expect(rows[0].map(({ value }) => value)).toEqual([compactNumber(12345), (9999).toLocaleString()])
        expect(rows[0][0].value).not.toBe((12345).toLocaleString())
    })

    it("uses the full name when there is no first name", () => {
        const rows = cardRows({ ...bare, people: [{ ...meera, first_name: "" }] })
        expect(rows[0][0].value).toBe("Meera Iyer")
    })
})
