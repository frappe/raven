import { useContext, useEffect, useRef } from "react"
import { FrappeConfig, FrappeContext, useFrappeEventListener } from "frappe-react-sdk"
import { markWindowSuspect } from "@stores/connectionFreshness"
import { FrappeCallClient, reconcileStaleWindow } from "./loaders"
import { selectIsMissingMessage } from "./selectors"
import { channelMessagesStore } from "./store"
import { ROOM_DOCTYPE } from "./useMessageRoomSubscriptions"

/** Time given to the channel room's own message_created event to arrive first. */
const CHECK_DELAY = 2000

type ActivityEvent = {
    channel_id?: string
    last_message_timestamp?: string
    event_type?: string
}

/**
 * A channel room join fails silently when the server's permission check errors,
 * and the channel then gets no live messages. New-message pings travel on other
 * rooms (global for channels, user for DMs and threads), so a ping for a message the store never received means
 * the join is dead: rejoin the room and refetch the window.
 */
export const useMissedMessageRecovery = () => {
    const { call, socket } = useContext(FrappeContext) as FrappeConfig
    const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

    const check = (event: ActivityEvent) => {
        const channelID = event?.channel_id
        const timestamp = event?.last_message_timestamp
        if (!channelID || !timestamp) return
        if (event.event_type !== "new_message") return
        // One check per channel at a time: a busy channel must not postpone it forever.
        if (timers.current.has(channelID) || !channelMessagesStore.isHydrated(channelID)) return

        timers.current.set(
            channelID,
            setTimeout(() => {
                timers.current.delete(channelID)
                // getState on a channel evicted meanwhile would recreate it.
                if (!channelMessagesStore.isHydrated(channelID)) return
                if (!selectIsMissingMessage(channelMessagesStore.getState(channelID), timestamp)) return
                // The server ignores a join for a room we are already in.
                socket?.emit("doc_subscribe", ROOM_DOCTYPE, channelID)
                markWindowSuspect(channelID)
                reconcileStaleWindow(call as FrappeCallClient, channelID)
            }, CHECK_DELAY),
        )
    }

    useFrappeEventListener("raven:unread_channel_count_updated", check)
    useFrappeEventListener("raven:unread_thread_count_updated", check)

    useEffect(() => {
        const pending = timers.current
        return () => {
            for (const timer of pending.values()) clearTimeout(timer)
            pending.clear()
        }
    }, [])
}
