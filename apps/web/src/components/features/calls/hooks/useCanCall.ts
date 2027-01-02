import { useChannel } from "@hooks/useChannel"
import { useUser } from "@hooks/useUser"

/** Whether calls are on and this user can call in this channel. */
export const useCanCall = (channelID: string): boolean => {
    const { channel, dmChannel } = useChannel(channelID)
    const peer = useUser(dmChannel?.peer_user_id)
    const conversation = channel ?? dmChannel

    if (!window.frappe?.boot?.raven_calls_enabled || !conversation) return false
    if (conversation.is_archived || conversation.is_self_message || !conversation.member_id) return false
    return !dmChannel || (peer !== undefined && peer.type !== "Bot" && peer.enabled !== 0)
}
