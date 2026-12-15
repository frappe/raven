import type { WorkspaceFields } from "@hooks/useWorkspaces"

/**
 * Where "/" lands. The remembered workspace only counts while the user is still
 * a member. `reopenChannel` reopens the exact channel; without it "/" lands on
 * the workspace alone (mobile, or the user turned automatic opening off).
 * Null when the user is in no workspace.
 */
export const getIndexTarget = ({ lastWorkspace, lastChannel, workspaces, reopenChannel }: {
    lastWorkspace: string
    lastChannel: string
    workspaces: WorkspaceFields[]
    reopenChannel: boolean
}): string | null => {
    const memberOf = workspaces.filter((workspace) => workspace.workspace_member_name)

    if (lastWorkspace && memberOf.some((workspace) => workspace.name === lastWorkspace)) {
        const base = `/${encodeURIComponent(lastWorkspace)}`
        return lastChannel && reopenChannel ? `${base}/${encodeURIComponent(lastChannel)}` : base
    }

    return memberOf[0] ? `/${encodeURIComponent(memberOf[0].name)}` : null
}
