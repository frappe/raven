import { describe, expect, it } from "vitest"
import { swipeIntent, swipesAway } from "./useSwipeAway"

describe("swipeIntent", () => {
    it("is undecided inside the slop", () => {
        expect(swipeIntent(12, 0)).toBeUndefined()
        expect(swipeIntent(5, 12)).toBeUndefined()
    })
    it("is a swipe once the touch travels along the line, either way, more than across it", () => {
        expect(swipeIntent(13, 0)).toBe("swipe")
        expect(swipeIntent(30, 20)).toBe("swipe")
        expect(swipeIntent(-13, 0)).toBe("swipe")
        expect(swipeIntent(-30, -20)).toBe("swipe")
    })
    it("is a scroll when the touch travels across the line", () => {
        expect(swipeIntent(10, 13)).toBe("scroll")
        expect(swipeIntent(20, 30)).toBe("scroll")
        expect(swipeIntent(-20, 30)).toBe("scroll")
    })
})

describe("swipesAway", () => {
    it("carries the row away past the commit distance, either way", () => {
        expect(swipesAway(56, 0)).toBe(true)
        expect(swipesAway(55, 0)).toBe(false)
        expect(swipesAway(-56, 0)).toBe(true)
        expect(swipesAway(-55, 0)).toBe(false)
    })
    it("carries the row away on a flick that has travelled far enough", () => {
        expect(swipesAway(20, 0.6)).toBe(true)
        expect(swipesAway(19, 0.6)).toBe(false)
        expect(swipesAway(40, 0.5)).toBe(false)
        expect(swipesAway(-20, -0.6)).toBe(true)
    })
    it("keeps the row when the flick goes back toward where it started", () => {
        expect(swipesAway(40, -0.6)).toBe(false)
        expect(swipesAway(-40, 0.6)).toBe(false)
    })
})
