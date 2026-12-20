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
 */

import type { Message } from "@raven/types/common/Message"

export type LocalMessageEvent =
	| { kind: "created"; channelID: string; messageID: string; messageType?: string }
	/** `details` holds the fields the edit event carried, as the server sent them. */
	| { kind: "edited"; channelID: string; messageID: string; details: Partial<Message> }
	| { kind: "deleted"; channelID: string; messageID: string }

type Listener = (event: LocalMessageEvent) => void

const listeners = new Set<Listener>()

/** Called by useMessagesRealtime only — the single socket subscriber. */
export const broadcastMessageEvent = (event: LocalMessageEvent) => {
	listeners.forEach((listener) => listener(event))
}

/** Subscribe to rebroadcast message events. Returns the unsubscribe. */
export const subscribeToMessageEvents = (listener: Listener) => {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
