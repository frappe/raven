import { describe, expect, it } from "vitest"
import { activeFilterCount, onLeaveTab, ownerParam } from "./drawerFilters"

describe("ownerParam", () => {
    it("treats empty and the picker's 'all' as no person", () => {
        expect(ownerParam("")).toBeUndefined()
        expect(ownerParam("all")).toBeUndefined()
        expect(ownerParam(undefined)).toBeUndefined()
    })

    it("passes a picked person through", () => {
        expect(ownerParam("priya@x.com")).toBe("priya@x.com")
    })
})

describe("activeFilterCount", () => {
    it("counts nothing when no filter is set", () => {
        expect(activeFilterCount({})).toBe(0)
        expect(activeFilterCount({ owner: "all", link_provider: [] })).toBe(0)
    })

    it("counts sources as one filter however many are picked", () => {
        expect(activeFilterCount({ owner: "p", link_provider: ["github", "figma"] })).toBe(2)
    })

    it("counts file types as one filter however many are picked", () => {
        expect(activeFilterCount({ file_type: ["pdf", "image"] })).toBe(1)
    })
})

describe("onLeaveTab", () => {
    const filters = { owner: "p", link_provider: ["github"] }

    it("clears sources when leaving the links tab", () => {
        expect(onLeaveTab(filters, "files")).toEqual({ owner: "p" })
    })

    it("clears file types when leaving the files tab", () => {
        expect(onLeaveTab({ owner: "p", file_type: ["pdf"] }, "links")).toEqual({ owner: "p" })
    })

    it("keeps file types on the files tab", () => {
        const typed = { file_type: ["pdf"] }
        expect(onLeaveTab(typed, "files")).toBe(typed)
    })

    it("keeps the same object when nothing changes, so no re-render", () => {
        expect(onLeaveTab(filters, "links")).toBe(filters)
        const personOnly = { owner: "p" }
        expect(onLeaveTab(personOnly, "files")).toBe(personOnly)
    })
})
