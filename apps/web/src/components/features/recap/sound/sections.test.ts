import { describe, expect, it } from "vitest"
import type { SheetId } from "../sheets"
import { hasOpening, sectionAfter, sectionFor, sectionUrl, type SectionId } from "./sections"

const SHEETS: SheetId[] = ["cover", "total", "people", "channels"]

/** Every section, checked by the compiler against the type. */
const ALL_SECTIONS: Record<SectionId, true> = {
    cover: true, total: true, people: true, "people-answer": true, channels: true, threads: true, images: true,
    links: true, polls: true, reacted: true, updates: true, finale: true, quiet: true,
}

describe("hasOpening", () => {
    it("is true for the quiz's answer and the finale alone", () => {
        const withOpening = (Object.keys(ALL_SECTIONS) as SectionId[]).filter(hasOpening)
        expect(withOpening).toEqual(["people-answer", "finale"])
    })
})

describe("sectionFor", () => {
    it("gives the people sheet its answer section once the quiz is answered", () => {
        expect(sectionFor("people", false)).toBe("people")
        expect(sectionFor("people", true)).toBe("people-answer")
    })

    it("gives every other sheet its own section", () => {
        expect(sectionFor("total", true)).toBe("total")
    })
})

describe("sectionAfter", () => {
    it("is the quiz's answer while the quiz is asking", () => {
        expect(sectionAfter(SHEETS, 2, false)).toBe("people-answer")
    })

    it("is the following sheet's section otherwise", () => {
        expect(sectionAfter(SHEETS, 2, true)).toBe("channels")
        expect(sectionAfter(SHEETS, 0, false)).toBe("total")
    })

    it("is the answer section for an answered quiz that comes next", () => {
        expect(sectionAfter(SHEETS, 1, true)).toBe("people-answer")
    })

    it("is nothing after the last sheet", () => {
        expect(sectionAfter(SHEETS, 3, false)).toBeUndefined()
    })
})

describe("sectionUrl", () => {
    it("has a file for every section", () => {
        for (const section of Object.keys(ALL_SECTIONS) as SectionId[]) {
            expect(sectionUrl(section)).toMatch(new RegExp(`${section}.*\\.mp3$`))
        }
    })
})
