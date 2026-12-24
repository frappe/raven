import { useEffect } from "react"
import { useLocation, useParams } from "react-router-dom"
import { useWorkspaces } from "@hooks/useWorkspaces"
import { pathInWorkspace } from "@utils/routes"

/**
 * Where to send a channel page whose URL names another workspace than the channel's own:
 * a link from before the channel moved, or a tab left open while it moved.
 */
export const useOwnWorkspacePath = (ownWorkspaceID: string | undefined) => {
    const { workspaceID } = useParams<{ workspaceID: string }>()
    const location = useLocation()
    const { workspaces, isLoading, mutate } = useWorkspaces()
    const own = workspaces.find((workspace) => workspace.name === ownWorkspaceID)
    const notJoined = Boolean(ownWorkspaceID) && !isLoading && !own?.workspace_member_name

    // A move can add the user to the target workspace, and only a refetch shows it.
    useEffect(() => {
        if (notJoined) mutate()
    }, [notJoined, mutate])

    // Redirecting to a workspace the list lacks would bounce straight back.
    if (!own || !ownWorkspaceID || !workspaceID || ownWorkspaceID === workspaceID) return null
    return pathInWorkspace(location.pathname, ownWorkspaceID) + location.search + location.hash
}
