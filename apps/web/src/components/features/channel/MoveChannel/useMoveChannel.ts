import { useMemo } from "react"
import { useFrappePostCall } from "frappe-react-sdk"
import { toast } from "sonner"
import { useWorkspaces, type WorkspaceFields } from "@hooks/useWorkspaces"
import _ from "@lib/translate"
import type { ChannelListItem } from "@raven/types/common/ChannelListItem"
import { channelStore } from "@stores/channels/store"
import { moveTargets } from "./moveChannel"

/** Workspaces the current user can move this channel to. Empty means the option is not shown. */
export const useMoveTargets = (channel: ChannelListItem | undefined): WorkspaceFields[] => {
    const { workspaces } = useWorkspaces()
    return useMemo(() => moveTargets(channel, workspaces), [channel, workspaces])
}

/** Moves a channel to another workspace. Rejects on failure so the caller can stay open. */
export const useMoveChannel = () => {
    const { call, loading, error } = useFrappePostCall("raven.api.raven_channel.transfer_channel_to_workspace")

    const moveChannel = (channel: ChannelListItem, target: WorkspaceFields, addMissingMembers: boolean) =>
        call({
            channel_id: channel.name,
            target_workspace: target.name,
            add_missing_members_to_workspace: addMissingMembers,
        }).then(() => {
            // The channel page redirects to the channel's own workspace once this lands.
            channelStore.patchChannel(channel.name, { workspace: target.name })
            toast.success(_("Channel {0} moved to {1} workspace", [channel.channel_name, target.workspace_name]))
        })

    return { moveChannel, loading, error }
}
