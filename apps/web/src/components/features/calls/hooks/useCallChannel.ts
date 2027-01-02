import { useUser } from "@hooks/useUser"
import _ from "@lib/translate"
import { useChannelById } from "@stores/channels/useChannelList"
import { channelLinkFor } from "@utils/routes"
import type { ChannelListItem, DMChannelListItem } from "@raven/types/common/ChannelListItem"

export type CallChannel = {
    id: string
    name: string
    href: string
    /** Absent for a direct message. */
    type?: ChannelListItem["type"]
}

/** The channel a call is in. */
export const useCallChannel = (channelID: string): CallChannel => {
    const channel = useChannelById(channelID)
    const peerID = channel?.is_direct_message ? (channel as DMChannelListItem).peer_user_id : undefined
    const peer = useUser(peerID)
    if (!channel) return { id: channelID, name: _("Call"), href: "" }
    const href = channelLinkFor(channel)
    if (channel.is_direct_message) return { id: channelID, name: peer?.full_name || peerID || _("Call"), href }
    return { id: channelID, name: channel.channel_name, href, type: channel.type }
}
