import { beforeEach, describe, expect, it, vi } from "vitest"

const native = vi.hoisted(() => ({
    listeners: new Set<(tilt: { beta: number; gamma: number }) => void>(),
    start: vi.fn(async () => { }),
    stop: vi.fn(async () => { }),
}))
vi.mock("@capacitor/core", () => ({
    registerPlugin: () => ({
        start: native.start,
        stop: native.stop,
        addListener: async (_event: string, listener: (tilt: { beta: number; gamma: number }) => void) => {
            native.listeners.add(listener)
            return { remove: async () => { native.listeners.delete(listener) } }
        },
    }),
}))

import { watchTilt } from "./motion"

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const send = (beta: number, gamma: number) => [...native.listeners].forEach((listener) => listener({ beta, gamma }))

describe("watchTilt", () => {
    beforeEach(() => {
        native.listeners.clear()
        native.start.mockClear()
        native.stop.mockClear()
    })

    it("starts the plugin and passes its readings on", async () => {
        const onTilt = vi.fn()
        watchTilt(onTilt)
        await settle()
        send(40, 3)
        expect(native.start).toHaveBeenCalledTimes(1)
        expect(onTilt).toHaveBeenCalledWith({ beta: 40, gamma: 3 })
    })

    it("stops the plugin, removes its listener and drops a reading that arrives late", async () => {
        const onTilt = vi.fn()
        const stop = watchTilt(onTilt)
        await settle()
        const late = [...native.listeners]
        stop()
        late.forEach((listener) => listener({ beta: 41, gamma: 4 }))
        await settle()
        expect(onTilt).not.toHaveBeenCalled()
        expect(native.listeners.size).toBe(0)
        expect(native.stop).toHaveBeenCalledTimes(1)
    })

    it("stopped before it has started, it leaves nothing running", async () => {
        watchTilt(vi.fn())()
        await settle()
        expect(native.listeners.size).toBe(0)
        expect(native.stop).toHaveBeenCalledTimes(1)
    })

    it("a plugin that cannot start rejects nothing", async () => {
        native.start.mockRejectedValueOnce(new Error("not implemented"))
        const stop = watchTilt(vi.fn())
        await settle()
        stop()
        await settle()
        expect(native.stop).toHaveBeenCalledTimes(1)
    })
})
