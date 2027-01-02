import { describe, expect, it, vi } from "vitest"
import { LiveCallStore } from "./liveCallStore"
import type { LiveCall } from "./types"

const liveCall = (users: string[]): LiveCall => ({
    call: "call-1",
    channel_id: "general",
    started_at: "2027-01-01 10:00:00",
    participants: users.map((user) => ({ user, connection: `connection-${user}` })),
})

describe("LiveCallStore", () => {
    it("replaces a channel's call and notifies only that channel", () => {
        const store = new LiveCallStore()
        const [general, random] = [vi.fn(), vi.fn()]
        store.subscribe("general", general)
        store.subscribe("random", random)
        const call = liveCall(["ana"])

        store.setCall("general", call)

        expect(store.getCall("general")).toBe(call)
        expect(general).toHaveBeenCalledTimes(1)
        expect(random).not.toHaveBeenCalled()
    })

    it("clears an ended call and stays quiet when there was none", () => {
        const store = new LiveCallStore()
        const listener = vi.fn()
        store.subscribe("general", listener)
        store.setCall("general", null)
        expect(listener).not.toHaveBeenCalled()

        store.setCall("general", liveCall(["ana"]))
        store.setCall("general", null)
        expect(store.getCall("general")).toBeNull()
    })

    it("drops a fetched answer when an event arrived first", () => {
        const store = new LiveCallStore()
        const apply = store.beginFetch("general")
        const fromEvent = liveCall(["ana", "ben"])
        store.setCall("general", fromEvent)
        apply(null)
        expect(store.getCall("general")).toBe(fromEvent)
    })

    it("drops a fetched answer when a \"call ended\" event arrived first", () => {
        const store = new LiveCallStore()
        const apply = store.beginFetch("general")
        store.setCall("general", null)
        apply(liveCall(["ana"]))
        expect(store.getCall("general")).toBeNull()
    })

    it("keeps only the latest fetch, whichever answers first", () => {
        const store = new LiveCallStore()
        const beforeReconnect = store.beginFetch("general")
        const afterReconnect = store.beginFetch("general")
        const current = liveCall(["ben"])
        beforeReconnect(liveCall(["ana"]))
        afterReconnect(current)
        expect(store.getCall("general")).toBe(current)
    })

    it("stops notifying after unsubscribe", () => {
        const store = new LiveCallStore()
        const listener = vi.fn()
        store.subscribe("general", listener)()
        store.setCall("general", liveCall(["ana"]))
        expect(listener).not.toHaveBeenCalled()
    })
})
