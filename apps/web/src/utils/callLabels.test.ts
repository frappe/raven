import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callEndedLabel, formatElapsed } from "./callLabels"

beforeEach(() => vi.stubGlobal("window", {}))
afterEach(() => vi.unstubAllGlobals())

describe("formatElapsed", () => {
    it.each([[0, "0:00"], [7.9, "0:07"], [725, "12:05"], [3725, "1:02:05"], [-3, "0:00"]])("%s seconds → %s", (seconds, label) => {
        expect(formatElapsed(seconds)).toBe(label)
    })
})

describe("callEndedLabel", () => {
    it.each([
        [720, 4, "Call ended, 12 min, 4 people."],
        [59, 2, "Call ended, under a minute, 2 people."],
        [60, 1, "Call ended, 1 min, 1 person."],
        [3590, 3, "Call ended, 1 hr, 3 people."],
        [3600, 3, "Call ended, 1 hr, 3 people."],
        [5400, 3, "Call ended, 1 hr 30 min, 3 people."],
    ])("%s seconds, %s people → %s", (seconds, people, label) => {
        expect(callEndedLabel(seconds, people)).toBe(label)
    })
})
