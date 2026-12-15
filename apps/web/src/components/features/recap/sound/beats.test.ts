import { describe, expect, it } from "vitest"
import { BEAT_SECONDS, LOOP_SECONDS, loopPlace, nextBeat } from "./beats"

describe("nextBeat", () => {
    it("is the following beat for a time between two", () => {
        expect(nextBeat(0.05 + 2.3 * BEAT_SECONDS, 0.05)).toBeCloseTo(0.05 + 3 * BEAT_SECONDS, 9)
    })
})

describe("loopPlace", () => {
    it("starts over with every pass", () => {
        expect(loopPlace(0.05 + 2 * LOOP_SECONDS + 3 * BEAT_SECONDS, 0.05)).toBeCloseTo(3 * BEAT_SECONDS, 9)
    })

    it("counts back from the loop's end for a time before the origin", () => {
        expect(loopPlace(0, 0.05)).toBeCloseTo(LOOP_SECONDS - 0.05, 9)
    })
})
