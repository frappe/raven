/**
 * In-app fan-out of live message events.
 *
 * Why this exists: useFrappeEventListener's cleanup calls socket.off(event)
 * WITHOUT the handler, which removes every listener for that event — so only
 * ONE component in the app may ever subscribe to a given socket event. That
 * one place is useMessagesRealtime (app-level, always mounted). Anything else
 * that cares about message events (the channel files tab refreshing on a new
 * upload, notification rows following an edit) subscribes HERE, and unmounting
 * only removes its own callback.
 *
 * The "pinged" kind comes from the unread listeners instead (useUnreadRealtime,
 * useThreadsRealtime), which are the single subscribers of the unread events.
 */

import type { Message } from "@raven/types/common/Message"

export type LocalMessageEvent =
	| { kind: "created"; channelID: string; messageID: string; messageType?: string }
	/** `details` holds the fields the edit event carried, as the server sent them. */
	| { kind: "edited"; channelID: string; messageID: string; details: Partial<Message> }
	| { kind: "deleted"; channelID: string; messageID: string }
	/** The server said a message was created at `timestamp`. Unlike the kinds above,
	 *  a ping does not travel on the channel's room. */
	| { kind: "pinged"; channelID: string; timestamp: string }

type Listener = (event: LocalMessageEvent) => void

const listeners = new Set<Listener>()

/** Called by the single socket subscriber of each event. */
export const broadcastMessageEvent = (event: LocalMessageEvent) => {
	listeners.forEach((listener) => listener(event))
}

type UnreadEvent = { channel_id?: string; event_type?: string; last_message_timestamp?: string }

/** Rebroadcasts an unread event as a ping when it is about a new message. */
export const broadcastPing = (event: UnreadEvent) => {
	if (event.event_type !== "new_message" || !event.channel_id || !event.last_message_timestamp) return
	broadcastMessageEvent({ kind: "pinged", channelID: event.channel_id, timestamp: event.last_message_timestamp })
}

/** Subscribe to rebroadcast message events. Returns the unsubscribe. */
export const subscribeToMessageEvents = (listener: Listener) => {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
