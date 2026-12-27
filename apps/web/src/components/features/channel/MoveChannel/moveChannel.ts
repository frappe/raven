import type { WorkspaceFields } from "@hooks/useWorkspaces"
import type { ChannelListItem } from "@raven/types/common/ChannelListItem"

/** Workspaces this channel can move to: the others the user administers, if they administer its own too. Only Public and Private channels move. */
export const moveTargets = (channel: ChannelListItem | undefined, workspaces: WorkspaceFields[]): WorkspaceFields[] => {
    if (!channel || (channel.type !== "Public" && channel.type !== "Private")) return []
    const admin = workspaces.filter((workspace) => workspace.is_admin)
    if (!admin.some((workspace) => workspace.name === channel.workspace)) return []
    return admin.filter((workspace) => workspace.name !== channel.workspace)
}

/** Channel members who are not in the workspace. Null until both lists have loaded. */
export const missingMembers = (channelMemberIDs?: string[], workspaceMemberIDs?: string[]): string[] | null => {
    if (!channelMemberIDs || !workspaceMemberIDs) return null
    const inWorkspace = new Set(workspaceMemberIDs)
    return channelMemberIDs.filter((id) => !inWorkspace.has(id))
}
