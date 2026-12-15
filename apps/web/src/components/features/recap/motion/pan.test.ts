import { describe, expect, it } from "vitest"
import { panTimings } from "./pan"

describe("panTimings", () => {
    it("travels at 60 px per second between the floor and the cap", () => {
        expect(panTimings(10, false).travel).toBe(500)
        expect(panTimings(60, false).travel).toBe(1000)
        expect(panTimings(500, false).travel).toBe(1600)
    })
    it("slides toward the text's start", () => {
        expect(panTimings(40, false).distance).toBe(-40)
        expect(panTimings(40, true).distance).toBe(40)
    })
})
