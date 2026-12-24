import { describe, expect, it } from "vitest"
import type { WorkspaceFields } from "@hooks/useWorkspaces"
import type { ChannelListItem } from "@raven/types/common/ChannelListItem"
import { missingMembers, moveTargets } from "./moveChannel"

const workspaces = [
    { name: "Product", workspace_name: "Product", is_admin: 1 },
    { name: "Engineering", workspace_name: "Engineering", is_admin: 1 },
    { name: "Sales", workspace_name: "Sales", is_admin: 0 },
] as WorkspaceFields[]

const channel = (over: Partial<ChannelListItem>) =>
    ({ name: "product-design", channel_name: "design", type: "Private", workspace: "Product", ...over }) as ChannelListItem

describe("moveTargets", () => {
    it("offers the other workspaces the user administers", () => {
        expect(moveTargets(channel({}), workspaces).map((w) => w.name)).toEqual(["Engineering"])
    })
    it("offers nothing when the user does not administer the channel's workspace", () => {
        expect(moveTargets(channel({ workspace: "Sales" }), workspaces)).toEqual([])
    })
    it("offers nothing for an Open channel", () => {
        expect(moveTargets(channel({ type: "Open" }), workspaces)).toEqual([])
    })
    it("still offers targets for an archived channel", () => {
        expect(moveTargets(channel({ is_archived: 1 }), workspaces)).toHaveLength(1)
    })
    it("offers nothing while the channel has not loaded", () => {
        expect(moveTargets(undefined, workspaces)).toEqual([])
    })
})

describe("missingMembers", () => {
    it("lists channel members who are not in the workspace", () => {
        expect(missingMembers(["a", "b", "c"], ["a"])).toEqual(["b", "c"])
    })
    it("is unknown until both lists have loaded", () => {
        expect(missingMembers(undefined, ["a"])).toBeNull()
        expect(missingMembers(["a"], undefined)).toBeNull()
    })
})
