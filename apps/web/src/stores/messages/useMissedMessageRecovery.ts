import { useContext, useEffect } from "react"
import { FrappeConfig, FrappeContext } from "frappe-react-sdk"
import { FrappeCallClient, refetchMissedMessages } from "./loaders"
import { subscribeToMessageEvents } from "./messageEvents"
import { selectIsMissingMessage } from "./selectors"
import { channelMessagesStore } from "./store"
import { ROOM_DOCTYPE } from "./useMessageRoomSubscriptions"

/** Time given to the channel room's own message_created event to arrive first. */
export const CHECK_DELAY = 2000

/** Shortest time between two recoveries of the same channel. */
export const COOLDOWN = 10000

/**
 * Checks, a little after a new-message ping, that the message reached the
 * channel's window. Calls `recover` for a channel when it did not.
 */
export class MissedMessageRecovery {
    private timers = new Map<string, ReturnType<typeof setTimeout>>()
    /** Newest ping that arrived while a check was pending. It gets its own check next. */
    private waiting = new Map<string, string>()
    private recoveredAt = new Map<string, number>()

    constructor(private recover: (channelID: string) => void) {}

    /** One check per channel at a time: a busy channel must not postpone it forever. */
    check(channelID: string, timestamp: string) {
        if (!channelMessagesStore.isHydrated(channelID)) return
        if (this.timers.has(channelID)) this.waiting.set(channelID, timestamp)
        else this.schedule(channelID, timestamp)
    }

    private schedule(channelID: string, timestamp: string) {
        const timer = setTimeout(() => this.run(channelID, timestamp), this.delayFor(channelID))
        this.timers.set(channelID, timer)
    }

    /** A ping during the cooldown is checked when the cooldown ends. */
    private delayFor(channelID: string) {
        const recoveredAt = this.recoveredAt.get(channelID)
        if (recoveredAt === undefined) return CHECK_DELAY
        return Math.max(CHECK_DELAY, recoveredAt + COOLDOWN - Date.now())
    }

    private run(channelID: string, timestamp: string) {
        this.timers.delete(channelID)
        const waiting = this.waiting.get(channelID)
        this.waiting.delete(channelID)
        // getState on a channel evicted meanwhile would recreate it.
        if (!channelMessagesStore.isHydrated(channelID)) return
        if (selectIsMissingMessage(channelMessagesStore.getState(channelID), timestamp)) {
            // The refetch also brings the message of a waiting ping.
            this.recoveredAt.set(channelID, Date.now())
            this.recover(channelID)
        } else if (waiting) {
            this.schedule(channelID, waiting)
        }
    }

    stop() {
        for (const timer of this.timers.values()) clearTimeout(timer)
        this.timers.clear()
        this.waiting.clear()
    }
}

/**
 * A channel room join fails silently when the server's permission check errors,
 * and the channel then gets no live messages. New-message pings travel on other
 * rooms (everyone for channels, the user for DMs and threads), so a ping for a
 * message the store never received means the join is dead: rejoin the room and
 * refetch the window.
 *
 * The pings come from the message events bus. A second socket listener for the
 * unread events here could remove the unread stores' own (see messageEvents).
 */
export const useMissedMessageRecovery = () => {
    const { call, socket } = useContext(FrappeContext) as FrappeConfig

    useEffect(() => {
        const recovery = new MissedMessageRecovery((channelID) => {
            // Safe to send again: at worst the server repeats its permission check.
            socket?.emit("doc_subscribe", ROOM_DOCTYPE, channelID)
            refetchMissedMessages(call as FrappeCallClient, channelID)
        })
        const unsubscribe = subscribeToMessageEvents((event) => {
            if (event.kind === "pinged") recovery.check(event.channelID, event.timestamp)
        })
        return () => {
            unsubscribe()
            recovery.stop()
        }
    }, [call, socket])
}
