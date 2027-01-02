import { describe, expect, it, vi } from "vitest"
import { LiveCallCountStore } from "./liveCallCountStore"

describe("LiveCallCountStore", () => {
    it("notifies only the channel that changed", () => {
        const store = new LiveCallCountStore()
        const [general, random] = [vi.fn(), vi.fn()]
        store.subscribe("general", general)
        store.subscribe("random", random)
        store.setCount("general", 3)
        store.setCount("general", 3)
        expect(store.getCount("general")).toBe(3)
        expect(general).toHaveBeenCalledTimes(1)
        expect(random).not.toHaveBeenCalled()
    })

    it("clears channels a new fetch no longer lists", () => {
        const store = new LiveCallCountStore()
        store.beginFetch()({ general: 2, random: 1 })
        const general = vi.fn()
        store.subscribe("general", general)
        store.beginFetch()({ random: 1 })
        expect(store.getCount("general")).toBe(0)
        expect(store.getCount("random")).toBe(1)
        expect(general).toHaveBeenCalledTimes(1)
    })

    it("keeps events that arrived during the fetch", () => {
        const store = new LiveCallCountStore()
        const apply = store.beginFetch()
        store.setCount("general", 0)
        store.setCount("random", 4)
        apply({ general: 2, random: 3, design: 1 })
        expect(["general", "random", "design"].map((id) => store.getCount(id))).toEqual([0, 4, 1])
    })

    it("drops the answer of an earlier fetch", () => {
        const store = new LiveCallCountStore()
        const beforeReconnect = store.beginFetch()
        store.beginFetch()({ general: 1 })
        beforeReconnect({ general: 5 })
        expect(store.getCount("general")).toBe(1)
    })

    it("stops notifying after unsubscribe", () => {
        const store = new LiveCallCountStore()
        const listener = vi.fn()
        store.subscribe("general", listener)()
        store.setCount("general", 1)
        expect(listener).not.toHaveBeenCalled()
    })
})
