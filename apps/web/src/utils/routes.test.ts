import { describe, expect, it } from "vitest"
import { channelPathOf, isThreadOpen } from "./routes"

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
