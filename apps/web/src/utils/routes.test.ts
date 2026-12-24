import { describe, expect, it } from "vitest"
import { channelPathOf, isThreadOpen, pathInWorkspace, threadLinkFor } from "./routes"

describe("channelPathOf", () => {
    it("drops an open thread from the path", () => {
        expect(channelPathOf("/Frappe/framework/thread/abc123")).toBe("/Frappe/framework")
    })

    it("keeps a channel path with no thread open", () => {
        expect(channelPathOf("/Frappe/framework")).toBe("/Frappe/framework")
    })

    it("keeps a workspace whose id is exactly thread", () => {
        expect(channelPathOf("/thread/thread-general")).toBe("/thread/thread-general")
        expect(channelPathOf("/thread/thread-general/thread/abc123")).toBe("/thread/thread-general")
    })

    it("keeps ids that only start with the word thread", () => {
        expect(channelPathOf("/thread-team/thread-team-general")).toBe("/thread-team/thread-team-general")
        expect(channelPathOf("/thread-team/thread-team-general/thread/abc123")).toBe("/thread-team/thread-team-general")
    })
})

describe("isThreadOpen", () => {
    it("is true only with a thread after the channel", () => {
        expect(isThreadOpen("/Frappe/framework/thread/abc123")).toBe(true)
        expect(isThreadOpen("/Frappe/framework")).toBe(false)
        expect(isThreadOpen("/thread/thread-general")).toBe(false)
    })
})

describe("threadLinkFor", () => {
    const general = { name: "general", workspace: "Frappe", is_direct_message: 0 as const }

    it("opens beside the channel already on screen", () => {
        expect(threadLinkFor("t1", general, "/Frappe/general")).toEqual({ to: "/Frappe/general/thread/t1", replace: false })
    })

    it("replaces the history entry when a thread is already open", () => {
        expect(threadLinkFor("t1", general, "/Frappe/general/thread/t0")).toEqual({ to: "/Frappe/general/thread/t1", replace: true })
    })

    it("builds the channel route from a pane, selecting the thread's root message", () => {
        expect(threadLinkFor("t1", general, "/search/general/m1").to).toBe("/Frappe/general/thread/t1?message_id=t1")
    })

    it("uses the DM route for a direct message channel", () => {
        const dm = { name: "dm1", is_direct_message: 1 as const }
        expect(threadLinkFor("t1", dm, "/dm-channel/dm1").to).toBe("/dm-channel/dm1/thread/t1")
    })

    it("treats a channel whose id only starts with this one's as another channel", () => {
        const ch = { name: "ch", workspace: "ws", is_direct_message: 0 as const }
        expect(threadLinkFor("t1", ch, "/ws/ch-2").to).toBe("/ws/ch/thread/t1?message_id=t1")
    })

    it("falls back to the current channel path without a channel record", () => {
        expect(threadLinkFor("t1", undefined, "/Frappe/general/thread/t0").to).toBe("/Frappe/general/thread/t1")
    })
})

describe("pathInWorkspace", () => {
    it("swaps the workspace segment", () => {
        expect(pathInWorkspace("/Product/product-design", "Engineering")).toBe("/Engineering/product-design")
    })
    it("keeps an open thread", () => {
        expect(pathInWorkspace("/Product/product-design/thread/abc123", "Engineering")).toBe("/Engineering/product-design/thread/abc123")
    })
    it("encodes workspace ids with spaces", () => {
        expect(pathInWorkspace("/Product/product-design", "ZZ New")).toBe("/ZZ%20New/product-design")
    })
})
