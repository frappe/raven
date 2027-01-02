import { describe, expect, it } from "vitest"
import { callViewFor } from "./callView"

const FREE = { inCall: true, prefersPanel: true, isMobile: false, threadOpen: false, drawerOpen: false }

describe("callViewFor", () => {
    it("shows nothing outside a call", () => {
        expect(callViewFor({ ...FREE, inCall: false })).toBe("none")
    })

    it("follows the preference while the slot is free", () => {
        expect(callViewFor(FREE)).toBe("panel")
        expect(callViewFor({ ...FREE, prefersPanel: false })).toBe("chip")
    })

    it("collapses while a thread or a drawer uses the slot", () => {
        expect(callViewFor({ ...FREE, threadOpen: true })).toBe("chip")
        expect(callViewFor({ ...FREE, drawerOpen: true })).toBe("chip")
    })

    it("is always a chip on mobile, and the thread's own when one covers the channel", () => {
        expect(callViewFor({ ...FREE, isMobile: true })).toBe("chip")
        expect(callViewFor({ ...FREE, isMobile: true, drawerOpen: true })).toBe("chip")
        expect(callViewFor({ ...FREE, isMobile: true, threadOpen: true })).toBe("none")
    })
})
