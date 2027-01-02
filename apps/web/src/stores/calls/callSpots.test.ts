import { expect, it, vi } from "vitest"
import { CallSpots } from "./callSpots"

it("knows whether anything shows the call", () => {
    const spots = new CallSpots()
    const listener = vi.fn()
    spots.subscribe(listener)
    const releaseHeader = spots.hold()
    const releasePanel = spots.hold()
    releaseHeader()
    expect(spots.hasAny()).toBe(true)
    releasePanel()
    expect(spots.hasAny()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(4)
})
