import { afterEach, describe, expect, it, vi } from "vitest"
import { hapticTap, hapticThud, hapticTick } from "./haptics"

afterEach(() => vi.unstubAllGlobals())

describe("haptics", () => {
    it("vibrates longer from a tap to a light tick to a thud", () => {
        const vibrate = vi.fn(() => true)
        vi.stubGlobal("navigator", { vibrate })
        hapticTap()
        hapticTick("light")
        hapticThud()
        expect(vibrate.mock.calls).toEqual([[5], [8], [15]])
    })

    it("never throws where there is nothing to vibrate", () => {
        vi.stubGlobal("navigator", {})
        vi.stubGlobal("document", undefined)
        expect(() => hapticThud()).not.toThrow()
    })
})
