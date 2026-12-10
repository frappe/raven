import { describe, expect, it } from "vitest"
import { PAN_DELAY_MS, panTimings } from "./pan"

const LONGEST_RUN_MS = 4350

describe("panTimings", () => {
    it("travels at 60 px per second between the floor and the cap", () => {
        expect(panTimings(10, false).travel).toBe(500)
        expect(panTimings(60, false).travel).toBe(1000)
        expect(panTimings(500, false).travel).toBe(1600)
    })
    it("holds and returns after the travel", () => {
        expect(panTimings(60, false).duration).toBe(1000 + 700 + 450)
    })
    it("never runs past the longest run", () => {
        for (const overflow of [1, 30, 96, 400, 5000]) {
            expect(PAN_DELAY_MS + panTimings(overflow, false).duration).toBeLessThanOrEqual(LONGEST_RUN_MS)
        }
        expect(PAN_DELAY_MS + panTimings(5000, false).duration).toBe(LONGEST_RUN_MS)
    })
    it("slides toward the text's start", () => {
        expect(panTimings(40, false).distance).toBe(-40)
        expect(panTimings(40, true).distance).toBe(40)
    })
})
